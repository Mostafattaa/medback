const User = require('../models/user.model');

const cleanupUnverifiedUsers = async () => {
  console.log("🧹 Cleanup running...");
  try {
    // debug
    const users = await User.find({ isVerified: false });
    console.log("Users:", users.map(u => ({ 
      email: u.email, 
      otpExpires: u.otpExpires,
      now: new Date(),
      isExpired: u.otpExpires < new Date()
    })));

    const result = await User.deleteMany({
      isVerified: false,
      $or: [
        { otpExpires: { $lt: new Date() } },
        { otpExpires: { $exists: false } },
        { otpExpires: null }
      ]
    });
    console.log(`Deleted ${result.deletedCount} unverified users`);
  } catch (err) {
    console.error('Cleanup error:', err.message);
  }
};

module.exports = cleanupUnverifiedUsers;