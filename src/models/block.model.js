const mongoose = require("mongoose");

const blockSchema = new mongoose.Schema({
  index: { type: Number, required: true, unique: true },
  timestamp: { type: String, required: true },
  data: { type: mongoose.Schema.Types.Mixed, required: true },
  previousHash: { type: String, required: true },
  nonce: { type: Number, required: true },
  hash: { type: String, required: true, unique: true },
});

const Block = mongoose.model("Block", blockSchema);

module.exports = Block;
