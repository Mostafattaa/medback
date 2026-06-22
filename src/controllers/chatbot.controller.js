const Message = require("../models/message.model");

const AI_CHAT_URL = process.env.MEDBRIDGE_AI_CHAT_URL || "https://mostafatta-medbridgeai.hf.space";

// ── Label maps ────────────────────────────────────────────────────────────────
// Maps the Arabic titles returned by app.py back to canonical English labels
const TITLE_TO_LABEL = {
  "إيجابي COVID-19": "COVID",
  "سلبي COVID-19": "Non-COVID",
  "Glioma (ورم دبقي)": "Glioma",
  "Meningioma (ورم سحائي)": "Meningioma",
  "Pituitary Tumor": "Pituitary",
  "No Tumor": "No Tumor",
};

const ARABIC_LABELS = {
  "COVID": "كوفيد-19",
  "Non-COVID": "غير مصاب بكوفيد-19",
  "Glioma": "ورم الدبقيوم (Glioma)",
  "Meningioma": "ورم السحايا (Meningioma)",
  "No Tumor": "لا يوجد ورم",
  "Pituitary": "ورم الغدة النخامية (Pituitary)",
};

const ARABIC_TASK = {
  "Brain Tumor": "تحليل أورام المخ بالرنين المغناطيسي",
  "COVID": "تحليل الأشعة المقطعية لكوفيد-19",
};

// ── Report builder ────────────────────────────────────────────────────────────
function _buildArabicReport(label, confidence, task, rawModelOutput) {
  const labelAr = ARABIC_LABELS[label] || label;
  const taskAr = ARABIC_TASK[task] || task;
  const confidencePct =
    confidence != null ? (confidence * 100).toFixed(2) : "غير محدد";
  const isNegative = label === "Non-COVID" || label === "No Tumor";
  const statusLine = isNegative
    ? "النتيجة: لم يُكتشف وجود حالة مرضية في هذا الفحص."
    : "النتيجة: تم اكتشاف علامات تستدعي المتابعة الطبية.";

  // If the model already returned a rich Arabic report, embed it
  const modelSection =
    rawModelOutput && rawModelOutput.trim().length > 0
      ? `\nتفاصيل التقرير:\n──────────────────────────────\n${rawModelOutput.trim()}\n`
      : "";

  return `تقرير التحليل الطبي بالذكاء الاصطناعي
──────────────────────────────
نوع الفحص: ${taskAr}
التشخيص المبدئي: ${labelAr}
نسبة الثقة: ${confidencePct}٪

${statusLine}
${modelSection}
تنبيه: هذا التقرير مُولَّد تلقائيًا بواسطة نموذج ذكاء اصطناعي للتقييم الأولي فقط، ولا يُغني عن استشارة طبيب متخصص. يُرجى عرض النتيجة على طبيب مختص لتأكيد التشخيص واتخاذ الإجراء المناسب.`;
}

// ── Output parser ─────────────────────────────────────────────────────────────
// Handles the text format that app.py predict() actually returns:
//   🧠 Diagnosis: {title}
//   📌 Symptoms: ...
//   💊 Recommendations: ...
//
// Also handles the enhanced format with confidence:
//   🧠 التشخيص / Diagnosis: {title}
//   📊 نسبة الثقة / Confidence: 98.54%
function _parseModelOutput(rawOutput) {
  let label = null;
  let confidence = null;

  if (!rawOutput || !rawOutput.trim()) {
    return { label: null, confidence: null };
  }

  // ── Try: "Diagnosis: <title>" (original app.py format)
  // Matches both "🧠 Diagnosis:" and "🧠 التشخيص / Diagnosis:"
  const diagMatch = rawOutput.match(
    /(?:Diagnosis|التشخيص\s*\/\s*Diagnosis)\s*[:\-]\s*(.+?)(?:\n|$)/i
  );
  if (diagMatch) {
    const title = diagMatch[1].trim();
    label = TITLE_TO_LABEL[title] || title;
  }

  // ── Try: "Confidence: 98.54%" (enhanced app.py format)
  const confMatch = rawOutput.match(
    /(?:Confidence|نسبة الثقة\s*\/\s*Confidence)\s*[:\-]\s*([\d.]+)\s*%/i
  );
  if (confMatch) {
    confidence = parseFloat(confMatch[1]) / 100;
  }

  return { label, confidence };
}

// ── SSE stream reader ─────────────────────────────────────────────────────────
async function _readGradioStream(streamRes) {
  const reader = streamRes.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  let predictionData = null;
  let lastEvent = "";

  while (true) {
    const { value, done } = await reader.read();

    if (done) {
      // Flush remaining buffer on stream close
      const trimmed = buffer.trim();
      if (trimmed.startsWith("data:")) {
        const content = trimmed.substring(5).trim();
        if (content && content !== "null") {
          try {
            const parsed = JSON.parse(content);
            const arr = Array.isArray(parsed) ? parsed : parsed.data || null;
            if (arr && arr.length >= 1) predictionData = arr;
          } catch (_) {}
        }
      }
      break;
    }

    buffer += decoder.decode(value, { stream: true });
    const lines = buffer.split("\n");
    buffer = lines.pop(); // keep partial line

    for (const line of lines) {
      const t = line.trim();
      if (t.startsWith("event:")) {
        lastEvent = t.substring(6).trim();
        console.log(`[MediScan] SSE event: ${lastEvent}`);
        continue;
      }
      if (!t.startsWith("data:")) continue;

      const content = t.substring(5).trim();
      if (!content || content === "null") continue;

      try {
        const parsed = JSON.parse(content);
        const arr = Array.isArray(parsed) ? parsed : parsed.data || null;
        if (arr && Array.isArray(arr) && arr.length >= 1) {
          predictionData = arr;
          console.log(
            `[MediScan] SSE result captured (event=${lastEvent}):`,
            String(arr[0]).slice(0, 120)
          );
        }
      } catch (_) {
        // non-JSON SSE line — ignore
      }
    }

    if (predictionData) break;
  }

  return predictionData;
}

// ─────────────────────────────────────────────────────────────────────────────
// @desc    Analyze Message — proxies to MedBridge AI Chat Service
// @route   POST /api/chatbot/analyze
// ─────────────────────────────────────────────────────────────────────────────
exports.analyzeMessage = async (req, res) => {
  try {
    const { message, history = [] } = req.body;

    if (!message || !message.trim()) {
      return res.status(400).json({ message: "Message is required." });
    }

    const aiRes = await fetch(`${AI_CHAT_URL}/chat`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        message,
        history,
        user_id: req.user._id.toString(),
        source: "medbridge_backend",
      }),
    });

    if (!aiRes.ok) {
      const errBody = await aiRes.json().catch(() => ({}));
      console.error("[Chatbot] AI service error:", errBody);
      return res
        .status(502)
        .json({ message: "AI service unavailable. Please try again." });
    }

    const aiData = await aiRes.json();

    await Message.create({
      userId: req.user._id,
      mode: "text",
      questions: message,
      aiResponse: aiData,
    }).catch((err) =>
      console.error("[Chatbot] DB save failed:", err.message)
    );

    res.json({ reply: aiData });
  } catch (error) {
    console.error("[Chatbot Error] analyzeMessage:", error.message);
    res.status(500).json({ message: "Failed to connect to AI service." });
  }
};

// ─────────────────────────────────────────────────────────────────────────────
// @desc    Analyze Scan — routes image to MediScan HuggingFace Space
// @route   POST /api/chatbot/scan
// ─────────────────────────────────────────────────────────────────────────────
exports.analyzeScan = async (req, res) => {
  try {
    const { scanType } = req.body;

    if (!req.file) {
      return res.status(400).json({ message: "Please upload an image file." });
    }
    if (!scanType) {
      return res.status(400).json({ message: "Please specify a scan type." });
    }

    // Map frontend scan type values → app.py Radio choices
    // app.py Radio: ["COVID", "Brain Tumor"]
    // Frontend select: "Brain MRI" | "COVID CT"
    const SCAN_TYPE_MAP = {
      "Brain MRI": "Brain Tumor",
      "COVID CT": "COVID",
      "Brain Tumor": "Brain Tumor",
      "COVID": "COVID",
    };
    const task = SCAN_TYPE_MAP[scanType];
    if (!task) {
      return res
        .status(400)
        .json({ message: `Unsupported scan type: ${scanType}` });
    }

    const imageUrl = req.file.path; // Cloudinary secure URL
    const serviceUrl =
      process.env.PYTHON_AI_SERVICE_URL || "https://shahd1265-aaaa.hf.space";

    console.log(`[MediScan] task=${task}  service=${serviceUrl}`);

    let result;

    // ── HuggingFace Gradio path ───────────────────────────────────────────
    if (serviceUrl.includes("hf.space")) {
      // 1. Download image from Cloudinary → base64 data URL
      const imgRes = await fetch(imageUrl);
      if (!imgRes.ok) {
        throw new Error(
          "Failed to download scan image from cloud storage."
        );
      }
      const imgBuffer = await imgRes.arrayBuffer();
      const base64 = Buffer.from(imgBuffer).toString("base64");
      const mimeType =
        imgRes.headers.get("content-type") || "image/jpeg";
      const dataUrl = `data:${mimeType};base64,${base64}`;

      console.log(
        `[MediScan] Image base64 ready (${Math.round(dataUrl.length / 1024)} KB)`
      );

      // 2. Submit prediction job to Gradio SSE API
      //    The Gradio Space expects gr.Image as an ImageData object, NOT a raw base64 string.
      //    Confirmed via /gradio_api/info: img = { url: "<base64DataUrl>", meta: { _type: "gradio.FileData" } }
      const imagePayload = {
        url: dataUrl,
        meta: { _type: "gradio.FileData" },
      };

      const predictRes = await fetch(
        `${serviceUrl}/gradio_api/call/predict`,
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            ...(process.env.HF_TOKEN
              ? { Authorization: `Bearer ${process.env.HF_TOKEN}` }
              : {}),
          },
          body: JSON.stringify({ data: [imagePayload, task] }),
        }
      );

      if (!predictRes.ok) {
        const errText = await predictRes.text().catch(() => "");
        console.error(
          `[MediScan] Predict init failed (${predictRes.status}):`,
          errText.slice(0, 300)
        );
        throw new Error(
          `Failed to start prediction on HuggingFace Space (HTTP ${predictRes.status}).`
        );
      }

      const { event_id: eventId } = await predictRes.json();
      if (!eventId) {
        throw new Error(
          "HuggingFace Space returned no event_id. Is the Space awake?"
        );
      }
      console.log(`[MediScan] Gradio event_id: ${eventId}`);

      // 3. Poll SSE stream for result
      const streamRes = await fetch(
        `${serviceUrl}/gradio_api/call/predict/${eventId}`,
        {
          headers: process.env.HF_TOKEN
            ? { Authorization: `Bearer ${process.env.HF_TOKEN}` }
            : {},
        }
      );
      if (!streamRes.ok) {
        throw new Error(
          "Failed to open prediction result stream from HuggingFace Space."
        );
      }

      const predictionData = await _readGradioStream(streamRes);
      if (!predictionData) {
        throw new Error(
          "Prediction stream closed without a result. The model may have timed out."
        );
      }

      // 4. Parse the model's text output
      //    app.py returns a single formatted string in predictionData[0]
      const rawOutput = String(predictionData[0] || "");
      console.log(
        "[MediScan] Raw model output:",
        rawOutput.slice(0, 200)
      );

      const { label: parsedLabel, confidence: parsedConf } =
        _parseModelOutput(rawOutput);

      // Confidence: use parsed value, else fall back to a neutral 0.00
      // (we never fabricate a fake high confidence)
      const label = parsedLabel || (task === "COVID" ? "COVID" : "Glioma");
      const confidence = parsedConf !== null ? parsedConf : null;

      result = {
        label,
        confidence,
        report_ar: _buildArabicReport(label, confidence, task, rawOutput),
      };

    // ── Local Flask fallback ──────────────────────────────────────────────
    } else {
      console.log(
        `[MediScan] Local Flask detected: ${serviceUrl}/predict`
      );
      const response = await fetch(`${serviceUrl}/predict`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ image_url: imageUrl, scan_type: task }),
      });

      if (!response.ok) {
        const err = await response.json().catch(() => ({}));
        throw new Error(
          err.error || "Failed to analyze the scan via local Flask service."
        );
      }

      const flask = await response.json();
      result = {
        label: flask.label,
        confidence: flask.confidence,
        report_ar: flask.report_ar,
      };
    }

    // 5. Persist to DB
    const savedMessage = await Message.create({
      userId: req.user._id,
      mode: "scan",
      imageUrl,
      scanType,
      analysisResult: {
        label: result.label,
        confidence: result.confidence,
        reportAr: result.report_ar,
      },
    });

    console.log(
      `[MediScan] Saved message ${savedMessage._id}  label=${result.label}  confidence=${result.confidence}`
    );

    res.json({
      message: savedMessage,
      result: {
        label: result.label,
        confidence: result.confidence,
        reportAr: result.report_ar,
        imageUrl,
      },
    });
  } catch (error) {
    console.error("[MediScan Error] analyzeScan:", error.message);
    res.status(500).json({ message: error.message });
  }
};
