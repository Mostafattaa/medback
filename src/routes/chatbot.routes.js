const express = require("express");
const router = express.Router();
const { analyzeMessage } = require("../controllers/chatbot.controller");
const { protect, isUser } = require("../middleware/auth.middleware");

router.post("/analyze", protect, isUser, analyzeMessage);

module.exports = router;
