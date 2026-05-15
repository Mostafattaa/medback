const crypto = require("crypto");
const BlockModel = require("../models/block.model");

// ---------------------------------------------------------------------------
// Block Class (Helper)
// ---------------------------------------------------------------------------
class Block {
  constructor(index, timestamp, data, previousHash = "") {
    this.index = index;
    this.timestamp = timestamp;
    this.data = data;
    this.previousHash = previousHash;
    this.nonce = 0;
    this.hash = this.calculateHash();
  }

  calculateHash() {
    return crypto
      .createHash("sha256")
      .update(
        this.index +
          this.timestamp +
          JSON.stringify(this.data) +
          this.previousHash +
          this.nonce,
      )
      .digest("hex");
  }

  mineBlock(difficulty = 2) {
    while (this.hash.substring(0, difficulty) !== "0".repeat(difficulty)) {
      this.nonce++;
      this.hash = this.calculateHash();
    }
  }
}

// ---------------------------------------------------------------------------
// Blockchain Class
// ---------------------------------------------------------------------------
class Blockchain {
  constructor(difficulty = 2) {
    this.difficulty = difficulty;
    this.chain = [];
    this.isInitialized = false;
  }

  /**
   * Initializes the blockchain by loading from the database or creating a genesis block.
   */
  async initialize() {
    if (this.isInitialized) return;

    try {
      const blocks = await BlockModel.find().sort({ index: 1 }).lean();
      
      if (blocks.length > 0) {
        this.chain = blocks;
      } else {
        // Create Genesis Block if DB is empty
        const genesis = new Block(0, new Date().toISOString(), "Genesis Block", "0");
        genesis.mineBlock(this.difficulty);
        
        const genesisDoc = await BlockModel.create(genesis);
        this.chain = [genesisDoc.toObject()];
      }
      
      this.isInitialized = true;
      console.log(`[Blockchain] Initialized with ${this.chain.length} blocks.`);
    } catch (err) {
      console.error("[Blockchain] Initialization failed:", err.message);
    }
  }

  getLatestBlock() {
    return this.chain[this.chain.length - 1];
  }

  /**
   * Add a new block with the given data payload.
   * Persists to MongoDB.
   */
  async addBlock(data) {
    if (!this.isInitialized) await this.initialize();

    const latest = this.getLatestBlock();
    const newBlock = new Block(
      this.chain.length,
      new Date().toISOString(),
      data,
      latest.hash,
    );
    newBlock.mineBlock(this.difficulty);

    // Persist to DB
    const blockDoc = await BlockModel.create(newBlock);
    const blockObj = blockDoc.toObject();
    
    this.chain.push(blockObj);
    return blockObj;
  }

  isChainValid() {
    for (let i = 1; i < this.chain.length; i++) {
      const current = this.chain[i];
      const previous = this.chain[i - 1];

      const recomputed = crypto
        .createHash("sha256")
        .update(
          current.index +
            current.timestamp +
            JSON.stringify(current.data) +
            current.previousHash +
            current.nonce,
        )
        .digest("hex");

      if (current.hash !== recomputed) return false;
      if (current.previousHash !== previous.hash) return false;
    }
    return true;
  }

  getBlockByHash(hash) {
    return this.chain.find((b) => b.hash === hash) || null;
  }

  getChain() {
    return this.chain;
  }
}

// Singleton instance
const blockchainInstance = new Blockchain(2);

module.exports = { Blockchain, Block, blockchainInstance };
