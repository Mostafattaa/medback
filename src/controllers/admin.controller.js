const User = require("../models/user.model");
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
    const skip = (page - 1) * limit;

    const [users, totalUsers] = await Promise.all([
      User.find()
        .select("-password")
        .sort({ createdAt: -1 })
        .skip(skip)
        .limit(limit)
        .lean(),
      User.countDocuments(),
    ]);

    const decryptedUsers = users.map((user) => {
      if (user.phone) {
        try {
          user.phone = decryptPhone(user.phone);
        } catch (err) {
          console.error(`Failed to decrypt phone for user ${user._id}:`, err.message);
          user.phone = null;
        }
      }
      return user;
    });

    res.json({
      status: "success",
      results: decryptedUsers.length,
      pagination: {
        totalItems: totalUsers,
        totalPages: Math.ceil(totalUsers / limit),
        currentPage: page,
      },
      data: { users: decryptedUsers },
    });
  } catch (error) {
    res.status(500).json({
      status: "error",
      message: "Internal Server Error",
      ...(process.env.NODE_ENV === "development" && { details: error.message }),
    });
  }
};
// @desc    Delete a user
// @route   DELETE /api/admin/users/:id
exports.deleteUser = async (req, res) => {
  try {
    const user = await User.findByIdAndDelete(req.params.id);
    if (!user) return res.status(404).json({ message: "User not found" });
    res.json({ message: "User deleted successfully" });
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

    user.isBanned = req.body.isBanned; // true to ban, false to unban
    await user.save();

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

    const hospitals = await Hospital.find()
      .select("-password")
      .sort({ createdAt: -1 })
      .skip(skip)
      .limit(limit);

    const totalHospitals = await Hospital.countDocuments();

    res.json({
      status: 'success',
      results: hospitals.length,
      pagination: {
        totalItems: totalHospitals,
        totalPages: Math.ceil(totalHospitals / limit),
        currentPage: page
      },
      data: { hospitals }
    });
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
    const requests = await DonationRequest.find()
      .populate("userId", "firstName lastName email")
      .populate("reviewedBy", "name email")
      .sort({ createdAt: -1 });
    res.json(requests);
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};

// @desc    Get all receive requests
// @route   GET /api/admin/receive-requests
exports.getAllReceiveRequests = async (req, res) => {
  try {
    const requests = await ReceiveRequest.find()
      .populate("userId", "firstName lastName email")
      .populate("reviewedBy", "name email")
      .sort({ createdAt: -1 });
    res.json(requests);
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
    const alerts = await EmergencyAlert.find()
      .populate("hospitalId", "name email location")
      .sort({ createdAt: -1 });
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

    const appointments = await Appointment.find()
      .populate("userId", "firstName lastName email")
      .populate("scheduledBy", "name email")
      .sort({ date: -1 })
      .skip(skip)
      .limit(limit);

    const totalAppointments = await Appointment.countDocuments();

    res.json({
      status: 'success',
      pagination: {
        totalItems: totalAppointments,
        totalPages: Math.ceil(totalAppointments / limit),
        currentPage: page
      },
      data: { appointments }
    });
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
    const totalUsers = await User.countDocuments();
    const bannedUsers = await User.countDocuments({ isBanned: true });

    const totalHospitals = await Hospital.countDocuments();
    const verifiedHospitals = await Hospital.countDocuments({
      isVerified: true,
    });
    const pendingHospitals = await Hospital.countDocuments({
      isVerified: false,
    });

    const totalDonationRequests = await DonationRequest.countDocuments();
    const pendingDonationRequests = await DonationRequest.countDocuments({
      status: "Pending",
    });

    const totalReceiveRequests = await ReceiveRequest.countDocuments();
    const urgentReceiveRequests = await ReceiveRequest.countDocuments({
      isUrgent: true,
      status: "Pending",
    });

    const activeAlerts = await EmergencyAlert.countDocuments({
      status: "Active",
    });

    res.json({
      users: {
        total: totalUsers,
        banned: bannedUsers,
      },
      hospitals: {
        total: totalHospitals,
        verified: verifiedHospitals,
        pendingVerification: pendingHospitals,
      },
      requests: {
        donation: {
          total: totalDonationRequests,
          pending: pendingDonationRequests,
        },
        receive: {
          total: totalReceiveRequests,
          urgentPending: urgentReceiveRequests,
        },
      },
      alerts: {
        active: activeAlerts,
      },
    });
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

    // Send rejection email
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

    await Hospital.findByIdAndDelete(req.params.id);

    res.json({ message: 'Hospital rejected and notified by email' });
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};
