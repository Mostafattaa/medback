const blockchainService = require("../blockchain/blockchainService");
const { getFullChain, verifyChain, getBlockByHash } = blockchainService;

// @desc  Get the full blockchain
// @route GET /api/blockchain/chain
exports.getChain = (req, res) => {
  try {
    const chain = getFullChain();
    res.json({ length: chain.length, chain });
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};

// @desc  Verify blockchain integrity
// @route GET /api/blockchain/verify
exports.verifyChain = (req, res) => {
  try {
    const result = verifyChain();
    res.json(result);
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};

// @desc  Get a specific block by its hash
// @route GET /api/blockchain/block/:hash
exports.getBlock = (req, res) => {
  try {
    const block = getBlockByHash(req.params.hash);
    if (!block) {
      return res.status(404).json({ message: "Block not found" });
    }
    res.json(block);
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};
