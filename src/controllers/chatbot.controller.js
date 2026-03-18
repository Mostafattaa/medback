const Message = require("../models/message.model");

// @desc    Analyze Message (AI Chatbot Integration Placeholder)
// @route   POST /api/chatbot/analyze
exports.analyzeMessage = async (req, res) => {
  try {
    const { questions, symptoms } = req.body;

    // 1. Save the user's inquiry to the database for history
    const message = await Message.create({
      questions,
      symptoms,
      userId: req.user._id,
    });

    // ------------------------------------------------------------------------
    // TODO: AI MODEL INTEGRATION GOES HERE
    // Send `questions` and `symptoms` to the external AI service (e.g. OpenAI,
    // Gemini, or a custom Python microservice) and await the response.
    // ------------------------------------------------------------------------

    // 2. Mock response until the AI is integrated
    const recommendations =
      "The AI clinical assistant is currently under development. Please check back later.";

    res.json({ message, recommendations });
  } catch (error) {
    res.status(400).json({ message: error.message });
  }
};
