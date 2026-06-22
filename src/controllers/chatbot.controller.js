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

// ── SSE response parser ───────────────────────────────────────────────────────
// Reads the full SSE response body as text (works in Vercel serverless).
// Vercel kills long-lived streaming connections so we use response.text()
// which waits for the full body — no getReader() streaming needed.
async function _readGradioStream(streamRes) {
  const fullBody = await streamRes.text();
  console.log("[MediScan] SSE body:", fullBody.slice(0, 300));

  let predictionData = null;
  let lastEvent = "";

  for (const line of fullBody.split("\n")) {
    const t = line.trim();
    if (t.startsWith("event:")) {
      lastEvent = t.substring(6).trim();
      continue;
    }
    if (!t.startsWith("data:")) continue;

    const content = t.substring(5).trim();
    if (!content || content === "null") continue;

    if (lastEvent === "error") {
      let errMsg = "unknown";
      try { errMsg = JSON.parse(content).error || errMsg; } catch (_) {}
      throw new Error(`HuggingFace Space model error: ${errMsg}`);
    }

    try {
      const parsed = JSON.parse(content);
      const arr = Array.isArray(parsed) ? parsed : (parsed.data || null);
      if (arr && Array.isArray(arr) && arr.length >= 1) {
        predictionData = arr;
        console.log(`[MediScan] Result (event=${lastEvent}):`, String(arr[0]).slice(0, 120));
      }
    } catch (_) {}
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
      // Always use base64 data URL — HF Space cannot reach external Cloudinary URLs
      // from its sandboxed environment. Download here, encode, send inline.
      console.log(`[MediScan] Downloading image for base64 encoding...`);
      const imgRes = await fetch(imageUrl);
      if (!imgRes.ok) {
        throw new Error("Failed to download scan image from Cloudinary.");
      }
      const imgBuffer = await imgRes.arrayBuffer();
      const base64 = Buffer.from(imgBuffer).toString("base64");
      const mimeType = imgRes.headers.get("content-type") || "image/jpeg";
      const dataUrl = `data:${mimeType};base64,${base64}`;
      console.log(`[MediScan] base64 ready — ${Math.round(dataUrl.length / 1024)}KB  task=${task}`);

      // Submit prediction via Gradio SSE API
      // img must be an ImageData object: { url: "<data URL>", meta: { _type: "gradio.FileData" } }
      const imagePayload = { url: dataUrl, meta: { _type: "gradio.FileData" } };
      const hfHeaders = {
        "Content-Type": "application/json",
        ...(process.env.HF_TOKEN ? { Authorization: `Bearer ${process.env.HF_TOKEN}` } : {}),
      };

      const predictRes = await fetch(`${serviceUrl}/gradio_api/call/predict`, {
        method: "POST",
        headers: hfHeaders,
        body: JSON.stringify({ data: [imagePayload, task] }),
      });

      if (!predictRes.ok) {
        const errText = await predictRes.text().catch(() => "");
        console.error(`[MediScan] Predict POST failed (${predictRes.status}):`, errText.slice(0, 400));
        throw new Error(`HuggingFace Space prediction failed (HTTP ${predictRes.status}): ${errText.slice(0, 150)}`);
      }

      const { event_id: eventId } = await predictRes.json();
      if (!eventId) {
        throw new Error("HuggingFace Space returned no event_id.");
      }
      console.log(`[MediScan] Gradio event_id: ${eventId}`);

      // Read SSE stream for result
      const streamRes = await fetch(`${serviceUrl}/gradio_api/call/predict/${eventId}`, {
        headers: process.env.HF_TOKEN ? { Authorization: `Bearer ${process.env.HF_TOKEN}` } : {},
      });
      if (!streamRes.ok) {
        throw new Error(`Failed to open SSE stream (HTTP ${streamRes.status}).`);
      }

      const predictionData = await _readGradioStream(streamRes);
      if (!predictionData) {
        throw new Error("Prediction stream closed without a result.");
      }

      const rawOutput = String(predictionData[0] || "");
      console.log("[MediScan] Raw output:", rawOutput.slice(0, 200));

      const { label: parsedLabel, confidence: parsedConf } = _parseModelOutput(rawOutput);
      if (!parsedLabel) {
        console.error("[MediScan] Could not parse model output:", rawOutput.slice(0, 300));
        throw new Error("Could not parse model output. Please try again.");
      }
      const label = parsedLabel;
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
