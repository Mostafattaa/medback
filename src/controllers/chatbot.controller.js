const Message = require("../models/message.model");

const AI_CHAT_URL = process.env.MEDBRIDGE_AI_CHAT_URL || "https://mostafatta-medbridgeai.hf.space";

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

function _buildArabicReport(label, confidence, task) {
  const labelAr = ARABIC_LABELS[label] || label;
  const taskAr = ARABIC_TASK[task] || task;
  const confidencePct = confidence != null ? (confidence * 100).toFixed(2) : "غير محدد";
  const isNegative = label === "Non-COVID" || label === "No Tumor";
  const statusLine = isNegative
    ? "النتيجة: لم يُكتشف وجود حالة مرضية في هذا الفحص."
    : "النتيجة: تم اكتشاف علامات تستدعي المتابعة الطبية.";

  return `تقرير التحليل الطبي بالذكاء الاصطناعي
──────────────────────────────
نوع الفحص: ${taskAr}
التشخيص المبدئي: ${labelAr}
نسبة الثقة: ${confidencePct}٪

${statusLine}

تنبيه: هذا التقرير مُولَّد تلقائيًا بواسطة نموذج ذكاء اصطناعي للتقييم الأولي فقط، ولا يُغني عن استشارة طبيب متخصص. يُرجى عرض النتيجة على طبيب مختص لتأكيد التشخيص واتخاذ الإجراء المناسب.`;
}

// @desc    Analyze Message — proxies to MedBridge AI Chat Service
// @route   POST /api/chatbot/analyze
exports.analyzeMessage = async (req, res) => {
  try {
    const { message, history = [] } = req.body;

    if (!message || !message.trim()) {
      return res.status(400).json({ message: "Message is required." });
    }

    // Forward to Railway AI service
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
      return res.status(502).json({ message: "AI service unavailable. Please try again." });
    }

    const aiData = await aiRes.json();

    // Save conversation turn to DB for history
    await Message.create({
      userId: req.user._id,
      mode: "text",
      questions: message,
      aiResponse: aiData,
    }).catch((err) => console.error("[Chatbot] DB save failed:", err.message));

    res.json({ reply: aiData });
  } catch (error) {
    console.error("[Chatbot Error] analyzeMessage:", error.message);
    res.status(500).json({ message: "Failed to connect to AI service." });
  }
};

// @desc    Analyze Scan (Medical Image Scan AI Integration)
// @route   POST /api/chatbot/scan
exports.analyzeScan = async (req, res) => {
  try {
    const { scanType } = req.body;

    if (!req.file) {
      return res.status(400).json({ message: "Please upload an image file." });
    }

    if (!scanType) {
      return res.status(400).json({ message: "Please specify a scan type." });
    }

    // Map legacy scan type names to the new HF Space model names
    // Old: "Brain MRI" / "COVID CT"  →  New: "Brain Tumor" / "COVID"
    const scanTypeMap = {
      "Brain MRI": "Brain Tumor",
      "COVID CT": "COVID",
      "Brain Tumor": "Brain Tumor",
      "COVID": "COVID",
    };
    const task = scanTypeMap[scanType] || scanType;

    const imageUrl = req.file.path; // Cloudinary URL
    const serviceUrl = process.env.PYTHON_AI_SERVICE_URL || "https://shahd1265-aaaa.hf.space";

    const isHuggingFace = serviceUrl.includes("hf.space");
    let result;

    if (isHuggingFace) {
      console.log(`[Chatbot] Hugging Face Space detected. Running Gradio upload & stream flow...`);

      // 1. Download image from Cloudinary to forward as a Blob
      const imgRes = await fetch(imageUrl);
      if (!imgRes.ok) {
        throw new Error("Failed to download scan image from cloud storage.");
      }
      const imgBlob = await imgRes.blob();

      // 2. Upload file to Gradio upload endpoint
      const uploadFormData = new FormData();
      uploadFormData.append("files", imgBlob, "scan.jpg");

      const uploadRes = await fetch(`${serviceUrl}/gradio_api/upload`, {
        method: "POST",
        body: uploadFormData,
      });

      if (!uploadRes.ok) {
        throw new Error("Failed to upload image to Hugging Face Space.");
      }

      const uploadResult = await uploadRes.json();
      // Gradio 4.x returns ["/tmp/gradio/.../scan.jpg"] (array of path strings)
      // Gradio 5.x returns [{path, url, size, orig_name, mime_type}] (array of objects)
      const uploadedItem = uploadResult[0];
      const uploadedPath = typeof uploadedItem === "string" ? uploadedItem : uploadedItem?.path;
      const gradioFileData = typeof uploadedItem === "string"
        ? { path: uploadedItem, meta: { _type: "gradio.FileData" } }
        : { ...uploadedItem, meta: { _type: "gradio.FileData" } };
      console.log(`[Chatbot] Upload successful on HF Space: ${uploadedPath}`);

      // 3. Trigger prediction job via Gradio call/predict
      // data = [img_object, task_string]  (img first, then task — matches app.py inputs order)
      const predictRes = await fetch(`${serviceUrl}/gradio_api/call/predict`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          data: [gradioFileData, task],
        }),
      });

      if (!predictRes.ok) {
        throw new Error("Failed to initialize prediction job on Hugging Face Space.");
      }

      const predictResult = await predictRes.json();
      const eventId = predictResult.event_id;
      console.log(`[Chatbot] Gradio prediction event initialized: ${eventId}`);

      // 4. Poll the SSE stream for completion
      const streamRes = await fetch(`${serviceUrl}/gradio_api/call/predict/${eventId}`);
      if (!streamRes.ok) {
        throw new Error("Failed to read prediction status stream from Hugging Face Space.");
      }

      const reader = streamRes.body.getReader();
      const decoder = new TextDecoder();
      let buffer = "";
      let predictionData = null;
      let lastEvent = "";

      while (true) {
        const { value, done } = await reader.read();

        // On stream close, flush any remaining buffered content
        if (done) {
          if (buffer.trim().startsWith("data:")) {
            const dataContent = buffer.trim().substring(5).trim();
            if (dataContent && dataContent !== "null") {
              try {
                const parsed = JSON.parse(dataContent);
                const arr = Array.isArray(parsed) ? parsed : (parsed.data || null);
                if (arr && arr.length >= 1) predictionData = arr;
              } catch (_) {}
            }
          }
          break;
        }

        buffer += decoder.decode(value, { stream: true });
        const lines = buffer.split("\n");
        buffer = lines.pop(); // Keep partial line in buffer

        for (const line of lines) {
          const trimmed = line.trim();
          if (trimmed.startsWith("event:")) {
            lastEvent = trimmed.substring(6).trim();
            console.log(`[Chatbot] SSE event: ${lastEvent}`);
          } else if (trimmed.startsWith("data:")) {
            const dataContent = trimmed.substring(5).trim();
            if (dataContent && dataContent !== "null") {
              try {
                const parsed = JSON.parse(dataContent);
                // Accept array result from any event — heartbeats are "null" (filtered above),
                // process_starts sends {} with no .data array (filtered by arr.length check).
                // This handles complete / process_completed / generating / process_generating.
                const arr = Array.isArray(parsed) ? parsed : (parsed.data || null);
                if (arr && Array.isArray(arr) && arr.length >= 1) {
                  predictionData = arr;
                  console.log(`[Chatbot] SSE result captured (event=${lastEvent}):`, arr[0]);
                }
              } catch (_) {
                // Ignore non-JSON lines
              }
            }
          }
        }

        if (predictionData && Array.isArray(predictionData) && predictionData.length >= 1) {
          break;
        }
      }

      if (!predictionData) {
        throw new Error("Prediction timed out or failed on Hugging Face Space.");
      }

      // New space returns a single string: e.g. "COVID (98.54%)"
      const rawOutput = predictionData[0] || "";

      // Parse label and confidence from the combined string
      const match = rawOutput.match(/^(.+?)\s*\(([\d.]+)%\)$/);
      const label = match ? match[1].trim() : rawOutput;
      const confidence = match ? parseFloat(match[2]) / 100 : null;

      result = {
        label,
        confidence,
        report: rawOutput,
        report_ar: _buildArabicReport(label, confidence, task),
      };

    } else {
      // Local Flask Server fallback
      console.log(`[Chatbot] Local server detected. Querying Python Flask directly: ${serviceUrl}/predict`);
      const response = await fetch(`${serviceUrl}/predict`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          image_url: imageUrl,
          scan_type: scanType,
        }),
      });

      if (!response.ok) {
        const errorData = await response.json().catch(() => ({}));
        throw new Error(errorData.error || "Failed to analyze the medical image scan.");
      }

      const flaskResult = await response.json();
      result = {
        label: flaskResult.label,
        confidence: flaskResult.confidence,
        report_ar: flaskResult.report_ar,
      };
    }

    // Save the scan transaction to the database
    const message = await Message.create({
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

    res.json({
      message,
      result: {
        label: result.label,
        confidence: result.confidence,
        reportAr: result.report_ar,
        imageUrl,
      },
    });
  } catch (error) {
    console.error("[Chatbot Error] analyzeScan:", error.message);
    res.status(500).json({ message: error.message });
  }
};
