const { AiChatSession, AiChatMessage } = require("../models/ai-chat.model");

const AI_CHAT_URL =
  process.env.MEDBRIDGE_AI_CHAT_URL ||
  "https://medbridge-ai-backend-production.up.railway.app";
const AI_SERVICE_TIMEOUT_MS = 30000;

async function callAiService(payload) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), AI_SERVICE_TIMEOUT_MS);
  try {
    const response = await fetch(`${AI_CHAT_URL}/chat`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
      signal: controller.signal,
    });
    if (!response.ok) {
      throw new Error(`AI service returned ${response.status}`);
    }
    return await response.json();
  } finally {
    clearTimeout(timeout);
  }
}

// POST /api/ai-chat/chat
exports.chatWithAI = async (req, res) => {
  try {
    const userId = req.user._id;
    const { message, conversationId, source = "web", language } = req.body;

    if (!message || !message.trim()) {
      return res.status(400).json({ message: "message is required" });
    }

    // Find or create session
    let session = conversationId
      ? await AiChatSession.findOne({ _id: conversationId, userId, status: "active" })
      : null;

    if (!session) {
      session = await AiChatSession.create({
        userId,
        source,
        language: language || "ar",
        title: message.slice(0, 60),
        lastMessageAt: new Date(),
      });
    }

    // Load last 10 visible messages for context
    const recentMessages = await AiChatMessage.find({
      sessionId: session._id,
      userId,
      isVisibleToUser: true,
      role: { $in: ["user", "assistant"] },
    })
      .sort({ createdAt: -1 })
      .limit(10)
      .lean();

    const history = recentMessages
      .reverse()
      .map((m) => ({ role: m.role, content: m.content }));

    // Save user message
    await AiChatMessage.create({
      sessionId: session._id,
      userId,
      role: "user",
      content: message,
      language: language || session.language,
      isVisibleToUser: true,
    });

    // Call Railway AI service
    const aiResponse = await callAiService({
      user_id: String(userId),
      conversation_id: String(session._id),
      language: language || session.language,
      source,
      message,
      history,
    });

    // Save assistant message with metadata
    await AiChatMessage.create({
      sessionId: session._id,
      userId,
      role: "assistant",
      content: aiResponse.answer,
      language: aiResponse.case_state_update?.language || language || session.language,
      isVisibleToUser: true,
      aiMetadata: {
        mode: aiResponse.mode,
        urgency: aiResponse.urgency_level,
        possibleDiagnosis: aiResponse.possible_diagnosis,
        displayDiagnosisAr: aiResponse.display_diagnosis_ar,
        doctorSuggestion: aiResponse.suggested_doctor,
        displayDoctorAr: aiResponse.display_doctor_ar,
        followUpQuestions: aiResponse.follow_up_questions || [],
        safetyFlags: aiResponse.case_state_update?.safety_flags || [],
        confidence: aiResponse.confidence,
        extractedSymptoms: aiResponse.extracted_symptoms || [],
        precautions: aiResponse.precautions || [],
      },
    });

    // Update session state
    session.lastKnownCaseState = aiResponse.case_state_update || {};
    session.lastMessageAt = new Date();
    await session.save();

    return res.json({
      conversationId: String(session._id),
      answer: aiResponse.answer,
      mode: aiResponse.mode,
      urgencyLevel: aiResponse.urgency_level,
      possibleDiagnosis: aiResponse.possible_diagnosis,
      displayDiagnosisAr: aiResponse.display_diagnosis_ar,
      suggestedDoctor: aiResponse.suggested_doctor,
      displayDoctorAr: aiResponse.display_doctor_ar,
      confidence: aiResponse.confidence,
      extractedSymptoms: aiResponse.extracted_symptoms || [],
      precautions: aiResponse.precautions || [],
      followUpQuestions: aiResponse.follow_up_questions || [],
      needsFollowUp: aiResponse.needs_follow_up || false,
    });
  } catch (error) {
    console.error("[AI Chat Error]", error.message);
    if (error.name === "AbortError") {
      return res.status(504).json({ message: "AI service timed out. Please try again." });
    }
    res.status(502).json({ message: "AI service unavailable. Please try again." });
  }
};

// GET /api/ai-chat/sessions
exports.listSessions = async (req, res) => {
  try {
    const sessions = await AiChatSession.find({
      userId: req.user._id,
      status: "active",
    })
      .sort({ lastMessageAt: -1 })
      .limit(30)
      .lean();
    res.json({ sessions });
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};

// GET /api/ai-chat/sessions/:id
exports.getSession = async (req, res) => {
  try {
    const session = await AiChatSession.findOne({
      _id: req.params.id,
      userId: req.user._id,
    }).lean();
    if (!session) return res.status(404).json({ message: "Chat not found" });

    const messages = await AiChatMessage.find({
      sessionId: session._id,
      userId: req.user._id,
      isVisibleToUser: true,
    })
      .sort({ createdAt: 1 })
      .lean();

    res.json({ session, messages });
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};

// PATCH /api/ai-chat/sessions/:id/archive
exports.archiveSession = async (req, res) => {
  try {
    const session = await AiChatSession.findOneAndUpdate(
      { _id: req.params.id, userId: req.user._id },
      { status: "archived" },
      { new: true }
    );
    if (!session) return res.status(404).json({ message: "Chat not found" });
    res.json({ session });
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};
