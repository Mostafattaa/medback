const mongoose = require("mongoose");
const getNextSequence = require("../utils/autoIncrement");

/**
 * MedicalRecord — stores all donor health data required by the MedBridge
 * eligibility spec (section 8 — Required Database Fields).
 *
 * This document is created once per user (during onboarding) and updated
 * whenever the user updates their health info.
 *
 * Eligibility is auto-calculated server-side on every save using
 * the eligibility engine (src/utils/eligibility.js).
 */
const medicalRecordSchema = new mongoose.Schema(
  {
    recordId: { type: Number, unique: true },

    userId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
      unique: true, // one record per user
    },

    // ── Identity / Demographics ───────────────────────────────────────────
    dateOfBirth: { type: Date, required: true },
    gender: {
      type: String,
      enum: ["Male", "Female"],
      required: true,
    },

    // ── Biometrics ────────────────────────────────────────────────────────
    weight: { type: Number, required: true }, // kg
    height: { type: Number }, // cm (optional, for BMI)

    // ── Blood Type ────────────────────────────────────────────────────────
    bloodType: {
      type: String,
      enum: ["O-", "O+", "A-", "A+", "B-", "B+", "AB-", "AB+", "unknown"],
      required: true,
    },

    // ── Clinical Measurements ─────────────────────────────────────────────
    hemoglobin: { type: Number }, // g/dL
    proteinLevel: { type: Number }, // g/dL  (required for plasma)
    bloodPressureSystolic: { type: Number }, // mmHg
    bloodPressureDiastolic: { type: Number }, // mmHg
    pulse: { type: Number }, // bpm
    temperature: { type: Number }, // °C

    // ── Medical History / Chronic Conditions ──────────────────────────────
    chronicDiseases: { type: String }, // free text

    // Permanent deferral — must be set by hospital/admin only
    permanentlyDeferred: { type: Boolean, default: false },
    permanentDeferralReason: { type: String },

    // ── Donation History ──────────────────────────────────────────────────
    lastBloodDonationDate: { type: Date },
    lastPlasmaDonationDate: { type: Date },
    plasmaDonationsThisYear: { type: Number, default: 0 }, // resets each Jan 1

    // ── Auto-Calculated Eligibility (server-side, section 7) ────────────
    // Blood
    bloodEligible: { type: Boolean, default: null },
    bloodEligibilityReason: { type: String, default: null },
    nextBloodEligibleDate: { type: Date, default: null },

    // Plasma
    plasmaEligible: { type: Boolean, default: null },
    plasmaEligibilityReason: { type: String, default: null },
    plasmaAllowedVolumeML: { type: Number, default: null },
    nextPlasmaEligibleDate: { type: Date, default: null },
  },
  { timestamps: true },
);

// ── Auto-increment recordId ───────────────────────────────────────────────────
medicalRecordSchema.pre("save", async function () {
  if (this.isNew) {
    this.recordId = await getNextSequence("recordId");
  }
});
// ── Auto-calculate eligibility on every save ──────────────────────────────────
medicalRecordSchema.pre("save", async function () {
  const { checkFullEligibility } = require("../utils/eligibility");
  const result = checkFullEligibility(this);

  // Blood
  this.bloodEligible = result.blood.eligible;
  this.bloodEligibilityReason = result.blood.reason;
  this.nextBloodEligibleDate = result.blood.nextEligibleDate || null;

  // Plasma
  this.plasmaEligible = result.plasma.eligible;
  this.plasmaEligibilityReason = result.plasma.reason;
  this.plasmaAllowedVolumeML = result.plasma.allowedVolumeML || null;
  this.nextPlasmaEligibleDate = result.plasma.nextEligibleDate || null;
});

// ── Indexes for eligibility job queries (lean reads, fast lookups) ────────────
medicalRecordSchema.index(
  { nextBloodEligibleDate: 1, bloodEligible: 1, permanentlyDeferred: 1 },
  { name: "idx_blood_eligibility" }
);
medicalRecordSchema.index(
  { nextPlasmaEligibleDate: 1, plasmaEligible: 1, permanentlyDeferred: 1 },
  { name: "idx_plasma_eligibility" }
);

// ── Convenience method — recalculate without saving ──────────────────────────
medicalRecordSchema.methods.getEligibilityStatus = function () {
  const { checkFullEligibility } = require("../utils/eligibility");
  return checkFullEligibility(this);
};

// ── After a blood donation is confirmed — update dates ────────────────────────
medicalRecordSchema.methods.recordBloodDonation = function () {
  this.lastBloodDonationDate = new Date();
  return this.save();
};

// ── After a plasma donation is confirmed — update dates & count ───────────────
medicalRecordSchema.methods.recordPlasmaDonation = function () {
  const now = new Date();
  const currentYear = now.getFullYear();
  const lastYear = this.lastPlasmaDonationDate
    ? new Date(this.lastPlasmaDonationDate).getFullYear()
    : null;

  // Reset counter if it's a new calendar year
  if (lastYear !== currentYear) {
    this.plasmaDonationsThisYear = 0;
  }
  this.plasmaDonationsThisYear += 1;
  this.lastPlasmaDonationDate = now;
  return this.save();
};

const MedicalRecord = mongoose.model("MedicalRecord", medicalRecordSchema);
module.exports = MedicalRecord;