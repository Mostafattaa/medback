const express = require("express");
const router = express.Router();
const { analyzeScan } = require("../controllers/chatbot.controller");
const { protect, isUser } = require("../middleware/auth.middleware");
const { uploadReport } = require("../middleware/upload.middleware");

router.post("/scan", protect, isUser, uploadReport.single("image"), analyzeScan);

module.exports = router;
