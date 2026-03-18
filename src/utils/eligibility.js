/**
 * MedBridge — Eligibility Logic Engine
 * Spec sections 2, 3, 7
 *
 * All checks are server-side per section 9 (Safety Requirements).
 * Frontend validation cannot replace this logic.
 */

const BLOOD_DONATION_INTERVAL_DAYS = 56; // Section 2
const PLASMA_DONATION_MIN_DAYS = 7; // Section 3 — minimum interval
const PLASMA_DONATIONS_PER_YEAR = 24; // Section 3 — max per year

// ─────────────────────────────────────────────────────────────────────────────
// Helper
// ─────────────────────────────────────────────────────────────────────────────

const daysBetween = (dateA, dateB) => {
  const msPerDay = 1000 * 60 * 60 * 24;
  return Math.floor((dateB - dateA) / msPerDay);
};

const calcAge = (dateOfBirth) => {
  const today = new Date();
  const dob = new Date(dateOfBirth);
  let age = today.getFullYear() - dob.getFullYear();
  const m = today.getMonth() - dob.getMonth();
  if (m < 0 || (m === 0 && today.getDate() < dob.getDate())) age--;
  return age;
};

/**
 * Allowed plasma donation volume (ml) by weight — Section 3
 * @param {number} weight  kg
 * @returns {number} ml
 */
const plasmaVolume = (weight) => {
  if (weight >= 70) return 800;
  if (weight >= 60) return 750;
  if (weight >= 50) return 625;
  return 0; // ineligible
};

// ─────────────────────────────────────────────────────────────────────────────
// Result Builder
// ─────────────────────────────────────────────────────────────────────────────

const pass = (extra = {}) => ({ eligible: true, reason: null, ...extra });
const fail = (reason, extra = {}) => ({ eligible: false, reason, ...extra });

// ─────────────────────────────────────────────────────────────────────────────
// Section 7 — Full Eligibility Check Order
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Check whole blood donation eligibility.
 *
 * @param {Object} record  Medical record fields (all from the MedicalRecord document)
 * @param {string} record.gender                  "Male" | "Female"
 * @param {Date}   record.dateOfBirth
 * @param {number} record.weight                  kg
 * @param {number} record.hemoglobin              g/dL
 * @param {number} record.bloodPressureSystolic   mmHg
 * @param {number} record.bloodPressureDiastolic  mmHg
 * @param {number} record.pulse                   bpm
 * @param {number} record.temperature             °C
 * @param {Date}   record.lastBloodDonationDate
 * @param {boolean} record.permanentlyDeferred
 * @param {string}  record.permanentDeferralReason
 *
 * @returns {{ eligible: boolean, reason: string|null, nextEligibleDate: Date|null }}
 */
const checkBloodEligibility = (record) => {
  const now = new Date();

  // Step 1 — Permanent deferrals
  if (record.permanentlyDeferred) {
    return fail(
      `Permanently deferred: ${record.permanentDeferralReason || "see medical record"}`,
    );
  }

  // Step 2 — Age  (18–65)
  const age = calcAge(record.dateOfBirth);
  if (age < 18) return fail(`Minimum age is 18 years (current: ${age})`);
  if (age > 65) return fail(`Maximum age is 65 years (current: ${age})`);

  // Step 3 — Weight (≥ 50 kg)
  if (record.weight < 50) {
    return fail(`Minimum weight is 50 kg (current: ${record.weight} kg)`);
  }

  // Step 4 — Hemoglobin
  const hgbMin = record.gender === "Female" ? 12.5 : 13.0;
  if (record.hemoglobin == null) {
    return fail("Hemoglobin level is required");
  }
  if (record.hemoglobin < hgbMin) {
    return fail(
      `Hemoglobin too low: need ≥ ${hgbMin} g/dL for ${record.gender}, current: ${record.hemoglobin} g/dL`,
    );
  }

  // Step 5 — Blood pressure
  if (
    record.bloodPressureSystolic == null ||
    record.bloodPressureDiastolic == null
  ) {
    return fail("Blood pressure reading is required");
  }
  if (record.bloodPressureSystolic < 90 || record.bloodPressureSystolic > 180) {
    return fail(
      `Systolic BP must be 90–180 mmHg (current: ${record.bloodPressureSystolic})`,
    );
  }
  if (
    record.bloodPressureDiastolic < 50 ||
    record.bloodPressureDiastolic > 100
  ) {
    return fail(
      `Diastolic BP must be 50–100 mmHg (current: ${record.bloodPressureDiastolic})`,
    );
  }

  // Step 6 — Pulse (50–100 bpm)
  if (record.pulse == null) return fail("Pulse reading is required");
  if (record.pulse < 50 || record.pulse > 100) {
    return fail(`Pulse must be 50–100 bpm (current: ${record.pulse})`);
  }

  // Step 7 — Temperature (≤ 37.5 °C)
  if (record.temperature == null)
    return fail("Temperature reading is required");
  if (record.temperature > 37.5) {
    return fail(
      `Temperature must be ≤ 37.5 °C (current: ${record.temperature})`,
    );
  }

  // Step 8 — Donation interval (56 days)
  if (record.lastBloodDonationDate) {
    const daysSince = daysBetween(new Date(record.lastBloodDonationDate), now);
    if (daysSince < BLOOD_DONATION_INTERVAL_DAYS) {
      const daysLeft = BLOOD_DONATION_INTERVAL_DAYS - daysSince;
      const nextDate = new Date(record.lastBloodDonationDate);
      nextDate.setDate(nextDate.getDate() + BLOOD_DONATION_INTERVAL_DAYS);
      return fail(
        `Must wait ${daysLeft} more day(s) before donating again (interval: 56 days)`,
        { nextEligibleDate: nextDate },
      );
    }
  }

  // All checks passed ✓
  return pass({ nextEligibleDate: null });
};

// ─────────────────────────────────────────────────────────────────────────────

/**
 * Check plasma donation eligibility.
 *
 * @param {Object} record
 * @param {Date}   record.dateOfBirth
 * @param {number} record.weight                kg
 * @param {number} record.proteinLevel          g/dL
 * @param {Date}   record.lastPlasmaDonationDate
 * @param {number} record.plasmaDonationsThisYear  count in the current calendar year
 * @param {boolean} record.permanentlyDeferred
 * @param {string}  record.permanentDeferralReason
 *
 * @returns {{ eligible: boolean, reason: string|null, allowedVolumeML: number|null, nextEligibleDate: Date|null }}
 */
const checkPlasmaEligibility = (record) => {
  const now = new Date();

  // Step 1 — Permanent deferrals
  if (record.permanentlyDeferred) {
    return fail(
      `Permanently deferred: ${record.permanentDeferralReason || "see medical record"}`,
    );
  }

  // Step 2 — Age (≥ 18)
  const age = calcAge(record.dateOfBirth);
  if (age < 18) return fail(`Minimum age is 18 years (current: ${age})`);

  // Step 3 — Weight (≥ 50 kg)
  if (record.weight < 50) {
    return fail(`Minimum weight is 50 kg (current: ${record.weight} kg)`);
  }

  // Step 4 — Protein level (≥ 6.0 g/dL)
  if (record.proteinLevel == null) {
    return fail("Protein level is required for plasma donation");
  }
  if (record.proteinLevel < 6.0) {
    return fail(
      `Protein level must be ≥ 6.0 g/dL (current: ${record.proteinLevel} g/dL)`,
    );
  }

  // Step 8 — Plasma donation interval (≥ 7 days)
  if (record.lastPlasmaDonationDate) {
    const daysSince = daysBetween(new Date(record.lastPlasmaDonationDate), now);
    if (daysSince < PLASMA_DONATION_MIN_DAYS) {
      const daysLeft = PLASMA_DONATION_MIN_DAYS - daysSince;
      const nextDate = new Date(record.lastPlasmaDonationDate);
      nextDate.setDate(nextDate.getDate() + PLASMA_DONATION_MIN_DAYS);
      return fail(
        `Must wait ${daysLeft} more day(s) before donating plasma again (minimum: 7 days)`,
        { nextEligibleDate: nextDate, allowedVolumeML: null },
      );
    }
  }

  // Annual limit (max 24 per year)
  const donationsThisYear = record.plasmaDonationsThisYear || 0;
  if (donationsThisYear >= PLASMA_DONATIONS_PER_YEAR) {
    return fail(
      `Annual plasma donation limit reached (${PLASMA_DONATIONS_PER_YEAR}/year). ` +
        `Resets on January 1.`,
      {
        nextEligibleDate: new Date(now.getFullYear() + 1, 0, 1),
        allowedVolumeML: null,
      },
    );
  }

  // Step 9 — Calculate allowed donation volume
  const allowedVolumeML = plasmaVolume(record.weight);

  // All checks passed ✓
  return pass({ allowedVolumeML, nextEligibleDate: null });
};

// ─────────────────────────────────────────────────────────────────────────────

/**
 * Run both blood and plasma checks together.
 * Returns a combined eligibility object.
 *
 * @param {Object} record  Full medical record
 * @returns {{
 *   blood:  { eligible: boolean, reason: string|null, nextEligibleDate: Date|null },
 *   plasma: { eligible: boolean, reason: string|null, allowedVolumeML: number|null, nextEligibleDate: Date|null }
 * }}
 */
const checkFullEligibility = (record) => ({
  blood: checkBloodEligibility(record),
  plasma: checkPlasmaEligibility(record),
});

module.exports = {
  checkBloodEligibility,
  checkPlasmaEligibility,
  checkFullEligibility,
  plasmaVolume,
  calcAge,
};
