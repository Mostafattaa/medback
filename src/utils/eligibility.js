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
 * @param {number} record.hemoglobin              g/dL  (optional)
 * @param {number} record.bloodPressureSystolic   mmHg  (optional)
 * @param {number} record.bloodPressureDiastolic  mmHg  (optional)
 * @param {number} record.pulse                   bpm   (optional)
 * @param {number} record.temperature             °C    (optional)
 * @param {Date}   record.lastBloodDonationDate
 * @param {boolean} record.permanentlyDeferred
 * @param {string}  record.permanentDeferralReason
 *
 * @returns {{ eligible: boolean, reason: string|null, incomplete: boolean|null, nextEligibleDate: Date|null }}
 */
const checkBloodEligibility = (record) => {
  const now = new Date();

  // 1. Permanent deferrals (Mandatory)
  if (record.permanentlyDeferred) {
    return fail(`Permanently deferred: ${record.permanentDeferralReason || "see medical record"}`);
  }

  // 2. Age (Mandatory)
  const age = calcAge(record.dateOfBirth);
  if (age < 18) return fail(`Minimum age is 18 years (current: ${age})`);
  if (age > 65) return fail(`Maximum age is 65 years (current: ${age})`);

  // 3. Weight (Mandatory)
  if (record.weight < 50) {
    return fail(`Minimum weight is 50 kg (current: ${record.weight} kg)`);
  }

  // 4. Donation interval (Mandatory)
  if (record.lastBloodDonationDate) {
    const daysSince = daysBetween(new Date(record.lastBloodDonationDate), now);
    if (daysSince < BLOOD_DONATION_INTERVAL_DAYS) {
      const daysLeft = BLOOD_DONATION_INTERVAL_DAYS - daysSince;
      const nextDate = new Date(record.lastBloodDonationDate);
      nextDate.setDate(nextDate.getDate() + BLOOD_DONATION_INTERVAL_DAYS);
      return fail(`Must wait ${daysLeft} more day(s) before donating again`, { nextEligibleDate: nextDate });
    }
  }

  // --- OPTIONAL CLINICAL CHECKS (Only checked if provided) ---

  // 5. Hemoglobin
  if (record.hemoglobin != null) {
    const hgbMin = record.gender === "Female" ? 12.5 : 13.0;
    if (record.hemoglobin < hgbMin) {
      return fail(`Hemoglobin too low: need ≥ ${hgbMin} g/dL, current: ${record.hemoglobin}`);
    }
  }

  // 6. Blood Pressure
  if (record.bloodPressureSystolic != null) {
    if (record.bloodPressureSystolic < 90 || record.bloodPressureSystolic > 180) {
      return fail(`Systolic BP must be 90–180 mmHg (current: ${record.bloodPressureSystolic})`);
    }
  }
  if (record.bloodPressureDiastolic != null) {
    if (record.bloodPressureDiastolic < 50 || record.bloodPressureDiastolic > 100) {
      return fail(`Diastolic BP must be 50–100 mmHg (current: ${record.bloodPressureDiastolic})`);
    }
  }

  // 7. Pulse
  if (record.pulse != null) {
    if (record.pulse < 50 || record.pulse > 100) {
      return fail(`Pulse must be 50–100 bpm (current: ${record.pulse})`);
    }
  }

  // 8. Temperature
  if (record.temperature != null) {
    if (record.temperature > 37.5) {
      return fail(`Temperature must be ≤ 37.5 °C (current: ${record.temperature})`);
    }
  }

  return pass({ nextEligibleDate: null });
};

// ─────────────────────────────────────────────────────────────────────────────

/**
 * Check plasma donation eligibility.
 *
 * @param {Object} record
 * @param {Date}   record.dateOfBirth
 * @param {number} record.weight                   kg
 * @param {number} record.proteinLevel             g/dL  (optional)
 * @param {Date}   record.lastPlasmaDonationDate
 * @param {number} record.plasmaDonationsThisYear  count in the current calendar year
 * @param {boolean} record.permanentlyDeferred
 * @param {string}  record.permanentDeferralReason
 *
 * @returns {{ eligible: boolean, reason: string|null, incomplete: boolean|null, allowedVolumeML: number|null, nextEligibleDate: Date|null }}
 */
const checkPlasmaEligibility = (record) => {
  const now = new Date();

  // Step 1 — Permanent deferrals
  if (record.permanentlyDeferred) {
    return fail(`Permanently deferred: ${record.permanentDeferralReason || "see medical record"}`);
  }

  // Step 2 — Age (≥ 18)
  const age = calcAge(record.dateOfBirth);
  if (age < 18) return fail(`Minimum age is 18 years (current: ${age})`);

  // Step 3 — Weight (≥ 50 kg)
  if (record.weight < 50) {
    return fail(`Minimum weight is 50 kg (current: ${record.weight} kg)`);
  }

  // Step 4 — Protein level (Modified: Skip if null)
  if (record.proteinLevel != null) {
    if (record.proteinLevel < 6.0) {
      return fail(`Protein level must be ≥ 6.0 g/dL (current: ${record.proteinLevel} g/dL)`);
    }
  }

  // Step 5 — Plasma donation interval (≥ 7 days)
  if (record.lastPlasmaDonationDate) {
    const daysSince = daysBetween(new Date(record.lastPlasmaDonationDate), now);
    if (daysSince < PLASMA_DONATION_MIN_DAYS) {
      const daysLeft = PLASMA_DONATION_MIN_DAYS - daysSince;
      const nextDate = new Date(record.lastPlasmaDonationDate);
      nextDate.setDate(nextDate.getDate() + PLASMA_DONATION_MIN_DAYS);
      return fail(`Must wait ${daysLeft} more day(s) before donating plasma again (minimum: 7 days)`, { nextEligibleDate: nextDate, allowedVolumeML: null });
    }
  }

  // Annual limit
  const donationsThisYear = record.plasmaDonationsThisYear || 0;
  if (donationsThisYear >= PLASMA_DONATIONS_PER_YEAR) {
    return fail(`Annual plasma donation limit reached (${PLASMA_DONATIONS_PER_YEAR}/year). Resets on January 1.`, {
      nextEligibleDate: new Date(now.getFullYear() + 1, 0, 1),
      allowedVolumeML: null,
    });
  }

  // Step 6 — Calculate allowed donation volume
  const allowedVolumeML = plasmaVolume(record.weight);

  return pass({ allowedVolumeML, nextEligibleDate: null });
};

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