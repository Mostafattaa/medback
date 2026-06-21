const Message = require("../models/message.model");

const AI_CHAT_URL = process.env.MEDBRIDGE_AI_CHAT_URL || "https://medbridge-ai-backend-production.up.railway.app";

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

    const imageUrl = req.file.path; // Cloudinary URL
    const serviceUrl = process.env.PYTHON_AI_SERVICE_URL || "http://127.0.0.1:5005";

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
      const uploadedPath = uploadResult[0];
      console.log(`[Chatbot] Upload successful on HF Space: ${uploadedPath}`);

      // 3. Trigger prediction job via Gradio call/predict
      const predictRes = await fetch(`${serviceUrl}/gradio_api/call/predict`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          data: [
            scanType,
            { path: uploadedPath, meta: { _type: "gradio.File" } }
          ]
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
        if (done) break;

        buffer += decoder.decode(value, { stream: true });
        const lines = buffer.split("\n");
        buffer = lines.pop(); // Keep partial line in buffer

        for (const line of lines) {
          const trimmed = line.trim();
          if (trimmed.startsWith("event:")) {
            lastEvent = trimmed.substring(6).trim();
          } else if (trimmed.startsWith("data:")) {
            const dataContent = trimmed.substring(5).trim();
            if (dataContent && dataContent !== "null") {
              try {
                const parsed = JSON.parse(dataContent);
                // Gradio sends { data: [...] } on 'complete', or plain array
                if (lastEvent === "complete" || lastEvent === "generating") {
                  predictionData = Array.isArray(parsed) ? parsed : (parsed.data || null);
                }
              } catch (err) {
                // Ignore heartbeat or non-JSON lines
              }
            }
          }
        }

        // Exit as soon as we captured the complete result
        if (predictionData && Array.isArray(predictionData) && predictionData.length >= 3) {
          break;
        }
      }

      if (!predictionData) {
        throw new Error("Prediction timed out or failed on Hugging Face Space.");
      }

      const label = predictionData[0];
      const confidenceStr = predictionData[1]; // e.g. "98.54%"
      const reportAr = predictionData[2];

      const confidence = parseFloat(String(confidenceStr).replace("%", "")) / 100;

      result = {
        label,
        confidence,
        report_ar: reportAr,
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
