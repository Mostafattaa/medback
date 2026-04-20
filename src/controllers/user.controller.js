const User = require("../models/user.model");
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
const {
  getBloodDonateTo,
  getBloodReceiveFrom,
  getPlasmaDonateTo,
} = require("../utils/compatibility");
const { cloudinary } = require("../middleware/upload.middleware");
const TokenBlocklist = require("../models/token-blocklist.model");

// ─────────────────────────────────────────────────────────────────────────────
// AUTH
// ─────────────────────────────────────────────────────────────────────────────

// @desc    Register a new user
// @route   POST /api/user/register
const sendEmail = require("../utils/email.js");
exports.registerUser = async (req, res) => {
  const { firstName, lastName, email, password, role, phone } = req.body;
  try {
    const userExists = await User.findOne({ email });
    if (userExists) {
      if (userExists.isVerified) {
        return res.status(400).json({ message: "User already exists" });
      }

      // موجود بس مش متحقق → ابعتله OTP جديد
      const otpCode = Math.floor(100000 + Math.random() * 900000).toString();
      const otpExpires = Date.now() + 10 * 60 * 1000;

      userExists.otp = otpCode;
      userExists.otpExpires = otpExpires;
      await userExists.save({ validateBeforeSave: false });

      try {
        await sendEmail({
          email: userExists.email,
          subject: "Welcome to MedBridge - Verify Your Account 🩺",
          template: "otpEmail",
          data: { name: userExists.firstName, otp: otpCode },
          message: `Your verification code is: ${otpCode}`,
        });

        return res.status(200).json({
          status: "success",
          message:
            "Account not verified yet. A new OTP has been sent to your email.",
          email: userExists.email,
        });
      } catch (emailError) {
        return res
          .status(500)
          .json({ message: "Error sending email, try again." });
      }
    }

    const encryptedPhone = encryptPhone(phone);

    const otpCode = Math.floor(100000 + Math.random() * 900000).toString();
    const otpExpires = Date.now() + 10 * 60 * 1000;

    const user = await User.create({
      firstName,
      lastName,
      email,
      password,
      phone: encryptedPhone,
      role,
      otp: otpCode,
      otpExpires: otpExpires,
      isVerified: false,
    });

    if (user) {
      try {
        await sendEmail({
          email: user.email,
          subject: "Welcome to MedBridge - Verify Your Account 🩺",
          template: "otpEmail",
          data: {
            name: user.firstName, // ✅ small
            otp: otpCode, // ✅ small
          },
          message: `Your verification code is: ${otpCode}`,
        });

        res.status(201).json({
          status: "success",
          message:
            "Registration successful! Please check your email for the verification code.",
          email: user.email,
        });
      } catch (emailError) {
        await User.deleteOne({ email: user.email });
        console.log("Email Failed, User Deleted. Error:", emailError.message);
        console.log("Full Error:", emailError);
        return res.status(500).json({
          message: "Error sending email, try again.",
          error: emailError.message,
        });
      }
    }
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};

exports.verifyEmail = async (req, res) => {
  try {
    const { email, otp } = req.body;

    const user = await User.findOne({
      email,
      otp,
      otpExpires: { $gt: Date.now() },
    });

    if (!user) {
      return res.status(400).json({ message: "Invalid or expired OTP code" });
    }

    user.isVerified = true;
    user.otp = undefined;
    user.otpExpires = undefined;
    await user.save({ validateBeforeSave: false });

    res.status(200).json({
      status: "success",
      message: "Email Verified Successfully! You can now login.",
    });
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};

// @desc    User Login
// @route   POST /api/user/login
exports.login = async (req, res) => {
  const { email, password } = req.body;
  try {
    const user = await User.findOne({ email });
    if (!user || !(await user.matchPassword(password))) {
      return res.status(401).json({ message: "Invalid email or password" });
    }
    if (!user.isVerified) {
      return res
        .status(403)
        .json({ message: "Please verify your email before logging in." });
    }
    if (user.isBanned) {
      return res
        .status(403)
        .json({ message: "Your account has been suspended. Contact support." });
    }

    // Generate both access and refresh tokens
    const accessToken = user.generateToken();
    const refreshToken = user.generateRefreshToken();

    // Save refresh token to database
    user.refreshToken = refreshToken;
    await user.save({ validateBeforeSave: false });

    // Check if user has a medical record
    const hasMedicalRecord = await MedicalRecord.exists({ userId: user._id });

    res.json({
      _id: user._id,
      firstName: user.firstName,
      lastName: user.lastName,
      email: user.email,
      role: user.role,
      hasMedicalRecord: !!hasMedicalRecord,
      accessToken,
      refreshToken,
    });
  } catch (error) {
    res.status(500).json({ message: error.message });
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
    ];

    const updates = {};

    allowedFields.forEach((field) => {
      if (req.body[field] !== undefined) {
        if (field === "phone") {
          updates[field] = encryptPhone(req.body[field]);
        } else {
          updates[field] = req.body[field];
        }
      }
    });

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
    
    
    user.otp = crypto.createHash("sha256").update(otpCode).digest("hex");
    user.otpExpires = Date.now() + 10 * 60 * 1000;

    
    try {
      await sendEmail({
        email: user.email,
        subject: "Your Password Reset Code",
        template: "otpEmail",
        data: {
          name: user.firstName,
          otp: otpCode,
        },
      });

      
      await user.save({ validateBeforeSave: false });

      res.status(200).json({ 
        status: "success", 
        message: "OTP sent to your email!" 
      });

    } catch (emailError) {
      
      user.otp = undefined;
      user.otpExpires = undefined;
      await user.save({ validateBeforeSave: false });
      
      return res.status(500).json({ 
        status: "error", 
        message: "Error sending email. Please try again later." 
      });
    }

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

    const user = await User.findOne({
      email,
      otp: hashedOtp,
      otpExpires: { $gt: Date.now() },
    });

    if (!user) {
      return res
        .status(400)
        .json({ message: "Invalid OTP or it has expired!" });
    }

    user.password = newPassword;
    user.otp = undefined;
    user.otpExpires = undefined;
    await user.save();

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
      totalDonations,
      pendingDonations,
      totalReceive,
      pendingReceive,
      upcomingAppointments,
      unreadNotifications,
    ] = await Promise.all([
      DonationRequest.countDocuments({ userId }),
      DonationRequest.countDocuments({ userId, status: "Pending" }),
      ReceiveRequest.countDocuments({ userId }),
      ReceiveRequest.countDocuments({ userId, status: "Pending" }),
      Appointment.countDocuments({ userId, status: "Scheduled" }),
      Notification.countDocuments({ userId, isRead: false }),
    ]);

    // Eligibility snapshot
    const record = await MedicalRecord.findOne({ userId });

    res.json({
      donations: { total: totalDonations, pending: pendingDonations },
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
    const newRequest = await DonationRequest.create({
      ...req.body,
      userId: req.user._id,
    });

    // Record on blockchain
    const { txHash, blockIndex } =
      blockchainService.recordDonationRequest(newRequest);
    newRequest.blockchainTxHash = txHash;
    newRequest.blockIndex = blockIndex;
    await newRequest.save();

    res.status(201).json(newRequest);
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
    const newRequest = await ReceiveRequest.create({
      ...req.body,
      userId: req.user._id,
    });

    // Record on blockchain
    const { txHash, blockIndex } =
      blockchainService.recordReceiveRequest(newRequest);
    newRequest.blockchainTxHash = txHash;
    newRequest.blockIndex = blockIndex;
    await newRequest.save();

    // ── Urgent broadcast: notify nearby available donors ───────────────────
    if (newRequest.isUrgent && newRequest.location?.coordinates?.length === 2) {
      const [lng, lat] = newRequest.location.coordinates;
      const MAX_DISTANCE_M = 15000; // 15 km

      const nearbyDonors = await User.find({
        location: {
          $near: {
            $geometry: { type: "Point", coordinates: [lng, lat] },
            $maxDistance: MAX_DISTANCE_M,
          },
        },
        isAvailable: true,
      }).select("_id fcmToken");

      if (nearbyDonors.length > 0) {
        const notifications = nearbyDonors.map((donor) => ({
          userId: donor._id,
          objective: `Urgent blood request nearby: ${newRequest.bloodType} needed. Can you help?`,
          requestId: newRequest._id,
        }));
        await Notification.insertMany(notifications);

        const fcmTokens = nearbyDonors
          .map((donor) => donor.fcmToken)
          .filter((token) => token && token.trim() !== "");

        if (fcmTokens.length > 0) {
          await NotificationService.sendMulticastPushNotification(
            fcmTokens,
            "Urgent Blood Request Nearby!",
            `Someone within 15km needs ${newRequest.bloodType} blood urgently. Please check the app.`,
          );
        }
      }

      if (nearbyHospitals.length > 0) {
        const hospitalNotifications = nearbyHospitals.map((h) => ({
          hospitalId: h._id,
          objective: `Urgent receive request submitted nearby: ${newRequest.bloodType} blood needed urgently.`,
          requestId: newRequest._id,
        }));
        await Notification.insertMany(hospitalNotifications);

        const hospitalFcmTokens = nearbyHospitals
          .map((h) => h.fcmToken)
          .filter((t) => t && t.trim() !== "");

        if (hospitalFcmTokens.length > 0) {
          await NotificationService.sendMulticastPushNotification(
            hospitalFcmTokens,
            "Urgent Blood Request In Your Area",
            `An urgent ${newRequest.bloodType} blood receive request was submitted near your location.`,
          );
        }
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

// @desc    Get donation history (Completed donation requests where user was donor)
// @route   GET /api/user/donation-history
exports.getDonationHistory = async (req, res) => {
  try {
    const userId = req.user._id;

    // As requester (they made a donation request that was completed)
    const asDonor = await DonationRequest.find({
      $or: [{ userId }, { donorId: userId }],
      status: "Completed",
    })
      .populate("reviewedBy", "name email")
      .sort({ updatedAt: -1 });

    res.json(asDonor);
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

// @desc    Create medical record (mandatory during onboarding — Step 2 of sign-up)
// @route   POST /api/user/medical-record
exports.createMedicalRecord = async (req, res) => {
  try {
    const existing = await MedicalRecord.findOne({ userId: req.user._id });
    if (existing) {
      return res.status(400).json({
        message: "Medical record already exists. Use PUT to update.",
      });
    }
    // Use new + save() so the pre-save eligibility hook fires
    const record = new MedicalRecord({ ...req.body, userId: req.user._id });
    await record.save();
    res.status(201).json(record);
  } catch (error) {
    res.status(400).json({ message: error.message });
  }
};

// @desc    Get own medical record
// @route   GET /api/user/medical-record
exports.getMedicalRecord = async (req, res) => {
  try {
    const record = await MedicalRecord.findOne({ userId: req.user._id });
    if (!record)
      return res.status(404).json({ message: "No medical record found" });
    res.json(record);
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};

// @desc    Update own medical record  (eligibility auto-recalculates on save)
// @route   PUT /api/user/medical-record
exports.updateMedicalRecord = async (req, res) => {
  try {
    // Use findOne + save() so the pre-save eligibility hook fires (not findOneAndUpdate)
    const record = await MedicalRecord.findOne({ userId: req.user._id });
    if (!record)
      return res.status(404).json({ message: "No medical record found" });

    Object.assign(record, req.body);
    await record.save();
    res.json(record);
  } catch (error) {
    res.status(400).json({ message: error.message });
  }
};

// @desc    Get eligibility status for logged-in user (blood + plasma)
// @route   GET /api/user/eligibility
// NOTE: Eligibility is ALWAYS computed live from the current medical record +
//       current date, so time-based rules (56-day interval) automatically
//       update without any explicit DB write.
exports.getEligibilityStatus = async (req, res) => {
  try {
    const record = await MedicalRecord.findOne({ userId: req.user._id });
    if (!record)
      return res.status(404).json({
        message: "No medical record found. Complete your health profile first.",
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
    let query = { status: "Pending" };

    if (lat && lng) {
      query.location = {
        $near: {
          $geometry: {
            type: "Point",
            coordinates: [parseFloat(lng), parseFloat(lat)],
          },
          $maxDistance: parseFloat(radius) * 1000,
        },
      };
    }

    const requests = await ReceiveRequest.find(query)
      .populate("userId", "firstName lastName email phone")
      .sort({ isUrgent: -1, createdAt: -1 })
      .limit(50);

    const result = requests.map((r) => {
      const obj = r.toObject();
      if (obj.userId?.phone) {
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
    const { checkBloodCompatibility } = require("../utils/compatibility");
    const isCompatible = checkBloodCompatibility(
      record.bloodType,
      request.bloodType,
    );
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
    request.reviewedBy = undefined; // matched by a user, not a hospital
    await request.save();

    // 5. Create Notifications
    // To Patient
    await Notification.create({
      userId: request.userId._id,
      objective: `${req.user.firstName} has accepted your blood request! They will reach out or hospital will schedule an appointment soon.`,
      requestId: request._id,
    });

    // To Donor
    await Notification.create({
      userId: req.user._id,
      objective: `You have accepted to donate to ${request.userId.firstName}. Thank you for your kindness!`,
      requestId: request._id,
    });

    res.json({
      status: "success",
      message: "Request accepted successfully",
      request,
    });
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};
