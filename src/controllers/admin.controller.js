const redis = require("../config/redis");
const User = require("../models/user.model");

// ─── Redis Helper ─────────────────────────────────────────────────────────────
// Safe alternative to redis.keys() — uses SCAN to avoid blocking the server
async function scanAndDelete(pattern) {
  let cursor = "0";
  do {
    const [newCursor, keys] = await redis.scan(cursor, "MATCH", pattern, "COUNT", 100);
    cursor = newCursor;
    if (keys.length > 0) await redis.del(keys);
  } while (cursor !== "0");
}
// ─────────────────────────────────────────────────────────────────────────────
const Hospital = require("../models/hospital.model");
const DonationRequest = require("../models/donation-request.model");
const ReceiveRequest = require("../models/receive-request.model");
const Appointment = require("../models/appointment.model");
const EmergencyAlert = require("../models/emergency-alert.model");
const { decryptPhone } = require("../utils/encryption");
// ─────────────────────────────────────────────────────────────────────────────
// USERS
// ─────────────────────────────────────────────────────────────────────────────

// @desc    Get all users
// @route   GET /api/admin/users
// admin.controller.js

exports.getAllUsers = async (req, res) => {
  try {
    const page = Math.max(1, parseInt(req.query.page) || 1);
    const limit = Math.min(100, Math.max(1, parseInt(req.query.limit) || 10));
    const cacheKey = `admin_users:page:${page}:limit:${limit}`;

    const cachedUsers = await redis.get(cacheKey);
    if (cachedUsers) {
      console.log("🚀 Admin Users from Cache");
      return res.json(JSON.parse(cachedUsers));
    }

    const skip = (page - 1) * limit;
    const [users, totalUsers] = await Promise.all([
      User.find().select("-password").sort({ createdAt: -1 }).skip(skip).limit(limit).lean(),
      User.countDocuments(),
    ]);

    const decryptedUsers = users.map((user) => {
      if (user.phone) {
        try { user.phone = decryptPhone(user.phone); } 
        catch (err) { user.phone = null; }
      }
      return user;
    });

    const response = {
      status: "success",
      results: decryptedUsers.length,
      pagination: {
        totalItems: totalUsers,
        totalPages: Math.ceil(totalUsers / limit),
        currentPage: page,
      },
      data: { users: decryptedUsers },
    };

    await redis.set(cacheKey, JSON.stringify(response), "EX", 300);

    res.json(response);
  } catch (error) {
    res.status(500).json({ status: "error", message: "Internal Server Error" });
  }
};
// @desc    Delete a user
// @route   DELETE /api/admin/users/:id
exports.deleteUser = async (req, res) => {
  try {
    const user = await User.findById(req.params.id);
    if (!user) return res.status(404).json({ message: "User not found" });

    // Cascade delete all related data for this user
    await Promise.all([
      DonationRequest.deleteMany({ userId: req.params.id }),
      ReceiveRequest.deleteMany({ userId: req.params.id }),
      Appointment.deleteMany({ userId: req.params.id }),
    ]);

    await User.findByIdAndDelete(req.params.id);

    await scanAndDelete("admin_users:*");
    console.log("🧹 Redis: Admin users cache cleared after deletion");

    res.json({ message: "User and all related data deleted successfully" });
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};
// @desc    Ban or Unban a user (soft delete / suspension)
// @route   PATCH /api/admin/users/:id/ban
exports.toggleUserBan = async (req, res) => {
  try {
    const user = await User.findById(req.params.id);
    if (!user) return res.status(404).json({ message: "User not found" });

    user.isBanned = req.body.isBanned; 
    await user.save();

    await scanAndDelete("admin_users:*");
    console.log("🧹 Redis: Admin users cache cleared after status update");

    res.json({
      message: `User ${user.isBanned ? "banned" : "unbanned"} successfully`,
      user,
    });
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};

// ─────────────────────────────────────────────────────────────────────────────
// HOSPITALS
// ─────────────────────────────────────────────────────────────────────────────

// @desc    Get all hospitals
// @route   GET /api/admin/hospitals
exports.getAllHospitals = async (req, res) => {
  try {
    const page = parseInt(req.query.page) || 1;
    const limit = parseInt(req.query.limit) || 10;
    const skip = (page - 1) * limit;
    
    const cacheKey = `admin_hospitals:page:${page}:limit:${limit}`;

  
    const cachedHospitals = await redis.get(cacheKey);
    if (cachedHospitals) {
      console.log("🚀 Redis: Returning hospitals list from cache");
      return res.json(JSON.parse(cachedHospitals));
    }

    
    const hospitals = await Hospital.find()
      .select("-password")
      .sort({ createdAt: -1 })
      .skip(skip)
      .limit(limit);

    const totalHospitals = await Hospital.countDocuments();

    const response = {
      status: 'success',
      results: hospitals.length,
      pagination: {
        totalItems: totalHospitals,
        totalPages: Math.ceil(totalHospitals / limit),
        currentPage: page
      },
      data: { hospitals }
    };

    await redis.set(cacheKey, JSON.stringify(response), "EX", 300);

    res.json(response);
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};

// @desc    Delete a hospital
// @route   DELETE /api/admin/hospitals/:id
exports.deleteHospital = async (req, res) => {
  try {
    const hospital = await Hospital.findByIdAndDelete(req.params.id);
    if (!hospital)
      return res.status(404).json({ message: "Hospital not found" });

    await scanAndDelete("admin_hospitals:*");
    console.log("🧹 Redis: Admin hospitals cache cleared after deletion");

    res.json({ message: "Hospital deleted successfully" });
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};
// @desc    Verify a hospital (allow them to operate)
// @route   PATCH /api/admin/hospitals/:id/verify
exports.verifyHospital = async (req, res) => {
  try {
    const hospital = await Hospital.findById(req.params.id);
    if (!hospital)
      return res.status(404).json({ message: "Hospital not found" });

    hospital.isVerified = true;
    await hospital.save();

    await scanAndDelete("admin_hospitals:*");
    console.log("🧹 Redis: Admin hospitals cache cleared after verification");

    res.json({ message: "Hospital verified successfully", hospital });
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};
// ─────────────────────────────────────────────────────────────────────────────
// REQUESTS
// ─────────────────────────────────────────────────────────────────────────────

// @desc    Get all donation requests
// @route   GET /api/admin/donation-requests
exports.getAllDonationRequests = async (req, res) => {
  try {
    const page = Math.max(1, parseInt(req.query.page) || 1);
    const limit = Math.min(100, Math.max(1, parseInt(req.query.limit) || 20));
    const skip = (page - 1) * limit;
    const cacheKey = `admin:donation_requests:page:${page}:limit:${limit}`;

    const cachedData = await redis.get(cacheKey);
    if (cachedData) {
      console.log("🚀 Redis: Returning Donation Requests from cache");
      return res.json(JSON.parse(cachedData));
    }

    const [requests, total] = await Promise.all([
      DonationRequest.find()
        .populate("userId", "firstName lastName email")
        .populate("reviewedBy", "name email")
        .sort({ createdAt: -1 })
        .skip(skip)
        .limit(limit),
      DonationRequest.countDocuments(),
    ]);

    const response = {
      status: "success",
      results: requests.length,
      pagination: {
        totalItems: total,
        totalPages: Math.ceil(total / limit),
        currentPage: page,
      },
      data: { requests },
    };

    await redis.set(cacheKey, JSON.stringify(response), "EX", 300);

    res.json(response);
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};


exports.getAllReceiveRequests = async (req, res) => {
  try {
    const page = Math.max(1, parseInt(req.query.page) || 1);
    const limit = Math.min(100, Math.max(1, parseInt(req.query.limit) || 20));
    const skip = (page - 1) * limit;
    const cacheKey = `admin:receive_requests:page:${page}:limit:${limit}`;

    const cachedData = await redis.get(cacheKey);
    if (cachedData) {
      console.log("🚀 Redis: Returning Receive Requests from cache");
      return res.json(JSON.parse(cachedData));
    }

    const [requests, total] = await Promise.all([
      ReceiveRequest.find()
        .populate("userId", "firstName lastName email")
        .populate("reviewedBy", "name email")
        .sort({ createdAt: -1 })
        .skip(skip)
        .limit(limit),
      ReceiveRequest.countDocuments(),
    ]);

    const response = {
      status: "success",
      results: requests.length,
      pagination: {
        totalItems: total,
        totalPages: Math.ceil(total / limit),
        currentPage: page,
      },
      data: { requests },
    };

    await redis.set(cacheKey, JSON.stringify(response), "EX", 300);

    res.json(response);
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};
// @desc    Update donation request status (admin override)
// @route   PATCH /api/admin/donation-requests/:id
exports.updateDonationRequest = async (req, res) => {
  try {
    const request = await DonationRequest.findByIdAndUpdate(
      req.params.id,
      { status: req.body.status },
      { new: true },
    );

    if (!request) return res.status(404).json({ message: "Request not found" });

    await scanAndDelete("admin:donation_requests:*");
    await scanAndDelete("admin:receive_requests:*");
    console.log("🧹 Redis: Requests cache cleared after status update");

    res.json(request);
  } catch (error) {
    res.status(400).json({ message: error.message });
  }
};
// ─────────────────────────────────────────────────────────────────────────────
// ALERTS
// ─────────────────────────────────────────────────────────────────────────────

// @desc    Get all emergency alerts
// @route   GET /api/admin/alerts
exports.getAllAlerts = async (req, res) => {
  try {
    const cacheKey = "admin:emergency_alerts:all";

    const cachedAlerts = await redis.get(cacheKey);
    if (cachedAlerts) {
      console.log("🚀 Redis: Returning Emergency Alerts from cache");
      return res.json(JSON.parse(cachedAlerts));
    }

    console.log("🐢 MongoDB: Fetching fresh alerts...");

    const alerts = await EmergencyAlert.find()
      .populate("hospitalId", "name email location")
      .sort({ createdAt: -1 });

    await redis.set(cacheKey, JSON.stringify(alerts), "EX", 300);

    res.json(alerts);
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};
// ─────────────────────────────────────────────────────────────────────────────
// APPOINTMENTS
// ─────────────────────────────────────────────────────────────────────────────

// @desc    Get all appointments
// @route   GET /api/admin/appointments
exports.getAllAppointments = async (req, res) => {
  try {
    const page = parseInt(req.query.page) || 1;
    const limit = parseInt(req.query.limit) || 10;
    const skip = (page - 1) * limit;
    const cacheKey = `admin:appointments:page:${page}:limit:${limit}`;

    const cachedData = await redis.get(cacheKey);
    if (cachedData) {
      console.log("🚀 Redis: Returning Appointments from cache");
      return res.json(JSON.parse(cachedData));
    }

    const [appointments, totalAppointments] = await Promise.all([
      Appointment.find()
        .populate("userId", "firstName lastName email")
        .populate("scheduledBy", "name email")
        .sort({ date: -1 })
        .skip(skip)
        .limit(limit),
      Appointment.countDocuments(),
    ]);

    const response = {
      status: 'success',
      pagination: {
        totalItems: totalAppointments,
        totalPages: Math.ceil(totalAppointments / limit),
        currentPage: page
      },
      data: { appointments }
    };

    await redis.set(cacheKey, JSON.stringify(response), "EX", 300);

    res.json(response);
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};
// ─────────────────────────────────────────────────────────────────────────────
// DASHBOARD STATS
// ─────────────────────────────────────────────────────────────────────────────

// @desc    Get admin dashboard statistics
// @route   GET /api/admin/stats
exports.getDashboardStats = async (req, res) => {
  try {
    const cacheKey = "admin:dashboard_stats";
    
   
    const cachedStats = await redis.get(cacheKey);
    if (cachedStats) return res.json(JSON.parse(cachedStats));

   
    const [
      totalUsers, bannedUsers, totalHospitals, verifiedHospitals,
      pendingHospitals, totalDonationReq, pendingDonationReq, 
      totalReceiveReq, urgentReceiveReq, activeAlerts
    ] = await Promise.all([
      User.countDocuments(), User.countDocuments({ isBanned: true }),
      Hospital.countDocuments(), Hospital.countDocuments({ isVerified: true }),
      Hospital.countDocuments({ isVerified: false }),
      DonationRequest.countDocuments(), DonationRequest.countDocuments({ status: "Pending" }),
      ReceiveRequest.countDocuments(), ReceiveRequest.countDocuments({ isUrgent: true, status: "Pending" }),
      EmergencyAlert.countDocuments({ status: "Active" })
    ]);

    const stats = {
      users: { total: totalUsers, banned: bannedUsers },
      hospitals: { total: totalHospitals, verified: verifiedHospitals, pendingVerification: pendingHospitals },
      requests: { 
        donation: { total: totalDonationReq, pending: pendingDonationReq },
        receive: { total: totalReceiveReq, urgentPending: urgentReceiveReq }
      },
      alerts: { active: activeAlerts }
    };

    
    await redis.set(cacheKey, JSON.stringify(stats), "EX", 120);
    res.json(stats);
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};


// @desc    Reject a hospital with a reason
// @route   PATCH /api/admin/hospitals/:id/reject
exports.rejectHospital = async (req, res) => {
  try {
    const { reason } = req.body;
    const hospital = await Hospital.findById(req.params.id);
    
    if (!hospital) return res.status(404).json({ message: 'Hospital not found' });
    if (hospital.isVerified) return res.status(400).json({ message: 'Hospital is already verified' });

    // 1. Send rejection email
    const sendEmail = require('../utils/email.js');
    try {
      await sendEmail({
        email: hospital.email,
        subject: 'MedBridge — Hospital Registration Update',
        template: 'otpEmail',
        data: { name: hospital.name, otp: '' },
        message: `Your hospital registration has been reviewed. Unfortunately, it was not approved at this time.\n\nReason: ${reason || 'No reason provided.'}\n\nIf you believe this is an error, please contact support.`,
      });
    } catch (emailErr) {
      console.error('Rejection email failed:', emailErr.message);
    }

    // 2. Delete from Database
    await Hospital.findByIdAndDelete(req.params.id);

    await scanAndDelete("admin_hospitals:*");
    await redis.del("admin:dashboard_stats");
    
    console.log("🧹 Redis: Hospital rejected. Lists and Stats cache cleared.");

    res.json({ message: 'Hospital rejected and notified by email' });
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};