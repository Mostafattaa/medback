const { blockchainInstance } = require("./blockchain");

/**
 * Records a new donation request on the blockchain.
 * @param {object} requestDoc - Mongoose document for the DonationRequest
 * @returns {Promise<{ txHash: string, blockIndex: number }>}
 */
async function recordDonationRequest(requestDoc) {
  const data = {
    event: "DONATION_REQUEST_CREATED",
    requestId: requestDoc.requestId,
    mongoId: requestDoc._id.toString(),
    userId: requestDoc.userId.toString(),
    bloodType: requestDoc.bloodType,
    location: requestDoc.location,
    date: requestDoc.date,
    status: requestDoc.status,
    recordedAt: new Date().toISOString(),
  };

  const block = await blockchainInstance.addBlock(data);
  return { txHash: block.hash, blockIndex: block.index };
}

/**
 * Records a new receive request on the blockchain.
 * @param {object} requestDoc - Mongoose document for the ReceiveRequest
 * @returns {Promise<{ txHash: string, blockIndex: number }>}
 */
async function recordReceiveRequest(requestDoc) {
  const data = {
    event: "RECEIVE_REQUEST_CREATED",
    receiveId: requestDoc.receiveId,
    mongoId: requestDoc._id.toString(),
    receivedDate: requestDoc.receivedDate,
    status: requestDoc.status,
    recordedAt: new Date().toISOString(),
  };

  const block = await blockchainInstance.addBlock(data);
  return { txHash: block.hash, blockIndex: block.index };
}

/**
 * Records a hospital review decision (accept / reject) on the blockchain.
 * @param {object} requestDoc - The updated request document (after status change)
 * @param {object} reviewer   - The hospital document (req.hospital)
 * @param {string} decision   - "Accepted" | "Rejected"
 * @param {string} requestType - "donation" | "receive"
 * @returns {Promise<{ txHash: string, blockIndex: number }>}
 */
async function recordReview(requestDoc, reviewer, decision, requestType) {
  const data = {
    event: "REQUEST_REVIEWED",
    requestType,
    mongoId: requestDoc._id.toString(),
    newStatus: decision,
    reviewedBy: {
      hospitalId: reviewer._id.toString(),
      hospitalName: reviewer.name || "Unknown",
    },
    recordedAt: new Date().toISOString(),
  };

  const block = await blockchainInstance.addBlock(data);
  return { txHash: block.hash, blockIndex: block.index };
}

/**
 * Returns the full blockchain.
 */
function getFullChain() {
  return blockchainInstance.getChain();
}

/**
 * Returns { valid: boolean } indicating chain integrity.
 */
function verifyChain() {
  return { valid: blockchainInstance.isChainValid() };
}

/**
 * Returns a single block matching the given hash, or null.
 */
function getBlockByHash(hash) {
  return blockchainInstance.getBlockByHash(hash);
}

/**
 * Records a completed donation on the blockchain.
 * @param {object} donationData - Data about the completed donation
 * @returns {Promise<{ txHash: string, blockIndex: number }>}
 */
async function recordDonation(donationData) {
  const data = {
    event: "DONATION_COMPLETED",
    ...donationData,
    recordedAt: new Date().toISOString(),
  };

  const block = await blockchainInstance.addBlock(data);
  return { txHash: block.hash, blockIndex: block.index };
}

module.exports = {
  recordDonationRequest,
  recordReceiveRequest,
  recordReview,
  recordDonation,
  getFullChain,
  verifyChain,
  getBlockByHash,
};
