const User = require('../models/user.model');

const cleanupUnverifiedUsers = async () => {
  console.log("🧹 Cleanup running...");
  try {
    const now = new Date();

    // Only delete users that:
    // 1. Are unverified
    // 2. Have an expired OTP (otpExpires exists and is in the past)
    // 3. Were created within the last 48 hours (safety window — don't delete old accounts)
    const cutoff = new Date(now.getTime() - 48 * 60 * 60 * 1000); // 48 hours ago

    const result = await User.deleteMany({
      isVerified: false,
      otpExpires: { $exists: true, $ne: null, $lt: now },
      createdAt: { $gte: cutoff }
    });

    console.log(`🗑️ Deleted ${result.deletedCount} unverified users with expired OTPs`);
  } catch (err) {
    console.error('Cleanup error:', err.message);
  }
};

module.exports = cleanupUnverifiedUsers;
