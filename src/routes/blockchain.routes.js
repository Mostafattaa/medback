const express = require("express");
const router = express.Router();
const {
  getChain,
  verifyChain,
  getBlock,
} = require("../controllers/blockchain.controller");

// All blockchain inspection routes are public (read-only)
router.get("/chain", getChain);
router.get("/verify", verifyChain);
router.get("/block/:hash", getBlock);

module.exports = router;
