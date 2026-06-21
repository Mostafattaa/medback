const express = require("express");
const router = express.Router();
const { protect, isUser } = require("../middleware/auth.middleware");
const {
  chatWithAI,
  listSessions,
  getSession,
  archiveSession,
} = require("../controllers/ai-chat.controller");

router.use(protect, isUser);

router.post("/chat", chatWithAI);
router.get("/sessions", listSessions);
router.get("/sessions/:id", getSession);
router.patch("/sessions/:id/archive", archiveSession);

module.exports = router;
