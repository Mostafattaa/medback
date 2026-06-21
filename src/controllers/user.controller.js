const User = require("../models/user.model");
const rabbitMQ = require('../utils/rabbitMQ');
const redis = require('../config/redis');
const logger = require("../utils/logger");
const crypto = require("crypto");
const jwt = require("jsonwebtoken");
const DonationRequest = require("../models/donation-request.model");
const ReceiveRequest = require("../models/receive-request.model");
const Appointment = require("../models/appointment.model");
const MedicalRecord = require("../models/medical-record.model");
const { encryptPhone, decryptPhone } = require("../utils/encryption");
const Notification = require("../models/notification.model");
const MedicalReport = require("../models/medical-report.model");
const blockchainService = require("../blockchain/blockchainService");
const NotificationService = require("../services/notification.service");

// Helper: send FCM push to a user by userId
async function pushToUser(userId, title, body, data = {}) {
  try {
    const u = await User.findById(userId).select("fcmToken").lean();
    if (u?.fcmToken) {
      await NotificationService.sendPushNotification(u.fcmToken, title, body, data);
    }
  } catch (err) {
    console.error("[FCM] pushToUser failed:", err.message);
  }
}

const {
  getBloodDonateTo,
  getBloodReceiveFrom,
  getPlasmaDonateTo,
  isBloodCompatible,
} = require("../utils/compatibility");
const { cloudinary } = require("../middleware/upload.middleware");
//const NotificationService = require("../services/notification.service");
const TokenBlocklist = require("../models/token-blocklist.model");

// ─────────────────────────────────────────────────────────────────────────────
// AUTH
// ─────────────────────────────────────────────────────────────────────────────

// @desc    Register a new user
// @route   POST /api/user/register

exports.registerUser = async (req, res) => {
    const { firstName, lastName, email, password, role, phone, location } = req.body;
    
    try {
        const userExists = await User.findOne({ email });

        if (userExists) {
            if (userExists.isVerified) {
                return res.status(400).json({ message: "User already exists and is verified." });
            }

            const otpCode = Math.floor(100000 + Math.random() * 900000).toString();
            await redis.set(`otp:${email}`, otpCode, "EX", 600);

            // تعديل الإرسال هنا
            // Direct email sending instead of RabbitMQ
            await NotificationService.sendEmail(
                userExists.email,
                "Welcome to MedBridge - Verify Your Account 🩺",
                "otpEmail",
                { name: userExists.firstName, otp: otpCode }
            );

            return res.status(200).json({
                status: "success",
                message: "Account not verified yet. A new OTP has been sent via Worker.",
                email: userExists.email,
            });
        }

        const encryptedPhone = encryptPhone(phone);
        const otpCode = Math.floor(100000 + Math.random() * 900000).toString();

        const user = await User.create({
            firstName,
            lastName,
            email,
            password,
            phone: encryptedPhone,
            role,
            location,
            isVerified: false,
        });

        if (user) {
            await redis.set(`otp:${email}`, otpCode, "EX", 600);

            // تعديل الإرسال هنا للمستخدم الجديد
            // Direct email sending
            await NotificationService.sendEmail(
                user.email,
                "Welcome to MedBridge - Verify Your Account 🩺",
                "otpEmail",
                { name: user.firstName, otp: otpCode }
            );

            return res.status(201).json({
                status: "success",
                message: "Registration successful! Please check your email for the code.",
                email: user.email,
            });
        }
    } catch (error) {
        console.error("Registration Error:", error);
        res.status(500).json({ message: error.message });
    }
};

exports.verifyEmail = async (req, res) => {
    try {
        const { email, otp } = req.body;

        const savedOtp = await redis.get(`otp:${email}`);

        if (!savedOtp || savedOtp !== otp) {
            return res.status(400).json({ message: "Invalid or expired OTP code" });
        }

        const user = await User.findOne({ email });
        if (!user) {
            return res.status(404).json({ message: "User not found" });
        }

        user.isVerified = true;
        await user.save({ validateBeforeSave: false });

        
        await redis.del(`otp:${email}`);

        res.status(200).json({
            status: "success",
            message: "Email Verified Successfully! You can now login.",
        });
    } catch (error) {
        res.status(500).json({ message: error.message });
    }
};
// @desc    Resend OTP
// @route   POST /api/user/resend-otp
exports.resendOtp = async (req, res) => {
  const { email } = req.body;
  try {
    const user = await User.findOne({ email });
    if (!user) return res.status(404).json({ message: "User not found" });
    if (user.isVerified) return res.status(400).json({ message: "Email already verified" });

    const otpCode = Math.floor(100000 + Math.random() * 900000).toString();
    await redis.set(`otp:${email}`, otpCode, "EX", 600);

    await NotificationService.sendEmail(
      user.email,
      "MedBridge - Your New Verification Code 🩺",
      "otpEmail",
      { name: user.firstName, otp: otpCode }
    );

    res.json({ message: "A new verification code has been sent to your email." });
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};
// @desc    User Login
// @route   POST /api/user/login
exports.login = async (req, res, next) => { 
  const { email, password } = req.body;
  
  try {
    
    const user = await User.findOne({ email }).select("+password"); 

    if (!user) {
      return res.status(401).json({ message: "No account found with this email address." });
    }
    
    
    if (!(await user.matchPassword(password))) {
      return res.status(401).json({ message: "The password you entered is incorrect." });
    }

    if (!user.isVerified) {
      return res.status(403).json({ message: "Please verify your email before logging in." });
    }

    if (user.isBanned) {
      return res.status(403).json({ message: "Your account has been suspended. Contact support." });
    }

    const accessToken = user.generateToken();
    const refreshToken = user.generateRefreshToken();

    user.refreshToken = refreshToken;
    await user.save({ validateBeforeSave: false });

    const hasMedicalRecord = await MedicalRecord.exists({ userId: user._id });

    logger.info(`User logged in successfully: ${user.email}`);

    res.cookie('refreshToken', refreshToken, {
        httpOnly: true,
        secure: process.env.NODE_ENV === 'production',
        sameSite: 'Strict',
        maxAge: 7 * 24 * 60 * 60 * 1000 
    });

    res.json({
      status: "success",
      data: {
        _id: user._id,
        firstName: user.firstName,
        lastName: user.lastName,
        email: user.email,
        role: user.role,
        hasMedicalRecord: !!hasMedicalRecord,
        location: user.location,
        accessToken,
        refreshToken,
      }
    });

  } catch (error) {
    next(error); 
  }
};
// @desc    User Logout
// @route   POST /api/user/logout
// @access  Protected
exports.logout = async (req, res) => {
  try {
    const token = req.headers.authorization.split(" ")[1];
    await TokenBlocklist.create({ token });

    // Clear refresh token from database
    await User.findByIdAndUpdate(req.user._id, { refreshToken: null });

    res.json({ message: "Logged out successfully" });
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};

// @desc    Refresh Access Token
// @route   POST /api/user/refresh-token
// @access  Public (requires valid refresh token in body)

exports.refreshToken = async (req, res) => {
  try {
    const { refreshToken } = req.body;

    if (!refreshToken) {
      return res.status(400).json({ message: "Refresh token is required" });
    }

    // Verify refresh token
    let decoded;
    try {
      decoded = jwt.verify(refreshToken, process.env.JWT_SECRET);
    } catch (err) {
      return res
        .status(401)
        .json({ message: "Invalid or expired refresh token" });
    }

    // Check if token type is refresh
    if (decoded.type !== "refresh") {
      return res.status(401).json({ message: "Invalid token type" });
    }

    // Find user and verify refresh token matches
    const user = await User.findById(decoded.id);
    if (!user || user.refreshToken !== refreshToken) {
      return res.status(401).json({ message: "Invalid refresh token" });
    }

    // Check if user is still verified and not banned
    if (!user.isVerified) {
      return res.status(403).json({ message: "Account not verified" });
    }
    if (user.isBanned) {
      return res.status(403).json({ message: "Account has been suspended" });
    }

    // Generate new access token
    const newAccessToken = user.generateToken();

    res.json({
      accessToken: newAccessToken,
    });
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};

// ─────────────────────────────────────────────────────────────────────────────
// PROFILE
// ─────────────────────────────────────────────────────────────────────────────

// @desc    Change own password (User & Admin)
// @route   PATCH /api/user/change-password
// @access  Protected
exports.changePassword = async (req, res) => {
  try {
    const { currentPassword, newPassword } = req.body;

    if (!currentPassword || !newPassword) {
      return res.status(400).json({ message: "Current password and new password are required." });
    }
    if (newPassword.length < 8) {
      return res.status(400).json({ message: "New password must be at least 8 characters." });
    }

    // Fetch user WITH password field for comparison
    const user = await User.findById(req.user._id).select("+password");
    if (!user) return res.status(404).json({ message: "User not found." });

    const isMatch = await user.matchPassword(currentPassword);
    if (!isMatch) {
      return res.status(401).json({ message: "Current password is incorrect." });
    }

    if (currentPassword === newPassword) {
      return res.status(400).json({ message: "New password must be different from the current password." });
    }

    user.password = newPassword; // pre-save hook will hash it
    await user.save();

    res.json({ message: "Password changed successfully." });
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};

// @desc    Get own profile
// @route   GET /api/user/me
exports.getProfile = async (req, res) => {
  try {
    const user = await User.findById(req.user._id).select("-password");
    if (!user) return res.status(404).json({ message: "User not found" });

    const medicalRecord = await MedicalRecord.findOne({ userId: user._id });

    const userData = user.toObject();
    if (userData.phone) {
      try {
        userData.phone = decryptPhone(userData.phone);
      } catch (err) {
        console.error("Phone decryption failed:", err.message);
      }
    }

    res.json({
      ...userData,
      hasMedicalRecord: !!medicalRecord,
      ...(medicalRecord && {
        bloodType: medicalRecord.bloodType,
        bloodEligible: medicalRecord.bloodEligible,
        bloodEligibilityReason: medicalRecord.bloodEligibilityReason,
        nextBloodEligibleDate: medicalRecord.nextBloodEligibleDate,
      }),
    });
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};

// @desc    Update own profile
// @route   PUT /api/user/profile
exports.updateProfile = async (req, res) => {
  try {
    const allowedFields = [
      "firstName",
      "lastName",
      "phone",
      "age",
      "gender",
      "location", // GeoJSON { type:"Point", coordinates:[lng,lat], address:"..." }
      "isAvailable", // donor availability self-toggle
      "profilePicture", // URL string (set by upload endpoint)
      "notificationPreferences", // controlled by user settings
    ];

    const updates = {};

    for (const field of allowedFields) {
      if (req.body[field] !== undefined) {
        if (field === "phone") {
          updates[field] = encryptPhone(req.body[field]);
        } else if (field === "isAvailable" && req.body[field] === true) {
          // Safety Check: Don't allow turning on availability if ineligible
          const record = await MedicalRecord.findOne({ userId: req.user._id });
          if (record && !record.bloodEligible) {
            updates[field] = false; // Force stay false
          } else {
            updates[field] = true;
          }
        } else {
          updates[field] = req.body[field];
        }
      }
    }

    // Ensure location is valid GeoJSON if provided
    if (updates.location) {
      updates.location.type = "Point";
    }

    const user = await User.findByIdAndUpdate(req.user._id, updates, {
      new: true,
      runValidators: true,
    }).select("-password");

    if (!user) return res.status(404).json({ message: "User not found" });

    const userObj = user.toObject();

    if (userObj.phone) {
      try {
        userObj.phone = decryptPhone(userObj.phone);
      } catch (err) {
        console.error("Phone decryption failed:", err.message);
      }
    }

    res.json(userObj);
  } catch (error) {
    res.status(400).json({ message: error.message });
  }
};

//forget password otp

exports.forgotPassword = async (req, res) => {
  try {
    const { email } = req.body;
    const user = await User.findOne({ email });

    if (!user) {
      return res.status(404).json({ status: "fail", message: "User not found" });
    }

    const otpCode = Math.floor(100000 + Math.random() * 900000).toString();
    const hashedOtp = crypto.createHash("sha256").update(otpCode).digest("hex");

    await redis.set(`resetOtp:${email}`, hashedOtp, "EX", 600);

    // Send directly instead of queuing
    await NotificationService.sendEmail(
      user.email,
      "Your Password Reset Code",
      "otpEmail",
      { name: user.firstName, otp: otpCode }
    );

    res.status(200).json({ 
      status: "success", 
      message: "OTP sent to your email!" 
    });

  } catch (error) {
    res.status(500).json({
      status: "error",
      message: error.message
    });
  }
};

exports.resetPassword = async (req, res) => {
  try {
    const { email, otp, newPassword } = req.body;
    
    const hashedOtp = crypto.createHash("sha256").update(otp).digest("hex");

    const savedHashedOtp = await redis.get(`resetOtp:${email}`);

    if (!savedHashedOtp || savedHashedOtp !== hashedOtp) {
      return res.status(400).json({ message: "Invalid OTP or it has expired!" });
    }

    const user = await User.findOne({ email });
    if (!user) {
      return res.status(404).json({ message: "User not found" });
    }
   user.password = newPassword;
   user.markModified("password");
   await user.save();

    await redis.del(`resetOtp:${email}`);

    res.status(200).json({ message: "Password updated successfully!" });
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};
// @desc    Update FCM Token for Push Notifications
// @route   PATCH /api/user/update-fcm-token
// @access  Protected
exports.updateFcmToken = async (req, res) => {
  try {
    const { fcmToken } = req.body;
    if (!fcmToken)
      return res.status(400).json({ message: "fcmToken is required" });

    const user = await User.findByIdAndUpdate(
      req.user._id,
      { fcmToken },
      { new: true },
    ).select("-password");

    res.json({ message: "FCM token updated successfully", user });
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};

// ─────────────────────────────────────────────────────────────────────────────
// DASHBOARD STATS
// ─────────────────────────────────────────────────────────────────────────────

// @desc    Get user dashboard summary
// @route   GET /api/user/dashboard
exports.getDashboardStats = async (req, res) => {
  try {
    const userId = req.user._id;

    const [
      completedDonations,
      pendingDonations,
      totalReceive,
      pendingReceive,
      upcomingAppointments,
      unreadNotifications,
      boardMatches,
    ] = await Promise.all([
      Appointment.countDocuments({ userId, status: "Completed" }),
      DonationRequest.countDocuments({ userId, status: "Pending" }),
      ReceiveRequest.countDocuments({ userId }),
      ReceiveRequest.countDocuments({ userId, status: "Pending" }),
      Appointment.countDocuments({ userId, status: "Scheduled" }),
      Notification.countDocuments({ userId, isRead: false }),
      ReceiveRequest.countDocuments({ donorId: userId, status: { $in: ["Matched", "Approved", "Completed"] } }),
    ]);

    // Eligibility snapshot
    const record = await MedicalRecord.findOne({ userId });

    res.json({
      donations: { 
        total: completedDonations + (await ReceiveRequest.countDocuments({ donorId: userId, status: "Completed" })), 
        pending: pendingDonations + (await ReceiveRequest.countDocuments({ donorId: userId, status: "Matched" })) 
      },
      receiveRequests: { total: totalReceive, pending: pendingReceive },
      upcomingAppointments,
      unreadNotifications,
      eligibility: record
        ? {
            blood: {
              eligible: record.bloodEligible,
              reason: record.bloodEligibilityReason,
              nextEligibleDate: record.nextBloodEligibleDate,
            },
            plasma: {
              eligible: record.plasmaEligible,
              reason: record.plasmaEligibilityReason,
              allowedVolumeML: record.plasmaAllowedVolumeML,
              nextEligibleDate: record.nextPlasmaEligibleDate,
            },
          }
        : null,
    });
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};

// ─────────────────────────────────────────────────────────────────────────────
// DONATION REQUEST
// ─────────────────────────────────────────────────────────────────────────────

// @desc    Make Donation Request
// @route   POST /api/user/make-request
exports.makeRequest = async (req, res) => {
  try {
    // 1. Check Eligibility before allowing a request
    const record = await MedicalRecord.findOne({ userId: req.user._id });
    if (!record) {
      return res.status(400).json({ message: "Please complete your medical record first." });
    }

    if (!record.bloodEligible) {
      return res.status(400).json({ 
        message: `You are currently ineligible to donate: ${record.bloodEligibilityReason}` 
      });
    }

    const newRequest = await DonationRequest.create({
      ...req.body,
      userId: req.user._id,
    });
     //nearest hospital 
     if (!newRequest.hospitalId && newRequest.location?.coordinates?.length === 2) {
      try {
        const BroadcastService = require("../services/broadcast.service");
        const nearby = await BroadcastService.findNearbyHospitals(newRequest.location, 20);
        if (nearby.length > 0) newRequest.hospitalId = nearby[0]._id;
      } catch (geoError) {
        console.error("[makeRequest] Nearest hospital assignment failed:", geoError.message);
      }
    }

    // Record on blockchain
    const { txHash, blockIndex } =
      await blockchainService.recordDonationRequest(newRequest);
    newRequest.blockchainTxHash = txHash;
    newRequest.blockIndex = blockIndex;
    await newRequest.save();

    res.status(201).json(newRequest);
  } catch (error) {
    res.status(400).json({ message: error.message });
  }
};
// @desc    Update own donation request (only if still Pending)
// @route   PUT /api/user/donation-request/:id
exports.updateDonationRequest = async (req, res) => {
  try {
    const { id } = req.params;
    const request = await DonationRequest.findOne({ _id: id, userId: req.user._id });

    if (!request) {
      return res.status(404).json({ message: "Request not found or does not belong to you" });
    }

    if (request.status !== "Pending") {
      return res.status(400).json({
        message: `Cannot edit a request with status '${request.status}'`,
      });
    }

    const allowedUpdates = ["bloodType", "location", "notes", "donationType"]; 
    allowedUpdates.forEach((field) => {
      if (req.body[field] !== undefined) request[field] = req.body[field];
    });
    await request.save();

    res.json(request);
  } catch (error) {
    res.status(400).json({ message: error.message });
  }
};

// @desc    Respond to a matched donation request (accept or reject)
// @route   PATCH /api/user/requests/donation/:id/respond
exports.respondToDonationRequest = async (req, res) => {
  try {
    const { response } = req.body; // "accepted" | "rejected"
    if (!["accepted", "rejected"].includes(response)) {
      return res
        .status(400)
        .json({ message: "response must be 'accepted' or 'rejected'" });
    }

    const request = await DonationRequest.findOne({
      _id: req.params.id,
      donorId: req.user._id, // only the assigned donor can respond
    });

    if (!request) {
      return res
        .status(404)
        .json({ message: "Request not found or not assigned to you" });
    }

    if (request.status !== "Matched") {
      return res
        .status(400)
        .json({ message: "You can only respond to Matched requests" });
    }

    if (response === "accepted") {
      request.status = "Approved";
    } else {
      // Donor rejected — revert to Pending so hospital can re-match
      request.status = "Pending";
      request.donorId = undefined;
    }
    await request.save();

    // Notify the hospital that reviewed this request
    if (request.reviewedBy) {
      await Notification.create({
        hospitalId: request.reviewedBy,
        objective:
          response === "accepted"
            ? `Donor accepted donation request #${request.requestId}. Appointment can be scheduled.`
            : `Donor rejected donation request #${request.requestId}. Please re-match.`,
        requestId: request._id,
      });
    }

    res.json(request);
  } catch (error) {
    res.status(400).json({ message: error.message });
  }
};

// ─────────────────────────────────────────────────────────────────────────────
// RECEIVE REQUEST
// ─────────────────────────────────────────────────────────────────────────────

// @desc    Submit a Receive Request (need blood)
// @route   POST /api/user/receive-request
exports.makeReceiveRequest = async (req, res) => {
  try {
    // --- Deduplication Check (prevent triple requests) ---
    const sixtySecondsAgo = new Date(Date.now() - 60 * 1000);
    const existingRequest = await ReceiveRequest.findOne({
      userId: req.user._id,
      bloodType: req.body.bloodType,
      createdAt: { $gte: sixtySecondsAgo }
    });

    if (existingRequest) {
      console.log(`[Deduplication] Prevented duplicate user request for blood type: ${req.body.bloodType}`);
      return res.status(200).json(existingRequest);
    }

    const newRequest = await ReceiveRequest.create({
      ...req.body,
      isUrgent: req.body.isUrgent === true || req.body.isUrgent === "true",
      userId: req.user._id,
      status: 'Pending',
    });

    // Record on blockchain
    const { txHash, blockIndex } = await blockchainService.recordReceiveRequest(newRequest);
    newRequest.blockchainTxHash = txHash;
    newRequest.blockIndex = blockIndex;
    await newRequest.save();

    // ── Broadcast notifications based on urgency ──────────────────────────────
    if (newRequest.location?.coordinates?.length === 2) {
      try {
        const BroadcastService = require("../services/broadcast.service");
        if (newRequest.isUrgent) {
          // Urgent: notify compatible donors + nearby hospitals within 30km
          await BroadcastService.broadcastUrgentRequest(newRequest);
        } else {
          // Normal: notify compatible donors within 20km only
          await BroadcastService.broadcastNormalRequest(newRequest);
        }
      } catch (broadcastError) {
        console.error("[makeReceiveRequest] Broadcast failed:", broadcastError.message);
        // Don't fail the request creation if broadcast fails
      }
    }

    res.status(201).json(newRequest);
  } catch (error) {
    res.status(400).json({ message: error.message });
  }
};

// ─────────────────────────────────────────────────────────────────────────────
// MY REQUESTS (track own requests)
// ─────────────────────────────────────────────────────────────────────────────

// @desc    Get own donation + receive requests
// @route   GET /api/user/my-requests
// @query   type=donation|receive  (optional, defaults to both)
exports.getMyRequests = async (req, res) => {
  try {
    const userId = req.user._id;
    const { type } = req.query; // "donation" | "receive" | undefined

    let donationRequests = [];
    let receiveRequests = [];

    if (!type || type === "donation") {
      donationRequests = await DonationRequest.find({ userId })
        .populate("reviewedBy", "name email")
        .populate("donorId", "firstName lastName email")
        .sort({ createdAt: -1 });
    }

    if (!type || type === "receive") {
      receiveRequests = await ReceiveRequest.find({ userId })
        .populate("reviewedBy", "name email")
        .sort({ createdAt: -1 });
    }

    if (type === "donation") return res.json(donationRequests);
    if (type === "receive") return res.json(receiveRequests);

    res.json({ donationRequests, receiveRequests });
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};

// @desc    Cancel own donation or receive request
// @route   PATCH /api/user/requests/:type/:id/cancel
//          :type = "donation" | "receive"
exports.cancelRequest = async (req, res) => {
  try {
    const { type, id } = req.params;
    if (!["donation", "receive"].includes(type)) {
      return res
        .status(400)
        .json({ message: "type must be 'donation' or 'receive'" });
    }

    const Model = type === "donation" ? DonationRequest : ReceiveRequest;
    const request = await Model.findOne({ _id: id, userId: req.user._id });

    if (!request) {
      return res
        .status(404)
        .json({ message: "Request not found or does not belong to you" });
    }

    const cancelableStatuses = ["Pending", "Matched"];
    if (!cancelableStatuses.includes(request.status)) {
      return res.status(400).json({
        message: `Cannot cancel a request with status '${request.status}'`,
      });
    }

    await request.cancel();
    res.json(request);
  } catch (error) {
    res.status(400).json({ message: error.message });
  }
};

// @desc    Get a single request by ID
// @route   GET /api/user/requests/:type/:id
exports.getRequestById = async (req, res) => {
  try {
    const { type, id } = req.params;
    const Model = type === "donation" ? DonationRequest : ReceiveRequest;
    const request = await Model.findOne({ _id: id, userId: req.user._id })
      .populate("reviewedBy", "name email");

    if (!request) return res.status(404).json({ message: "Request not found" });
    res.json(request);
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};

// @desc    Update receive request (triggers broadcast if isUrgent changes to true)
// @route   PUT /api/user/receive-request/:id
exports.updateReceiveRequest = async (req, res) => {
  try {
    const { id } = req.params;
    const request = await ReceiveRequest.findOne({ _id: id, userId: req.user._id });

    if (!request) {
      return res.status(404).json({ message: "Request not found or does not belong to you" });
    }

    const wasUrgent = request.isUrgent;
    const allowedUpdates = ["bloodType", "isUrgent", "location", "notes", "patientName"];
    allowedUpdates.forEach((field) => {
      if (req.body[field] !== undefined) request[field] = req.body[field];
    });
    await request.save();

    // Trigger broadcast if isUrgent changed from false to true
    if (!wasUrgent && request.isUrgent && request.location?.coordinates?.length === 2) {
      try {
        const BroadcastService = require("../services/broadcast.service");
        await BroadcastService.broadcastUrgentRequest(request);
      } catch (broadcastError) {
        console.error("[updateReceiveRequest] Broadcast failed:", broadcastError.message);
      }
    }

    res.json(request);
  } catch (error) {
    res.status(400).json({ message: error.message });
  }
};

// @desc    Update donation request (only while Pending)
// @route   PUT /api/user/donation-request/:id
exports.updateDonationRequest = async (req, res) => {
  try {
    const { id } = req.params;
    const request = await DonationRequest.findOne({ _id: id, userId: req.user._id });

    if (!request) {
      return res.status(404).json({ message: "Request not found or does not belong to you" });
    }

    if (request.status !== "Pending") {
      return res.status(400).json({ message: "Only Pending requests can be edited." });
    }

    const allowedUpdates = ["bloodType", "donationType", "date", "location", "notes"];
    allowedUpdates.forEach((field) => {
      if (req.body[field] !== undefined) request[field] = req.body[field];
    });

    await request.save();
    res.json(request);
  } catch (error) {
    res.status(400).json({ message: error.message });
  }
};

// @desc    Get donation history (Completed appointments for this user)
// @route   GET /api/user/donation-history
exports.getDonationHistory = async (req, res) => {
  try {
    const userId = req.user._id;

    // 1. Get completed appointments
    const appointments = await Appointment.find({
      userId,
      status: "Completed",
    })
      .populate("scheduledBy", "name address")
      .select("donationType volume blockchainTxHash blockIndex date status notes scheduledBy createdAt")
      .sort({ date: -1 })
      .lean();

    // 2. Get completed board matches (as donor)
    const boardMatches = await ReceiveRequest.find({
      donorId: userId,
      status: "Completed"
    })
      .populate("hospitalId", "name address")
      .select("bloodType receivedDate blockchainTxHash blockIndex status hospitalId createdAt")
      .lean();

    // 3. Get completed receiving history (as recipient)
    const receivingHistory = await ReceiveRequest.find({
      userId,
      status: "Completed"
    })
      .populate("hospitalId", "name address")
      .select("bloodType receivedDate blockchainTxHash blockIndex status hospitalId createdAt")
      .lean();

    // 4. Merge and format
    const history = [
      ...appointments.map(a => ({ ...a, type: 'Donation' })),
      ...boardMatches.map(b => ({ 
        ...b, 
        type: 'Donation', // Even though it's board, it's a donation from user's perspective
        date: b.receivedDate || b.createdAt,
        donationType: 'blood',
        volume: 450,
        scheduledBy: b.hospitalId
      })),
      ...receivingHistory.map(r => ({
        ...r,
        type: 'Receiving',
        date: r.receivedDate || r.createdAt,
        donationType: 'blood',
        volume: 450,
        scheduledBy: r.hospitalId
      }))
    ].sort((a, b) => new Date(b.date) - new Date(a.date));

    res.json(history);
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};

// ─────────────────────────────────────────────────────────────────────────────
// APPOINTMENTS
// ─────────────────────────────────────────────────────────────────────────────

// @desc    Book Appointment
// @route   POST /api/user/book-appointment
exports.bookAppointment = async (req, res) => {
  try {
    const newAppointment = await Appointment.create({
      ...req.body,
      userId: req.user._id,
      // scheduledBy is optional here — hospital can also schedule on their side
      // If user provides hospitalId in body it maps to scheduledBy
      ...(req.body.hospitalId && { scheduledBy: req.body.hospitalId }),
    });

    const appDate = new Date(newAppointment.date);
    let hospitalName = "the hospital";
    let hospitalAddress = "";

    if (newAppointment.scheduledBy) {
      const hospital = await require("../models/hospital.model").findById(newAppointment.scheduledBy);
      if (hospital) {
        hospitalName = hospital.name;
        hospitalAddress = hospital.address;
      }
    }

    await NotificationService.sendEmail(
      req.user.email,
      "Your Appointment is Confirmed! 🩸 - MedBridge",
      "appointmentConfirmation",
      {
        name: req.user.firstName,
        hospitalName: hospitalName,
        appointmentDate: appDate.toLocaleDateString('en-US', { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric', timeZone: 'Africa/Cairo' }),
        appointmentTime: appDate.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit', hour12: true, timeZone: 'Africa/Cairo' }),
        hospitalAddress: hospitalAddress,
        frontendUrl: process.env.FRONTEND_URL || "https://medbridgee.vercel.app"
      }
    );

    res.status(201).json(newAppointment);
  } catch (error) {
    res.status(400).json({ message: error.message });
  }
};

// @desc    Get own appointments
// @route   GET /api/user/appointments
exports.getAppointments = async (req, res) => {
  try {
    const appointments = await Appointment.find({ userId: req.user._id })
      .populate("scheduledBy", "name email")
      .sort({ date: -1 });
    res.json(appointments);
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};

// @desc    Cancel own appointment
// @route   PATCH /api/user/appointments/:id/cancel
exports.cancelAppointment = async (req, res) => {
  try {
    const appointment = await Appointment.findOne({
      _id: req.params.id,
      userId: req.user._id,
    });
    if (!appointment) {
      return res.status(404).json({ message: "Appointment not found" });
    }
    if (appointment.status === "Cancelled") {
      return res.status(400).json({ message: "Appointment already cancelled" });
    }
    await appointment.cancel();
    res.json(appointment);
  } catch (error) {
    res.status(400).json({ message: error.message });
  }
};

// ─────────────────────────────────────────────────────────────────────────────
// MEDICAL RECORD
// ─────────────────────────────────────────────────────────────────────────────

// @desc    Get eligibility status for logged-in user (blood + plasma)
// @route   GET /api/user/eligibility
// NOTE: Eligibility is ALWAYS computed live from the current medical record +
//       current date, so time-based rules (56-day interval) automatically
//       update without any explicit DB write.
exports.getEligibilityStatus = async (req, res) => {
  try {
    const record = await MedicalRecord.findOne({ userId: req.user._id });
    if (!record)
      return res.status(200).json({
        blood: {
          eligible: false,
          reason: "No medical record found. Complete your health profile first.",
          nextEligibleDate: null,
        },
        plasma: {
          eligible: false,
          reason: "No medical record found. Complete your health profile first.",
          allowedVolumeML: null,
          nextEligibleDate: null,
        },
      });

    // Live calculation — always uses today's date so interval-based rules
    // (e.g. 56-day blood donation wait) automatically unlock when time passes
    const { checkFullEligibility } = require("../utils/eligibility");
    const live = checkFullEligibility(record);

    // Persist the freshly computed values back to the record so the dashboard
    // stats also stay in sync (fire-and-forget, no need to await)
    const changed =
      record.bloodEligible !== live.blood.eligible ||
      record.plasmaEligible !== live.plasma.eligible;
    if (changed) {
      record.bloodEligible = live.blood.eligible;
      record.bloodEligibilityReason = live.blood.reason;
      record.nextBloodEligibleDate = live.blood.nextEligibleDate || null;
      record.plasmaEligible = live.plasma.eligible;
      record.plasmaEligibilityReason = live.plasma.reason;
      record.plasmaAllowedVolumeML = live.plasma.allowedVolumeML || null;
      record.nextPlasmaEligibleDate = live.plasma.nextEligibleDate || null;
      record.save().catch(() => {}); // background save, don't block response
    }

    res.json({
      blood: {
        eligible: live.blood.eligible,
        reason: live.blood.reason,
        nextEligibleDate: live.blood.nextEligibleDate,
      },
      plasma: {
        eligible: live.plasma.eligible,
        reason: live.plasma.reason,
        allowedVolumeML: live.plasma.allowedVolumeML,
        nextEligibleDate: live.plasma.nextEligibleDate,
      },

      lastBloodDonationDate: record.lastBloodDonationDate,
      lastPlasmaDonationDate: record.lastPlasmaDonationDate,
    });
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};

// @desc    Get blood & plasma compatibility for logged-in user
// @route   GET /api/user/compatibility
exports.getCompatibility = async (req, res) => {
  try {
    const record = await MedicalRecord.findOne({ userId: req.user._id });
    if (!record || !record.bloodType)
      return res
        .status(404)
        .json({ message: "Blood type not set in medical record." });

    const { bloodType } = record;
    res.json({
      bloodType,
      blood: {
        canDonateTo: getBloodDonateTo(bloodType),
        canReceiveFrom: getBloodReceiveFrom(bloodType),
      },
      plasma: {
        canDonateTo: getPlasmaDonateTo(bloodType),
      },
      universalFacts: {
        universalBloodDonor: "O-",
        universalBloodRecipient: "AB+",
        universalPlasmaDonor: "AB",
        universalPlasmaRecipient: "O",
      },
    });
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};

// ─────────────────────────────────────────────────────────────────────────────
// NOTIFICATIONS
// ─────────────────────────────────────────────────────────────────────────────

// @desc    Get own notifications
// @route   GET /api/user/notifications
exports.getNotifications = async (req, res) => {
  try {
    const notifications = await Notification.find({ userId: req.user._id })
      .populate("appointmentId")
      .populate("alertId")
      .sort({ createdAt: -1 });
    res.json(notifications);
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};

// @desc    Mark a notification as read
// @route   PATCH /api/user/notifications/:id/read
exports.markNotificationRead = async (req, res) => {
  try {
    const notification = await Notification.findOne({
      _id: req.params.id,
      userId: req.user._id,
    });
    if (!notification) {
      return res.status(404).json({ message: "Notification not found" });
    }
    await notification.markRead();
    res.json(notification);
  } catch (error) {
    res.status(400).json({ message: error.message });
  }
};

// @desc    Mark all notifications as read
// @route   PATCH /api/user/notifications/read-all
exports.markAllNotificationsRead = async (req, res) => {
  try {
    await Notification.updateMany(
      { userId: req.user._id, isRead: false },
      { isRead: true },
    );
    res.json({ message: "All notifications marked as read" });
  } catch (error) {
    res.status(400).json({ message: error.message });
  }
};

// ─────────────────────────────────────────────────────────────────────────────
// FILE UPLOADS
// ─────────────────────────────────────────────────────────────────────────────

// @desc    Upload a medical report (lab result, X-ray, scan, etc.)
// @route   POST /api/user/upload-report
// @body    reportType (optional text), file (multipart field name: "report")
exports.uploadMedicalReport = async (req, res) => {
  try {
    if (!req.file) {
      return res.status(400).json({ message: "No file uploaded" });
    }

    const report = await MedicalReport.create({
      userId: req.user._id,
      reportType: req.body.reportType || "General",
      fileUrl: req.file.path, // Cloudinary secure URL
      publicId: req.file.filename, // Cloudinary public_id (for deletion)
      originalName: req.file.originalname,
    });

    res.status(201).json(report);
  } catch (error) {
    res.status(400).json({ message: error.message });
  }
};

// @desc    Get own medical reports
// @route   GET /api/user/reports
exports.getMedicalReports = async (req, res) => {
  try {
    const reports = await MedicalReport.find({ userId: req.user._id }).sort({
      createdAt: -1,
    });
    res.json(reports);
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};

// @desc    Delete a medical report (removes from DB + Cloudinary)
// @route   DELETE /api/user/reports/:id
exports.deleteMedicalReport = async (req, res) => {
  try {
    const report = await MedicalReport.findOne({
      _id: req.params.id,
      userId: req.user._id,
    });
    if (!report) return res.status(404).json({ message: "Report not found" });

    if (report.publicId) {
      await cloudinary.uploader.destroy(report.publicId, {
        resource_type: "auto",
      });
    }

    await report.deleteOne();
    res.json({ message: "Report deleted" });
  } catch (error) {
    res.status(400).json({ message: error.message });
  }
};

// @desc    Upload own profile picture
// @route   POST /api/user/upload-avatar
// @body    file (multipart field name: "avatar")
exports.uploadAvatar = async (req, res) => {
  try {
    if (!req.file) {
      return res.status(400).json({ message: "No file uploaded" });
    }

    // Delete old avatar from Cloudinary if one exists
    const user = await User.findById(req.user._id);
    if (user.profilePicturePublicId) {
      await cloudinary.uploader.destroy(user.profilePicturePublicId);
    }

    const updated = await User.findByIdAndUpdate(
      req.user._id,
      {
        profilePicture: req.file.path, // Cloudinary secure URL
        profilePicturePublicId: req.file.filename,
      },
      { new: true },
    ).select("-password");

    res.json(updated);
  } catch (error) {
    res.status(400).json({ message: error.message });
  }
};

// @desc    Get public blood board (receive requests)
// @route   GET /api/user/blood-board
// @query   ?lat=...&lng=...&radius=15
exports.getBloodBoard = async (req, res) => {
  try {
    const { lat, lng, radius = 15 } = req.query;
    let requests;

    if (lat && lng) {
      requests = await ReceiveRequest.aggregate([
        {
          $geoNear: {
            near: {
              type: "Point",
              coordinates: [parseFloat(lng), parseFloat(lat)],
            },
            distanceField: "distanceMeters",
            maxDistance: parseFloat(radius) * 1000,
            query: { status: "Pending" },
            spherical: true,
          },
        },
        { $sort: { isUrgent: -1, distanceMeters: 1 } },
        { $limit: 50 },
      ]);
      await ReceiveRequest.populate(requests, [
        { path: "userId", select: "firstName lastName email phone" },
        { path: "hospitalId", select: "name email phone" },
      ]);
    } else {
      requests = await ReceiveRequest.find({ status: "Pending" })
        .populate("userId", "firstName lastName email phone")
        .populate("hospitalId", "name email phone")
        .sort({ isUrgent: -1, createdAt: -1 })
        .limit(50);
    }

    const result = requests.map((r) => {
      // aggregate returns POJOs, find() returns Mongoose documents
      const obj = typeof r.toObject === 'function' ? r.toObject() : { ...r };
      
      if (obj.distanceMeters !== undefined) {
        obj.distanceKm = obj.distanceMeters / 1000;
      }

      if (obj.userId && obj.userId.phone) {
        try {
          obj.userId.phone = decryptPhone(obj.userId.phone);
        } catch {}
      }
      return obj;
    });

    res.json(result);
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};

// @desc    Accept a request from the blood board
// @route   POST /api/user/blood-board/:id/accept
exports.acceptBloodBoardRequest = async (req, res) => {
  try {
    const { id } = req.params;
    const userId = req.user._id;

    // 1. Get the request
    const request = await ReceiveRequest.findById(id).populate("userId");
    if (!request) return res.status(404).json({ message: "Request not found" });
    if (request.status !== "Pending") {
      return res.status(400).json({
        message: "Request is no longer pending or already matched",
      });
    }

    // 2. Get donor's medical record
    const record = await MedicalRecord.findOne({ userId });
    if (!record) {
      return res.status(400).json({
        message:
          "Please complete your medical record first to verify eligibility.",
      });
    }

    // 3. Check Eligibility & Compatibility
    const isCompatible = isBloodCompatible(record.bloodType, request.bloodType);
    if (!isCompatible) {
      return res.status(400).json({
        message: `Your blood type (${record.bloodType}) is not compatible with this request (${request.bloodType}).`,
      });
    }

    if (!record.bloodEligible) {
      return res.status(400).json({
        message: `You are currently ineligible to donate: ${record.bloodEligibilityReason}`,
      });
    }

    // 4. Update Request
    request.status = "Matched";
    request.donorId = userId;
    request.reviewedBy = undefined; // matched by a user, not a hospital
    await request.save();

    // 5. Create Notifications
    // To Patient (if it's a direct user request)
    if (request.userId) {
      await Notification.create({
        userId: request.userId._id || request.userId,
        objective: `${req.user.firstName} has accepted your blood request! They will reach out or the hospital will schedule an appointment soon.`,
        requestId: request._id,
      });
      await pushToUser(request.userId._id || request.userId, "Donor Accepted! 🩸", `${req.user.firstName} has accepted your blood request and will be in touch soon.`, { requestId: request._id.toString() });
    } else if (request.hospitalId) {
      // To Hospital (if request was made on behalf of patient)
      await Notification.create({
        hospitalId: request.hospitalId,
        objective: `A donor (${req.user.firstName}) has accepted the blood request #${request.receiveId}.`,
        requestId: request._id,
      });
    }

    // To Donor
    await Notification.create({
      userId: req.user._id,
      objective: `You have accepted to donate blood. Thank you for your kindness!`,
      requestId: request._id,
    });
    await pushToUser(req.user._id, "Thank You! 🙏", "You've accepted to donate blood. Your kindness saves lives!", { requestId: request._id.toString() });

    res.json({
      status: "success",
      message: "Request accepted successfully",
      request,
    });
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};
