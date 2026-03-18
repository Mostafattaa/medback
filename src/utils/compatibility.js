/**
 * MedBridge — Blood & Plasma Compatibility Logic
 * Spec sections 4, 5, 6
 */

// ─────────────────────────────────────────────────────────────────────────────
// Section 4: Blood Donation Compatibility (Donor → Recipient)
// ─────────────────────────────────────────────────────────────────────────────
const BLOOD_DONATE_TO = {
  "O-": ["O-", "O+", "A-", "A+", "B-", "B+", "AB-", "AB+"],
  "O+": ["O+", "A+", "B+", "AB+"],
  "A-": ["A-", "A+", "AB-", "AB+"],
  "A+": ["A+", "AB+"],
  "B-": ["B-", "B+", "AB-", "AB+"],
  "B+": ["B+", "AB+"],
  "AB-": ["AB-", "AB+"],
  "AB+": ["AB+"],
};

// ─────────────────────────────────────────────────────────────────────────────
// Section 5: Blood Receiving Compatibility (Recipient ← Donors)
// ─────────────────────────────────────────────────────────────────────────────
const BLOOD_RECEIVE_FROM = {
  "O-": ["O-"],
  "O+": ["O-", "O+"],
  "A-": ["O-", "A-"],
  "A+": ["O-", "O+", "A-", "A+"],
  "B-": ["O-", "B-"],
  "B+": ["O-", "O+", "B-", "B+"],
  "AB-": ["O-", "A-", "B-", "AB-"],
  "AB+": ["O-", "O+", "A-", "A+", "B-", "B+", "AB-", "AB+"],
};

// ─────────────────────────────────────────────────────────────────────────────
// Section 6: Plasma Compatibility
// ABO group only (Rh irrelevant for plasma)
// ─────────────────────────────────────────────────────────────────────────────
const PLASMA_DONATE_TO = {
  AB: ["AB", "A", "B", "O"], // Universal plasma donor
  A: ["A", "O"],
  B: ["B", "O"],
  O: ["O"], // Universal plasma recipient
};

/**
 * Extract the ABO group from a full blood type string (e.g. "A+" → "A", "AB-" → "AB")
 */
const getABOGroup = (bloodType) => bloodType.replace(/[+-]$/, "");

// ─────────────────────────────────────────────────────────────────────────────
// Exported Functions
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Returns the list of blood types a donor of `donorBloodType` can donate whole blood to.
 * @param {string} donorBloodType  e.g. "O-"
 * @returns {string[]}
 */
const getBloodDonateTo = (donorBloodType) =>
  BLOOD_DONATE_TO[donorBloodType] || [];

/**
 * Returns the list of blood types a recipient of `recipientBloodType` can receive from.
 * @param {string} recipientBloodType  e.g. "AB+"
 * @returns {string[]}
 */
const getBloodReceiveFrom = (recipientBloodType) =>
  BLOOD_RECEIVE_FROM[recipientBloodType] || [];

/**
 * Checks if donorBloodType is compatible with recipientBloodType for whole blood.
 * @returns {boolean}
 */
const isBloodCompatible = (donorBloodType, recipientBloodType) => {
  const compatibleDonors = BLOOD_RECEIVE_FROM[recipientBloodType] || [];
  return compatibleDonors.includes(donorBloodType);
};

/**
 * Returns the list of ABO recipient groups a plasma donor of `donorBloodType` can donate to.
 * @param {string} donorBloodType  e.g. "AB+" or "AB" — Rh is ignored for plasma
 * @returns {string[]}
 */
const getPlasmaDonateTo = (donorBloodType) => {
  const aboGroup = getABOGroup(donorBloodType);
  return PLASMA_DONATE_TO[aboGroup] || [];
};

/**
 * Checks if donorBloodType is compatible with recipientBloodType for plasma.
 * @param {string} donorBloodType      e.g. "AB+"
 * @param {string} recipientBloodType  e.g. "O-"
 * @returns {boolean}
 */
const isPlasmaCompatible = (donorBloodType, recipientBloodType) => {
  const donorABO = getABOGroup(donorBloodType);
  const recipientABO = getABOGroup(recipientBloodType);
  return (PLASMA_DONATE_TO[donorABO] || []).includes(recipientABO);
};

module.exports = {
  getBloodDonateTo,
  getBloodReceiveFrom,
  isBloodCompatible,
  getPlasmaDonateTo,
  isPlasmaCompatible,
  BLOOD_DONATE_TO,
  BLOOD_RECEIVE_FROM,
  PLASMA_DONATE_TO,
};
