const express = require("express");
const router = express.Router();
const { analyzeMessage, analyzeScan } = require("../controllers/chatbot.controller");
const { protect, isUser } = require("../middleware/auth.middleware");
const { uploadReport } = require("../middleware/upload.middleware");

router.post("/analyze", protect, isUser, analyzeMessage);
router.post("/scan", protect, isUser, uploadReport.single("image"), analyzeScan);

module.exports = router;
