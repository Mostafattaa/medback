const crypto = require("crypto");
const fs = require("fs");
const path = require("path");

// For Vercel/serverless: use /tmp directory (ephemeral)
const CHAIN_FILE = process.env.VERCEL 
  ? path.join('/tmp', 'chain.json')
  : path.join(__dirname, "chain.json");

// ---------------------------------------------------------------------------
// Block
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

  /**
   * Simple proof-of-work: hash must start with `difficulty` zeroes.
   */
  mineBlock(difficulty = 2) {
    while (this.hash.substring(0, difficulty) !== "0".repeat(difficulty)) {
      this.nonce++;
      this.hash = this.calculateHash();
    }
  }
}

// ---------------------------------------------------------------------------
// Blockchain
// ---------------------------------------------------------------------------
class Blockchain {
  constructor(difficulty = 2) {
    this.difficulty = difficulty;
    this.chain = [];
    this._load();
  }

  // ---- Genesis / persistence ----

  _createGenesisBlock() {
    const genesis = new Block(
      0,
      new Date().toISOString(),
      "Genesis Block",
      "0",
    );
    genesis.mineBlock(this.difficulty);
    return genesis;
  }

  _load() {
    if (fs.existsSync(CHAIN_FILE)) {
      try {
        const raw = fs.readFileSync(CHAIN_FILE, "utf8");
        const parsed = JSON.parse(raw);
        // Re-hydrate as plain objects (no need for Block instances for stored chain)
        this.chain = parsed;
        return;
      } catch (_) {
        // corrupted file — start fresh
      }
    }
    this.chain = [this._createGenesisBlock()];
    this._persist();
  }

  _persist() {
    try {
      fs.writeFileSync(CHAIN_FILE, JSON.stringify(this.chain, null, 2), "utf8");
    } catch (err) {
      console.error("[Blockchain] Failed to persist chain:", err.message);
    }
  }

  // ---- Public API ----

  getLatestBlock() {
    return this.chain[this.chain.length - 1];
  }

  /**
   * Add a new block with the given data payload.
   * @returns {object} The newly added block
   */
  addBlock(data) {
    const latest = this.getLatestBlock();
    const newBlock = new Block(
      this.chain.length,
      new Date().toISOString(),
      data,
      latest.hash,
    );
    newBlock.mineBlock(this.difficulty);
    this.chain.push(newBlock);
    this._persist();
    return newBlock;
  }

  /**
   * Returns true if the chain has not been tampered with.
   */
  isChainValid() {
    for (let i = 1; i < this.chain.length; i++) {
      const current = this.chain[i];
      const previous = this.chain[i - 1];

      // Re-compute hash to check integrity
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

  /**
   * Finds and returns a block by its hash value.
   */
  getBlockByHash(hash) {
    return this.chain.find((b) => b.hash === hash) || null;
  }

  getChain() {
    return this.chain;
  }
}

// Singleton instance shared across the process
const blockchainInstance = new Blockchain(2);

module.exports = { Blockchain, Block, blockchainInstance };
