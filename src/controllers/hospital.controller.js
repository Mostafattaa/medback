const Hospital = require("../models/hospital.model");
const rabbitMQ = require('../utils/rabbitMQ');
const redis = require("../config/redis"); 
const EmergencyAlert = require("../models/emergency-alert.model");
const BloodInventory = require("../models/blood-inventory.model");
const Report = require("../models/report.model");
const DonationRequest = require("../models/donation-request.model");
const ReceiveRequest = require("../models/receive-request.model");
const Appointment = require("../models/appointment.model");
const Notification = require("../models/notification.model");
const MedicalRecord = require("../models/medical-record.model");
const User = require("../models/user.model");
const blockchainService = require("../blockchain/blockchainService");
const { getBloodReceiveFrom } = require("../utils/compatibility");
const NotificationService = require("../services/notification.service");
const InventoryService = require("../services/inventory.service");
const { decryptPhone } = require("../utils/encryption");

// Helper: send FCM push to a user by userId (fetches fcmToken if not already available)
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

// Helper to format dates in Egypt Time for emails
const formatEgyptDate = (date) => {
  return new Date(date).toLocaleDateString("en-US", {
    timeZone: "Africa/Cairo",
    weekday: "long",
    year: "numeric",
    month: "long",
    day: "numeric",
  });
};

const formatEgyptTime = (date) => {
  return new Date(date).toLocaleTimeString("en-US", {
    timeZone: "Africa/Cairo",
    hour: "numeric",
    minute: "2-digit",
    hour12: true,
  });
};

// ─────────────────────────────────────────────────────────────────────────────
// AUTH
// ─────────────────────────────────────────────────────────────────────────────

// @desc    Register a new hospital
// @route   POST /api/hospitals/register
exports.registerHospital = async (req, res) => {
  try {
    const hospital = await Hospital.create(req.body);
    // Hospital is unverified on registration — no tokens issued yet
    res.status(201).json({
      message: "Hospital registered successfully. Awaiting admin verification.",
      hospital,
    });
  } catch (error) {
    res.status(400).json({ message: error.message });
  }
};

// @desc    Login hospital
// @route   POST /api/hospitals/login
exports.loginHospital = async (req, res) => {
  try {
    const { email, password } = req.body;
    const hospital = await Hospital.findOne({ email });
    if (!hospital) {
      return res.status(401).json({ message: "No hospital account found with this email." });
    }
    
    if (!(await hospital.matchPassword(password))) {
      return res.status(401).json({ message: "The password entered is incorrect." });
    }
    if (!hospital.isVerified) {
      return res.status(403).json({
        message:
          "Your hospital account is pending admin verification. You will be notified once approved.",
      });
    }

    // Generate both access and refresh tokens
    const accessToken = hospital.generateToken();
    const refreshToken = hospital.generateRefreshToken();

    // Save refresh token to database
    hospital.refreshToken = refreshToken;
    await hospital.save({ validateBeforeSave: false });

    res.json({
      hospital,
      accessToken,
      refreshToken,
    });
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};

// @desc    Logout hospital
// @route   POST /api/hospitals/logout
// @access  Protected
const TokenBlocklist = require("../models/token-blocklist.model");
exports.logoutHospital = async (req, res) => {
  try {
    const token = req.headers.authorization.split(" ")[1];
    await TokenBlocklist.create({ token });

    // Clear refresh token from database
    await Hospital.findByIdAndUpdate(req.hospital._id, { refreshToken: null });

    res.json({ message: "Logged out successfully" });
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};

// @desc    Refresh Access Token
// @route   POST /api/hospitals/refresh-token
// @access  Public (requires valid refresh token in body)
const jwt = require("jsonwebtoken");
exports.refreshHospitalToken = async (req, res) => {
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

    // Find hospital and verify refresh token matches
    const hospital = await Hospital.findById(decoded.id);
    if (!hospital || hospital.refreshToken !== refreshToken) {
      return res.status(401).json({ message: "Invalid refresh token" });
    }

    // Check if hospital is still verified
    if (!hospital.isVerified) {
      return res.status(403).json({ message: "Hospital account not verified" });
    }

    // Generate new access token
    const newAccessToken = hospital.generateToken();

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

// @desc    Change own password (Hospital)
// @route   PATCH /api/hospital/change-password
// @access  Protected (Hospital)
exports.changePasswordHospital = async (req, res) => {
  try {
    const { currentPassword, newPassword } = req.body;

    if (!currentPassword || !newPassword) {
      return res.status(400).json({ message: "Current password and new password are required." });
    }
    if (newPassword.length < 8) {
      return res.status(400).json({ message: "New password must be at least 8 characters." });
    }

    // Fetch hospital WITH password field for comparison
    const hospital = await Hospital.findById(req.hospital._id).select("+password");
    if (!hospital) return res.status(404).json({ message: "Hospital not found." });

    const isMatch = await hospital.matchPassword(currentPassword);
    if (!isMatch) {
      return res.status(401).json({ message: "Current password is incorrect." });
    }

    if (currentPassword === newPassword) {
      return res.status(400).json({ message: "New password must be different from the current password." });
    }

    hospital.password = newPassword; // pre-save hook will hash it
    await hospital.save();

    res.json({ message: "Password changed successfully." });
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};

// @desc    Get own hospital profile
// @route   GET /api/hospitals/me
exports.getHospitalProfile = async (req, res) => {
  try {
    const hospital = await Hospital.findById(req.hospital._id).select(
      "-password",
    );
    if (!hospital)
      return res.status(404).json({ message: "Hospital not found" });
    res.json(hospital);
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};

// @desc    Update own hospital profile
// @route   PUT /api/hospitals/profile
exports.updateHospitalProfile = async (req, res) => {
  try {
    const allowedFields = [
      "name",
      "address",
      "phone",
      "hasBloodBank",
      "location",
      "staffRole",
    ];
    const updates = {};
    allowedFields.forEach((field) => {
      if (req.body[field] !== undefined) updates[field] = req.body[field];
    });

    // Ensure location is valid GeoJSON if provided
    if (updates.location) {
      updates.location.type = "Point";
    }

    const hospital = await Hospital.findByIdAndUpdate(
      req.hospital._id,
      updates,
      { new: true, runValidators: true },
    ).select("-password");

    if (!hospital)
      return res.status(404).json({ message: "Hospital not found" });
    res.json(hospital);
  } catch (error) {
    res.status(400).json({ message: error.message });
  }
};

// ─────────────────────────────────────────────────────────────────────────────
// REQUESTS — VIEW
// ─────────────────────────────────────────────────────────────────────────────

// @desc    Get all incoming receive + donation requests
// @route   GET /api/hospitals/requests
// @query   ?type=receive|donation  &status=Pending  &bloodType=A+  &isUrgent=true
exports.getRequests = async (req, res) => {
  try {
    const { type, status, bloodType, isUrgent } = req.query;

    const filter = {};
    if (status) filter.status = status;
    if (bloodType) filter.bloodType = bloodType;
    if (isUrgent !== undefined) filter.isUrgent = isUrgent === "true";

    // Hospitals should only see their own requests (created by them or reviewed by them)
    filter.$or = [
      { hospitalId: req.hospital._id },
      { reviewedBy: req.hospital._id }
    ];

    let donationRequests = [];
    let receiveRequests = [];

    if (!type || type === "donation") {
      const raw = await DonationRequest.find(filter)
        .populate("userId", "firstName lastName email phone")
        .populate("donorId", "firstName lastName email")
        .sort({ createdAt: -1 });

      donationRequests = raw.map(r => {
        const obj = r.toObject();
        if (obj.userId?.phone) {
          try { obj.userId.phone = decryptPhone(obj.userId.phone); }
          catch { obj.userId.phone = "N/A"; }
        }
        return obj;
      });
    }

    if (!type || type === "receive") {
      const raw = await ReceiveRequest.find(filter)
        .populate("userId", "firstName lastName email phone")
        .sort({ createdAt: -1 });

      receiveRequests = raw.map(r => {
        const obj = r.toObject();
        if (obj.userId?.phone) {
          try { obj.userId.phone = decryptPhone(obj.userId.phone); }
          catch { obj.userId.phone = "N/A"; }
        }
        return obj;
      });
    }

    res.json({
      donation: donationRequests,
      receive: receiveRequests,
      totals: {
        donation: donationRequests.length,
        receive: receiveRequests.length,
        total: donationRequests.length + receiveRequests.length,
      },
    });
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};
// @desc    Get full detail of a single request
// @route   GET /api/hospitals/requests/:type/:id
exports.getRequestById = async (req, res) => {
  try {
    const { type, id } = req.params;
    let request;

    if (type === "donation") {
      request = await DonationRequest.findById(id)
        .populate("userId", "firstName lastName email phone age gender bloodType")
        .populate("donorId", "firstName lastName email bloodType")
        .populate("reviewedBy", "name email");
    } else if (type === "receive") {
      request = await ReceiveRequest.findById(id)
        .populate("userId", "firstName lastName email phone age gender bloodType")
        .populate("hospitalId", "name email address")
        .populate("reviewedBy", "name email");
    } else {
      return res
        .status(400)
        .json({ message: "Invalid type. Use 'donation' or 'receive'" });
    }

    if (!request) return res.status(404).json({ message: "Request not found" });

    // Decrypt phone number if present
    if (request.userId?.phone) {
      try {
        request.userId.phone = decryptPhone(request.userId.phone);
      } catch (err) {
        console.error("Phone decryption failed:", err.message);
      }
    }

    res.json(request);
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};

// @desc    Get fulfillment options for a receive request
// @route   GET /api/hospitals/requests/receive/:id/fulfillment-options
exports.getFulfillmentOptions = async (req, res) => {
  try {
    const { id } = req.params;
    const request = await ReceiveRequest.findById(id);

    if (!request) {
      return res.status(404).json({ message: "Request not found" });
    }

    if (request.status !== "Pending") {
      return res.status(400).json({ 
        message: "Fulfillment options only available for pending requests" 
      });
    }

    const bloodType = request.bloodType;
    const hospital = await Hospital.findById(req.hospital._id);

    // Option 1: Check Inventory
    const inventory = await BloodInventory.findOne({
      hospitalId: req.hospital._id,
      bloodType,
    });
    const hasInventory = inventory && inventory.availableBags > 0;

    // Option 2: Check Donors
    const { getBloodReceiveFrom } = require("../utils/compatibility");
    const compatibleTypes = getBloodReceiveFrom(bloodType);
    
    let eligibleDonors = [];
    if (hospital.location?.coordinates) {
      const [lng, lat] = hospital.location.coordinates;
      const radiusRadians = 30000 / 6378137; // 30km in radians

      const candidateUsers = await User.find({
        isAvailable: true,
        role: "User",
        location: {
          $geoWithin: {
            $centerSphere: [[lng, lat], radiusRadians],
          },
        },
      }).select("_id location");

      const userIds = candidateUsers.map((u) => u._id);

      const eligibleRecords = await MedicalRecord.find({
        userId: { $in: userIds },
        bloodEligible: true,
        bloodType: { $in: compatibleTypes },
      }).select("userId");

      eligibleDonors = eligibleRecords.map((r) => {
        const user = candidateUsers.find((u) => u._id.toString() === r.userId.toString());
        return {
          userId: r.userId,
          location: user?.location,
        };
      });
    }

    const hasDonors = eligibleDonors.length > 0;
    const nearbyDonors = eligibleDonors.filter((d) => {
      if (!d.location?.coordinates || !hospital.location?.coordinates) return false;
      const distance = calculateDistance(
        hospital.location.coordinates,
        d.location.coordinates
      );
      return distance < 15000;
    }).length;

    // Option 3: Alert (always available)
    let potentialDonors = 0;
    if (hospital.location?.coordinates) {
      const [lng, lat] = hospital.location.coordinates;
      const radiusRadians20 = 20000 / 6378137; // 20km in radians
      potentialDonors = await User.countDocuments({
        role: "User",
        location: {
          $geoWithin: {
            $centerSphere: [[lng, lat], radiusRadians20],
          },
        },
      });
    }

    res.json({
      requestId: id,
      bloodType,
      options: {
        inventory: {
          available: hasInventory,
          bags: inventory?.availableBags || 0,
          recommended: hasInventory && request.isUrgent,
        },
        donor: {
          available: hasDonors,
          count: eligibleDonors.length,
          nearby: nearbyDonors,
          recommended: hasDonors && !hasInventory,
        },
        alert: {
          available: true,
          potentialCount: potentialDonors,
          recommended: !hasInventory && !hasDonors,
        },
      },
    });
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};

// Helper: Calculate distance between two coordinates (in meters)
function calculateDistance(coords1, coords2) {
  const [lon1, lat1] = coords1;
  const [lon2, lat2] = coords2;
  const R = 6371e3; // Earth radius in meters
  const φ1 = (lat1 * Math.PI) / 180;
  const φ2 = (lat2 * Math.PI) / 180;
  const Δφ = ((lat2 - lat1) * Math.PI) / 180;
  const Δλ = ((lon2 - lon1) * Math.PI) / 180;

  const a =
    Math.sin(Δφ / 2) * Math.sin(Δφ / 2) +
    Math.cos(φ1) * Math.cos(φ2) * Math.sin(Δλ / 2) * Math.sin(Δλ / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));

  return R * c;
}

// ─────────────────────────────────────────────────────────────────────────────
// REQUESTS — REVIEW (approve / deny)
// ─────────────────────────────────────────────────────────────────────────────

// @desc    Review Donation or Receive Request (approve/deny)
// @route   PATCH /api/hospitals/review-request/:type/:id
exports.reviewRequest = async (req, res) => {
  try {
    const { type, id } = req.params;
    const { status, fulfillmentMethod, donorId, appointmentDate, alertRadius } = req.body;
    let request;

    if (type === "donation") {
      request = await DonationRequest.findById(id);
    } else if (type === "receive") {
      request = await ReceiveRequest.findById(id);
    } else {
      return res.status(400).json({ message: "Invalid request type" });
    }

    if (!request) return res.status(404).json({ message: "Request not found" });

    // Guard: only Pending requests can be reviewed
    if (request.status !== "Pending") {
      return res.status(400).json({
        message: `This request has already been processed with status "${request.status}". No further action can be taken.`,
        currentStatus: request.status,
      });
    }

    // Handle receive request approval with fulfillment methods
    if (type === "receive" && status === "Approved") {
      if (fulfillmentMethod === "inventory") {
        // Approve with inventory — requires appointmentDate in body
        if (!appointmentDate) {
          return res.status(400).json({
            message: "appointmentDate is required for inventory fulfillment"
          });
        }
        const result = await approveWithInventory(request, req.hospital, appointmentDate);
        return res.json(result);
      } else if (fulfillmentMethod === "donor") {
        // Approve with donor assignment - use existing function
        if (!donorId || !appointmentDate) {
          return res.status(400).json({ 
            message: "donorId and appointmentDate required for donor fulfillment" 
          });
        }
        // Call the existing function directly
        req.body = { donorId, requestId: id, appointmentDate };
        return await exports.assignDonorToReceiveRequest(req, res);
      } else if (fulfillmentMethod === "alert") {
        // Approve with emergency alert
        const result = await approveWithAlert(request, req.hospital, alertRadius);
        return res.json(result);
      } else {
        return res.status(400).json({ 
          message: "fulfillmentMethod required for receive request approval (inventory, donor, or alert)" 
        });
      }
    }

    // Handle donation request approval with fulfillment methods
    if (type === "donation" && status === "Approved") {
      if (fulfillmentMethod === "patient") {
        const { receiveRequestId, appointmentDate } = req.body;
        if (!receiveRequestId || !appointmentDate) {
          return res.status(400).json({ message: "receiveRequestId and appointmentDate required for patient fulfillment" });
        }

        const receiveReq = await ReceiveRequest.findById(receiveRequestId);
        if (!receiveReq) return res.status(404).json({ message: "Patient request not found" });

        // 1. Update Donation Request
        request.status = "Matched";
        request.reviewedBy = req.hospital._id;
        request.matchedReceiveRequest = receiveRequestId;

        // 2. Update Receive Request
        receiveReq.status = "Matched";
        receiveReq.reviewedBy = req.hospital._id;
        receiveReq.matchedDonationRequest = request._id;
        receiveReq.donorId = request.userId;
        await receiveReq.save();

        // 3. Create Appointment for Donor
        const donorAppointment = await Appointment.create({
          userId: request.userId,
          date: appointmentDate,
          notes: `Matched donation for patient request #${receiveReq.receiveId}`,
          status: "Scheduled",
          scheduledBy: req.hospital._id,
          donationType: "blood",
          receiveRequestId: receiveReq._id
        });

        // 4. Create Appointment for Patient (if patient is a user)
        if (receiveReq.userId) {
          await Appointment.create({
            userId: receiveReq.userId,
            date: appointmentDate,
            notes: `Transfusion from matched donor #${request.requestId}`,
            status: "Scheduled",
            scheduledBy: req.hospital._id,
            donationType: "none",
            receiveRequestId: receiveReq._id
          });
        }

        // 5. Notify both parties
        await rabbitMQ.sendToQueue(rabbitMQ.queues.NOTIFICATIONS, {
          userId: request.userId,
          title: "You've been matched to a patient! 🩸",
          message: `Your donation request has been matched to a patient. Appointment scheduled for ${formatEgyptDate(appointmentDate)} at ${formatEgyptTime(appointmentDate)} at ${req.hospital.name}.`,
          type: "DONATION_MATCH",
          data: { appointmentId: donorAppointment._id, requestId: request._id }
        });

        if (receiveReq.userId) {
          await rabbitMQ.sendToQueue(rabbitMQ.queues.NOTIFICATIONS, {
            userId: receiveReq.userId,
            title: "A donor has been found for you! 🎉",
            message: `A donor has been matched for your blood request. Appointment scheduled for ${formatEgyptDate(appointmentDate)} at ${formatEgyptTime(appointmentDate)} at ${req.hospital.name}.`,
            type: "PATIENT_MATCH",
            data: { requestId: receiveReq._id }
          });
        }

        // 5.5 Send Emails
        const donorUser = await User.findById(request.userId);
        if (donorUser && donorUser.email) {
          const ReminderService = require('../services/reminder.service');
          const rescheduleToken = ReminderService.generateRescheduleToken(donorAppointment._id);
          const rescheduleLink = `${process.env.FRONTEND_URL || 'https://medbridgee.vercel.app'}/reschedule/${rescheduleToken}`;

          await NotificationService.sendEmail(
            donorUser.email,
            "You've been Matched! 🩸 - MedBridge",
            "appointmentConfirmation",
            {
              name: donorUser.firstName,
              hospitalName: req.hospital.name,
              appointmentDate: formatEgyptDate(appointmentDate),
              appointmentTime: formatEgyptTime(appointmentDate),
              hospitalAddress: req.hospital.address,
              rescheduleLink,
              frontendUrl: process.env.FRONTEND_URL || "https://medbridgee.vercel.app"
            }
          );
        }

        if (receiveReq.userId) {
          const patientUser = await User.findById(receiveReq.userId);
          if (patientUser && patientUser.email) {
            await NotificationService.sendEmail(
              patientUser.email,
              "Donor Found! 🎉 - MedBridge",
              "donorAssigned",
              {
                name: patientUser.firstName,
                hospitalName: req.hospital.name,
                appointmentDate: formatEgyptDate(appointmentDate),
                appointmentTime: formatEgyptTime(appointmentDate),
                hospitalAddress: req.hospital.address,
                bloodType: receiveReq.bloodType,
                donorName: donorUser ? `${donorUser.firstName} ${donorUser.lastName}` : "A compatible donor",
                donorBloodType: donorUser?.bloodType || receiveReq.bloodType,
                rescheduleLink: `${process.env.FRONTEND_URL || 'https://medbridgee.vercel.app'}/dashboard`,
                frontendUrl: process.env.FRONTEND_URL || "https://medbridgee.vercel.app"
              }
            );
          }
        }

        // Record on blockchain and save
        const { txHash, blockIndex } = await blockchainService.recordReview(request, req.hospital, "Matched", type);
        request.blockchainTxHash = txHash;
        request.blockIndex = blockIndex;
        await request.save();

        return res.json({ message: "Donation matched to patient successfully", donation: request, receive: receiveReq });

      } else if (fulfillmentMethod === "inventory") {
        // Automatically create an appointment for general donation
        const newAppointment = await Appointment.create({
          userId: request.userId,
          date: req.body.appointmentDate || request.date,
          donationType: request.donationType || "blood",
          scheduledBy: req.hospital._id,
          status: "Scheduled"
        });

        request.status = "Approved";
        request.reviewedBy = req.hospital._id;

        // Notify the user & send email
        await rabbitMQ.sendToQueue(rabbitMQ.queues.NOTIFICATIONS, {
          userId: request.userId,
          title: "Donation Approved & Scheduled! 📅",
          message: `Your donation request has been approved. An appointment has been scheduled for you on ${new Date(request.date).toDateString()} at ${req.hospital.name}.`,
          appointmentId: newAppointment._id,
          type: "APPOINTMENT_SCHEDULED"
        });
        
        const donorUser = await User.findById(request.userId);
        if (donorUser && donorUser.email) {
          // Generate a reschedule token
          const ReminderService = require('../services/reminder.service');
          const rescheduleToken = ReminderService.generateRescheduleToken(newAppointment._id);
          const rescheduleLink = `${process.env.FRONTEND_URL || 'https://medbridgee.vercel.app'}/reschedule/${rescheduleToken}`;

          await NotificationService.sendEmail(
            donorUser.email,
            "Your Donation Appointment is Scheduled! 🩸",
            "appointmentConfirmation",
            {
              name: donorUser.firstName,
              hospitalName: req.hospital.name,
              appointmentDate: formatEgyptDate(request.date),
              appointmentTime: formatEgyptTime(request.date),
              hospitalAddress: req.hospital.address,
              rescheduleLink,
              frontendUrl: process.env.FRONTEND_URL || "https://medbridgee.vercel.app"
            }
          );
        }

        const { txHash, blockIndex } = await blockchainService.recordReview(request, req.hospital, "Approved", type);
        request.blockchainTxHash = txHash;
        request.blockIndex = blockIndex;
        await request.save();

        return res.json({ message: "Donation approved for inventory", request });
      }
    }

    // Standard approval/rejection (fallback)
    request.status = status;
    request.reviewedBy = req.hospital._id;

    // Notify the requesting user
    const targetUserId = request.userId;
    if (targetUserId) {
      await Notification.create({
        userId: targetUserId,
        objective: `Your ${type} request has been ${status} by ${req.hospital.name}.`,
        requestId: request._id,
      });
      await pushToUser(targetUserId, `Request ${status}`, `Your ${type} request has been ${status} by ${req.hospital.name}.`, { requestId: request._id.toString() });
    }

    res.json(request);
  } catch (error) {
    res.status(400).json({ message: error.message });
  }
};

// Helper: Approve with inventory — schedules transfusion appointment, defers inventory deduction to completion
async function approveWithInventory(request, hospital, appointmentDate) {
  // 1. Verify stock exists before committing
  const inventory = await BloodInventory.findOne({
    hospitalId: hospital._id,
    bloodType: request.bloodType,
  });

  if (!inventory || inventory.availableBags <= 0) {
    throw new Error(`Cannot approve: ${request.bloodType} blood is not available in inventory.`);
  }

  // 2. Create a scheduled transfusion appointment for the patient
  //    donationType "none" signals this is a receive/transfusion, not a donation.
  //    receiveRequestId links back so completion can trigger inventory deduction.
  const transfusionAppointment = await Appointment.create({
    userId: request.userId,
    date: appointmentDate,
    donationType: "none",
    scheduledBy: hospital._id,
    status: "Scheduled",
    notes: `Transfusion appointment for receive request #${request.receiveId || request._id}`,
    receiveRequestId: request._id,
  });

  // 3. Update request — no inventory deduction yet
  request.status = "Approved";
  request.reviewedBy = hospital._id;
  request.fulfillmentMethod = "inventory";

  // 4. Record on blockchain
  const { txHash, blockIndex } = await blockchainService.recordReview(
    request,
    hospital,
    "Approved",
    "receive",
  );
  request.blockchainTxHash = txHash;
  request.blockIndex = blockIndex;
  await request.save();

  // 5. Send confirmation email to patient
  if (request.userId) {
    const patientUser = await User.findById(request.userId);
    if (patientUser && patientUser.email) {
      const ReminderService = require('../services/reminder.service');
      const rescheduleToken = ReminderService.generateRescheduleToken(transfusionAppointment._id);
      const rescheduleLink = `${process.env.FRONTEND_URL || 'https://medbridgee.vercel.app'}/reschedule/${rescheduleToken}`;

      await NotificationService.sendEmail(
        patientUser.email,
        "Transfusion Appointment Scheduled 🏥 - MedBridge",
        "transfusionAppointment",
        {
          name: patientUser.firstName,
          hospitalName: hospital.name,
          appointmentDate: formatEgyptDate(appointmentDate),
          appointmentTime: formatEgyptTime(appointmentDate),
          hospitalAddress: hospital.address,
          bloodType: request.bloodType,
          rescheduleLink,
          frontendUrl: process.env.FRONTEND_URL || "https://medbridgee.vercel.app"
        }
      );
    }

    // 6. In-app notification
    await rabbitMQ.sendToQueue(rabbitMQ.queues.NOTIFICATIONS, {
      userId: request.userId,
      title: "Blood Request Approved! 🩸",
      message: `Your request for ${request.bloodType} has been approved. A transfusion appointment has been scheduled at ${hospital.name} on ${formatEgyptDate(appointmentDate)} at ${formatEgyptTime(appointmentDate)}.`,
      requestId: request._id,
      appointmentId: transfusionAppointment._id,
    });
  }

  return {
    message: "Request approved. Transfusion appointment scheduled — inventory will be deducted on appointment completion.",
    request,
    appointment: transfusionAppointment,
    fulfillmentMethod: "inventory",
    currentInventory: inventory.availableBags,
  };
}

// Helper: Approve with emergency alert
async function approveWithAlert(request, hospital, radiusKm = 30) {
  // Update request
  request.status = "Approved";
  request.reviewedBy = hospital._id;
  request.fulfillmentMethod = "alert";

  // Record on blockchain
  const { txHash, blockIndex } = await blockchainService.recordReview(
    request,
    hospital,
    "Approved",
    "receive",
  );
  request.blockchainTxHash = txHash;
  request.blockIndex = blockIndex;
  await request.save();

  // Create emergency alert
  const alert = await EmergencyAlert.create({
    hospitalId: hospital._id,
    bloodType: request.bloodType,
    requiredBags: 1,
    location: hospital.location,
    radiusKm,
  });

  // Find nearby donors
  let nearbyDonors = [];
  if (hospital.location?.coordinates) {
    nearbyDonors = await User.find({
      location: {
        $near: {
          $geometry: hospital.location,
          $maxDistance: radiusKm * 1000,
        },
      },
      role: "User",
      isAvailable: true,
    }).select("_id fcmToken");
  }

  // Notify all nearby donors
  if (nearbyDonors.length > 0) {
    const notifications = nearbyDonors.map((donor) => ({
      userId: donor._id,
      objective: `URGENT: ${hospital.name} needs ${request.bloodType} blood! Can you help?`,
      alertId: alert._id,
      requestId: request._id,
    }));
    await Notification.insertMany(notifications);

    // Send push notifications
    const fcmTokens = nearbyDonors.map((d) => d.fcmToken).filter((t) => t);
    if (fcmTokens.length > 0) {
      await NotificationService.sendMulticastPushNotification(
        fcmTokens,
        "Emergency Blood Alert!",
        `${hospital.name} urgently needs ${request.bloodType} blood.`,
        { alertId: alert._id.toString(), requestId: request._id.toString() },
      );
    }
  }

  // Notify patient
  if (request.userId) {
    await Notification.create({
      userId: request.userId,
      objective: `Your blood request has been approved. ${hospital.name} is searching for ${request.bloodType} donors. You'll be notified when a donor is found.`,
      requestId: request._id,
    });
    await pushToUser(request.userId, "Blood Request Approved 🩸", `${hospital.name} is searching for ${request.bloodType} donors for you.`, { requestId: request._id.toString() });
  }

  return {
    message: "Request approved with emergency alert",
    request,
    fulfillmentMethod: "alert",
    donorsNotified: nearbyDonors.length,
    alertId: alert._id,
  };
}

// ─────────────────────────────────────────────────────────────────────────────
// MATCHING
// ─────────────────────────────────────────────────────────────────────────────

// @desc    Find eligible + blood-compatible donors
// @route   GET /api/hospitals/matched-donors
// @query   ?bloodType=A+  &maxDistanceKm=20  &lat=30.06  &lng=31.24
exports.getMatchedDonors = async (req, res) => {
  try {
    const { bloodType, maxDistanceKm = 30 } = req.query;
    let { lat, lng } = req.query;

    // Default to hospital's own location if not provided by frontend
    if ((!lat || !lng) && req.hospital.location?.coordinates?.length === 2) {
      [lng, lat] = req.hospital.location.coordinates; // GeoJSON: [lng, lat]
    }

    const hasGeo = !!(lat && lng);

    // Fetch candidate users — geo-sorted with real distance if hasGeo
    let candidateUsers;
    if (hasGeo) {
      candidateUsers = await User.aggregate([
        {
          $geoNear: {
            near: { type: "Point", coordinates: [parseFloat(lng), parseFloat(lat)] },
            distanceField: "distanceMeters",
            maxDistance: parseFloat(maxDistanceKm) * 1000, // metres
            spherical: true,
            query: { isAvailable: true, role: "User" },
          },
        },
        {
          $project: {
            firstName: 1, lastName: 1, email: 1, phone: 1,
            age: 1, gender: 1, location: 1, isAvailable: 1,
            distanceKm: { $divide: ["$distanceMeters", 1000] },
          },
        },
      ]);
    } else {
      candidateUsers = await User.find({ isAvailable: true, role: "User" })
        .select("firstName lastName email phone age gender location isAvailable")
        .lean();
    }

    // Join with MedicalRecord to get blood type + eligibility
    const userIds = candidateUsers.map((u) => u._id);

    let medicalFilter = { userId: { $in: userIds }, bloodEligible: true };
    if (bloodType) {
      const compatibleTypes = getBloodReceiveFrom(bloodType);
      if (!compatibleTypes.length) {
        return res.status(400).json({ message: `Unknown blood type: ${bloodType}` });
      }
      medicalFilter.bloodType = { $in: compatibleTypes };
    }

    const eligibleRecords = await MedicalRecord.find(medicalFilter).select(
      "userId bloodType bloodEligible nextBloodEligibleDate"
    );

    const eligibleUserIds = new Set(eligibleRecords.map((r) => r.userId.toString()));

    // Merge — order preserved from candidateUsers (already nearest-first if hasGeo)
    const matchedDonors = candidateUsers
      .filter((u) => eligibleUserIds.has(u._id.toString()))
      .map((u) => {
        const record = eligibleRecords.find(
          (r) => r.userId.toString() === u._id.toString(),
        );
        let phone = u.phone;
        if (phone) {
          try { phone = decryptPhone(phone); } catch {}
        }
        return {
          _id: u._id,
          firstName: u.firstName,
          lastName: u.lastName,
          email: u.email,
          phone,
          location: u.location,
          isAvailable: u.isAvailable,
          distanceKm: hasGeo ? Math.round(u.distanceKm * 10) / 10 : null,  // ← جديد
          bloodType: record?.bloodType,
          bloodEligible: record?.bloodEligible,
          nextBloodEligibleDate: record?.nextBloodEligibleDate,
        };
      });

    res.json({
      requestedBloodType: bloodType || "All",
      compatibleDonorTypes: bloodType ? getBloodReceiveFrom(bloodType) : [],
      geoFiltered: hasGeo,
      count: matchedDonors.length,
      donors: matchedDonors,
    });
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};

// @desc    Assign a matched donor to a request
// @route   PATCH /api/hospitals/requests/:type/:id/assign-donor
exports.assignDonor = async (req, res) => {
  try {
    const { type, id } = req.params;
    const { donorId } = req.body;

    if (!donorId)
      return res.status(400).json({ message: "donorId is required" });

    const donor = await User.findById(donorId);
    if (!donor) return res.status(404).json({ message: "Donor not found" });

    let request;
    if (type === "donation") {
      request = await DonationRequest.findByIdAndUpdate(
        id,
        { donorId, status: "Matched", reviewedBy: req.hospital._id },
        { new: true },
      );
    } else if (type === "receive") {
      request = await ReceiveRequest.findByIdAndUpdate(
        id,
        { reviewedBy: req.hospital._id, status: "Matched" },
        { new: true },
      );
    } else {
      return res.status(400).json({ message: "Invalid type" });
    }

    if (!request) return res.status(404).json({ message: "Request not found" });

    // Notify the donor
    await Notification.create({
      userId: donorId,
      objective: `You have been matched as a blood donor by ${req.hospital.name}. Please confirm your availability.`,
      requestId: request._id,
    });
    await pushToUser(donorId, "You've Been Matched! 🩸", `${req.hospital.name} has matched you as a blood donor. Please confirm your availability.`, { requestId: request._id.toString() });

    // Notify the requester (if different from donor)
    if (request.userId && request.userId.toString() !== donorId.toString()) {
      await Notification.create({
        userId: request.userId,
        objective: `A donor has been matched to your blood request by ${req.hospital.name}.`,
        requestId: request._id,
      });
      await pushToUser(request.userId, "Donor Found! 🎉", `${req.hospital.name} has matched a donor to your blood request.`, { requestId: request._id.toString() });
    }

    res.json({
      request,
      assignedDonor: {
        _id: donor._id,
        firstName: donor.firstName,
        lastName: donor.lastName,
      },
    });
  } catch (error) {
    res.status(400).json({ message: error.message });
  }
};

// ─────────────────────────────────────────────────────────────────────────────
// DONOR AVAILABILITY
// ─────────────────────────────────────────────────────────────────────────────

// @desc    Set donor availability (hospital marks donor unavailable after donation)
// @route   PATCH /api/hospitals/users/:userId/availability
exports.setUserAvailability = async (req, res) => {
  try {
    const { userId } = req.params;
    const { isAvailable } = req.body;

    if (isAvailable === undefined) {
      return res
        .status(400)
        .json({ message: "isAvailable (boolean) is required" });
    }

    const user = await User.findByIdAndUpdate(
      userId,
      { isAvailable },
      { new: true },
    ).select("-password");

    if (!user) return res.status(404).json({ message: "User not found" });

    // Notify the donor
    const statusLabel = isAvailable ? "available" : "temporarily unavailable";
    await Notification.create({
      userId,
      objective: `Your donor status has been updated to "${statusLabel}" by ${req.hospital.name}.`,
    });
    await pushToUser(userId, "Donor Status Updated", `Your status has been set to "${statusLabel}" by ${req.hospital.name}.`, {});

    res.json({ message: `Donor marked as ${statusLabel}`, user });
  } catch (error) {
    res.status(400).json({ message: error.message });
  }
};

// ─────────────────────────────────────────────────────────────────────────────
// APPOINTMENTS
// ─────────────────────────────────────────────────────────────────────────────

// @desc    Schedule Appointment
// @route   POST /api/hospitals/schedule-appointment
exports.scheduleAppointment = async (req, res) => {
  try {
    const { userId, date, notes, donationType, volume, blockchainTxHash, blockIndex } = req.body;

    // 1. Create the appointment in DB (Main Task)
    const newAppointment = await Appointment.create({
      userId,
      date,
      notes,
      donationType,
      ...(volume && { volume }),
      ...(blockchainTxHash && { blockchainTxHash }),
      ...(blockIndex !== undefined && { blockIndex }),
      status: "Scheduled",
      scheduledBy: req.hospital._id,
    });

    // 2. Offload notifications to RabbitMQ (Background Tasks)
    
    // Notify the Donor
    await rabbitMQ.sendToQueue(rabbitMQ.queues.NOTIFICATIONS, {
      userId,
      title: "New Appointment Scheduled 📅",
      message: `An appointment has been scheduled for you on ${new Date(date).toDateString()} by ${req.hospital.name}.`,
      appointmentId: newAppointment._id,
      type: "APPOINTMENT_SCHEDULED"
    });

    const donorUser = await User.findById(userId);
    if (donorUser && donorUser.email) {
      const appDate = new Date(newAppointment.date);
      // Generate a reschedule token so the donor can reschedule from the email
      const ReminderService = require('../services/reminder.service');
      const rescheduleToken = ReminderService.generateRescheduleToken(newAppointment._id);
      const rescheduleLink = `${process.env.FRONTEND_URL || 'https://medbridgee.vercel.app'}/reschedule/${rescheduleToken}`;

      await NotificationService.sendEmail(
        donorUser.email,
        "Your Appointment is Confirmed! 🩸 - MedBridge",
        "appointmentConfirmation",
        {
          name: donorUser.firstName,
          hospitalName: req.hospital.name,
          appointmentDate: formatEgyptDate(newAppointment.date),
          appointmentTime: formatEgyptTime(newAppointment.date),
          hospitalAddress: req.hospital.address,
          rescheduleLink,
          frontendUrl: process.env.FRONTEND_URL || "https://medbridgee.vercel.app"
        }
      );
    }

    // Notify the Hospital staff
    await rabbitMQ.sendToQueue(rabbitMQ.queues.NOTIFICATIONS, {
      hospitalId: req.hospital._id,
      title: "Appointment Confirmed",
      message: `New appointment scheduled for donor on ${new Date(date).toDateString()}.`,
      appointmentId: newAppointment._id,
      type: "HOSPITAL_APPOINTMENT_ALERT"
    });

    // 3. Respond immediately
    res.status(201).json(newAppointment);

  } catch (error) {
    console.error("❌ Error scheduling appointment:", error.message);
    res.status(400).json({ message: error.message });
  }
};

// @desc    Mark appointment as completed (donation confirmed)
// @route   PATCH /api/hospitals/appointments/:id/complete
// @body    { donationType: "blood" | "plasma" }  (defaults to appointment's donationType)
/**
 * Completes a scheduled appointment, records data to the blockchain,
 * and offloads downstream tasks (Inventory, Eligibility, Notifications) to RabbitMQ.
 * * @param {Object} req - Express request object
 * @param {Object} res - Express response object
 */
/**
 * Completes a donor appointment with full business logic.
 * Includes: Eligibility validation, Blockchain recording, User status updates, 
 * and RabbitMQ orchestration for downstream system sync.
 */
exports.completeAppointment = async (req, res) => {
  try {
    const { id } = req.params;
    const hospital = req.hospital;

    // 1. Fetch appointment and verify ownership
    const appointment = await Appointment.findOne({
      _id: id,
      scheduledBy: hospital._id,
    });

    if (!appointment) {
      return res.status(404).json({ 
        status: "fail", 
        message: "Appointment not found or unauthorized access" 
      });
    }

    // Determine requested donationType
    const donationType = req.body.donationType || appointment.donationType || "blood";

    // ─────────────────────────────────────────────────────────────────────────────
    // CASE C: FAILED MATCHED DONATION (Donor Checkup Failed)
    // Trigger: donationType sent is "none", appointment belongs to a donor for a match
    // ─────────────────────────────────────────────────────────────────────────────
    if (donationType === "none" && appointment.receiveRequestId && appointment.donationType !== "none") {
      appointment.status = "Cancelled";
      appointment.donationType = "none";
      await appointment.save();

      // Reset the Receive Request back to the pool
      const receiveReq = await ReceiveRequest.findById(appointment.receiveRequestId);
      if (receiveReq) {
        receiveReq.status = "Approved"; // Back to approved pool
        receiveReq.donorId = null;
        receiveReq.matchedDonationRequest = null;
        await receiveReq.save();

        // Cancel the patient's appointment since this specific donor fell through
        if (receiveReq.userId) {
          await Appointment.findOneAndUpdate(
            { receiveRequestId: receiveReq._id, userId: receiveReq.userId, status: "Scheduled" },
            { status: "Cancelled", notes: "Matched donor was unable to complete the donation. Finding a new match." }
          );

          // Notify the patient
          await Notification.create({
            userId: receiveReq.userId,
            objective: `Unfortunately, the matched donor for your blood request was unable to proceed. The hospital is assigning a new donor.`,
            requestId: receiveReq._id
          });
          await pushToUser(receiveReq.userId, "Match Update", "Your matched donor could not proceed. We are finding a new match for you.", { requestId: receiveReq._id.toString() });
          
          const patientUser = await User.findById(receiveReq.userId);
          if (patientUser && patientUser.email) {
            await NotificationService.sendEmail(patientUser.email, "Update on your Blood Request", "appointmentConfirmation", { // Fallback template
              name: patientUser.firstName,
              hospitalName: hospital.name,
              appointmentDate: "N/A",
              appointmentTime: "N/A",
              hospitalAddress: hospital.address,
              rescheduleLink: process.env.FRONTEND_URL || "https://medbridgee.vercel.app",
              frontendUrl: process.env.FRONTEND_URL || "https://medbridgee.vercel.app"
            });
          }
        }
      }

      // Notify the donor
      await Notification.create({
        userId: appointment.userId,
        objective: `Your appointment at ${hospital.name} was finalized as 'Not Done'. You remain available for future donations.`,
        appointmentId: appointment._id
      });
      await pushToUser(appointment.userId, "Appointment Finalized", `Your appointment at ${hospital.name} was closed. Donation not completed.`, { appointmentId: appointment._id.toString() });

      return res.status(200).json({
        status: "success",
        message: "Appointment finalized as Donation Not Done. Receive request returned to pending pool.",
        data: { appointment }
      });
    }

    // 2.5 General Failed Checkup / Aborted Donation (Inventory Donation)
    if (donationType === "none" && appointment.donationType !== "none") {
      appointment.status = "Cancelled";
      appointment.donationType = "none";
      await appointment.save();

      // Notify the donor
      await Notification.create({
        userId: appointment.userId,
        objective: `Your appointment at ${hospital.name} was finalized, but donation was not completed. You remain available.`,
        appointmentId: appointment._id
      });
      await pushToUser(appointment.userId, "Appointment Finalized", `Your appointment at ${hospital.name} was closed. Donation not completed.`, { appointmentId: appointment._id.toString() });

      return res.status(200).json({
        status: "success",
        message: "Appointment finalized as Donation Not Done. Donor remains available.",
        data: { appointment }
      });
    }

    // ─────────────────────────────────────────────────────────────────────────────
    // CASE A: TRANSFUSION FROM INVENTORY (Patient Receiving Blood)
    // Trigger: Original appointment donationType is "none"
    // ─────────────────────────────────────────────────────────────────────────────
    if (appointment.donationType === "none" && appointment.receiveRequestId) {
      // Sub-case: Hospital marked it as "not done" (patient could not receive transfusion)
      if (req.body.abort === true) {
        appointment.status = "Cancelled";
        appointment.notes = (appointment.notes || "") + " | Transfusion was not completed.";
        await appointment.save();

        await Notification.create({
          userId: appointment.userId,
          objective: `Your transfusion appointment at ${hospital.name} was marked as not completed. Please contact the hospital for further assistance.`,
          appointmentId: appointment._id
        });
        await pushToUser(appointment.userId, "Transfusion Update", `Your transfusion appointment at ${hospital.name} was not completed. Please contact them.`, { appointmentId: appointment._id.toString() });

        return res.status(200).json({
          status: "success",
          message: "Transfusion appointment marked as not completed.",
          data: { appointment }
        });
      }

      const receiveReq = await ReceiveRequest.findById(appointment.receiveRequestId);
      if (!receiveReq) return res.status(404).json({ status: "fail", message: "Linked receive request not found" });

      if (receiveReq.donorId) {
         return res.status(400).json({ 
           status: "fail", 
           message: "This is a matched donation. Please mark the DONOR'S appointment as completed to finalize the transfusion for both users." 
         });
      }

      appointment.status = "Completed";
      await appointment.save();

      const { bloodType } = receiveReq;

      // Deduct inventory
      try {
        await BloodInventory.findOneAndUpdate(
          { hospitalId: hospital._id, bloodType },
          { $inc: { availableBags: -1 }, $set: { lastUpdate: Date.now() } },
          { new: true }
        );
      } catch (invErr) {
        console.error(`[completeAppointment] ❌ Inventory deduction failed:`, invErr.message);
      }

      await rabbitMQ.sendToQueue(rabbitMQ.queues.INVENTORY, {
        hospitalId: hospital._id, bloodType, action: "REMOVE", quantity: 1,
      });

      receiveReq.status = "Completed";
      await receiveReq.save();
      
      // Email Patient
      const patientUser = await User.findById(appointment.userId);
      if (patientUser && patientUser.email) {
        await NotificationService.sendEmail(patientUser.email, "Transfusion Completed", "appointmentConfirmation", {
          name: patientUser.firstName,
          hospitalName: hospital.name,
          appointmentDate: "Today",
          appointmentTime: "Now",
          hospitalAddress: hospital.address,
          rescheduleLink: process.env.FRONTEND_URL || "https://medbridgee.vercel.app",
          frontendUrl: process.env.FRONTEND_URL || "https://medbridgee.vercel.app"
        });
      }

      return res.status(200).json({
        status: "success",
        message: "Transfusion appointment completed. Inventory deducted.",
        data: { appointment, receiveRequest: receiveReq }
      });
    }

    // ─────────────────────────────────────────────────────────────────────────────
    // CASE B: DIRECT MATCHED DONATION & CASE D: INVENTORY DONATION
    // (Both are Donor Appointments where donationType is "blood" or "plasma")
    // ─────────────────────────────────────────────────────────────────────────────
    const record = await MedicalRecord.findOne({ userId: appointment.userId });

    // 3. Strict Eligibility Validation
    if (record) {
      if (donationType === "blood" && !record.bloodEligible) {
        return res.status(400).json({ status: "fail", message: "Donor is not eligible for blood donation" });
      }
      if (donationType === "plasma" && !record.plasmaEligible) {
        return res.status(400).json({ status: "fail", message: "Donor is not eligible for plasma donation" });
      }
    }

    // 4. Blockchain Recording
    let blockchainTxHash = null;
    let blockIndex = null;
    try {
      const donor = await User.findById(appointment.userId).select("firstName lastName").lean();
      const blockchainResult = await blockchainService.recordDonation({
        userId: appointment.userId,
        hospitalId: hospital._id,
        date: appointment.date,
        donationType,
        appointmentId: appointment._id,
        donorName: donor ? `${donor.firstName} ${donor.lastName}` : "Unknown",
        hospitalName: hospital.name,
      });
      blockchainTxHash = blockchainResult.txHash;
      blockIndex = blockchainResult.blockIndex;
    } catch (blockchainError) {
      console.error("[Blockchain] recording failed, proceeding to save locally:", blockchainError.message);
    }

    // 5. Update Appointment Status & Blockchain Info
    appointment.status = "Completed";
    appointment.donationType = donationType;
    if (blockchainTxHash) appointment.blockchainTxHash = blockchainTxHash;
    if (blockIndex !== null) appointment.blockIndex = blockIndex;
    await appointment.save();

    // 6. Direct User Availability Update
    const userUpdates = { lastDonationDate: new Date() };
    if (donationType === "blood") {
      userUpdates.isAvailable = false; 
    }
    await User.findByIdAndUpdate(appointment.userId, userUpdates);

    // 7. Medical Record Logic
    if (record) {
      if (donationType === "plasma") {
        await record.recordPlasmaDonation();
      } else {
        await record.recordBloodDonation();
      }
    }

    // ─────────────────────────────────────────────────────────────────────────────
    // Differentiate between Case B and Case D for Inventory & Completing Patient
    // ─────────────────────────────────────────────────────────────────────────────
    if (appointment.receiveRequestId) {
      // CASE B: Direct Matched Donation (Donor -> Patient)
      // DO NOT touch inventory.
      const receiveReq = await ReceiveRequest.findById(appointment.receiveRequestId);
      if (receiveReq) {
        receiveReq.status = "Completed";
        await receiveReq.save();
        
        // Auto-complete the patient's appointment
        if (receiveReq.userId) {
          await Appointment.findOneAndUpdate(
            { receiveRequestId: receiveReq._id, userId: receiveReq.userId, status: "Scheduled" },
            { status: "Completed", notes: "Transfusion completed via matched donor." }
          );

          // Email Patient
          const patientUser = await User.findById(receiveReq.userId);
          if (patientUser && patientUser.email) {
            await NotificationService.sendEmail(patientUser.email, "Transfusion Completed", "appointmentConfirmation", {
              name: patientUser.firstName,
              hospitalName: hospital.name,
              appointmentDate: "Today",
              appointmentTime: "Now",
              hospitalAddress: hospital.address,
              rescheduleLink: process.env.FRONTEND_URL || "https://medbridgee.vercel.app",
              frontendUrl: process.env.FRONTEND_URL || "https://medbridgee.vercel.app"
            });
          }
        }
      }
    } else {
      // CASE D: Standard Donation to Inventory
      // Direct Inventory Update — synchronous, no queue dependency.
      if (record && record.bloodType && record.bloodType !== "unknown") {
        try {
          await BloodInventory.findOneAndUpdate(
            { hospitalId: hospital._id, bloodType: record.bloodType },
            { $inc: { availableBags: 1 }, $set: { lastUpdate: Date.now() } },
            { new: true, upsert: true }
          );
        } catch (inventoryErr) {}
      }
    }

    // 8. Background Orchestration via RabbitMQ
    await rabbitMQ.sendToQueue(rabbitMQ.queues.APPOINTMENTS, {
      appointmentId: appointment._id,
      action: 'COMPLETED',
      metadata: {
        bloodType: record?.bloodType || "unknown",
        donationType: donationType,
        userId: appointment.userId,
        hospitalName: hospital.name
      }
    });

    // Email Donor
    const donorUser = await User.findById(appointment.userId);
    if (donorUser && donorUser.email) {
      await NotificationService.sendEmail(donorUser.email, "Thank You for Your Donation!", "appointmentConfirmation", {
        name: donorUser.firstName,
        hospitalName: hospital.name,
        appointmentDate: "Today",
        appointmentTime: "Now",
        hospitalAddress: hospital.address,
        rescheduleLink: process.env.FRONTEND_URL || "https://medbridgee.vercel.app",
        frontendUrl: process.env.FRONTEND_URL || "https://medbridgee.vercel.app"
      });
    }

    // 9. Final Response
    return res.status(200).json({
      status: "success",
      message: "Appointment completed successfully.",
      data: {
        appointment,
        blockchain: { txHash: blockchainTxHash, blockIndex }
      }
    });

  } catch (error) {
    console.error("❌ Critical Error in completeAppointment:", error.message);
    return res.status(500).json({ 
      status: "error", 
      message: error.message 
    });
  }
};
// @desc    Reschedule appointment
// @route   PATCH /api/hospitals/appointments/:id/reschedule
exports.rescheduleAppointment = async (req, res) => {
  try {
    const { date } = req.body;
    if (!date) return res.status(400).json({ message: "New date is required" });

    const appointment = await Appointment.findOneAndUpdate(
      { _id: req.params.id, scheduledBy: req.hospital._id },
      { date, status: "Scheduled" },
      { new: true },
    );
    if (!appointment)
      return res.status(404).json({ message: "Appointment not found" });

    await Notification.create({
      userId: appointment.userId,
      objective: `Your appointment has been rescheduled to ${new Date(date).toDateString()} by ${req.hospital.name}.`,
      appointmentId: appointment._id,
    });
    await pushToUser(appointment.userId, "Appointment Rescheduled 📅", `Your appointment has been moved to ${new Date(date).toDateString()} by ${req.hospital.name}.`, { appointmentId: appointment._id.toString() });

    res.json(appointment);
  } catch (error) {
    res.status(400).json({ message: error.message });
  }
};

// @desc    Cancel appointment
// @route   PATCH /api/hospitals/appointments/:id/cancel
exports.cancelAppointment = async (req, res) => {
  try {
    const appointment = await Appointment.findOne({
      _id: req.params.id,
      scheduledBy: req.hospital._id,
    });

    if (!appointment)
      return res.status(404).json({ message: "Appointment not found" });

    if (!appointment.donationType) {
      appointment.donationType = "blood"; // Default for legacy data
    }
    appointment.status = "Cancelled";
    await appointment.save();

    await Notification.create({
      userId: appointment.userId,
      objective: `Your appointment on ${new Date(appointment.date).toDateString()} has been cancelled by ${req.hospital.name}.`,
      appointmentId: appointment._id,
    });
    await pushToUser(appointment.userId, "Appointment Cancelled ❌", `Your appointment on ${new Date(appointment.date).toDateString()} has been cancelled by ${req.hospital.name}.`, { appointmentId: appointment._id.toString() });

    res.json(appointment);
  } catch (error) {
    res.status(400).json({ message: error.message });
  }
};

// ─────────────────────────────────────────────────────────────────────────────
// DONATION HISTORY
// ─────────────────────────────────────────────────────────────────────────────

// @desc    Get all appointments for this hospital
// @route   GET /api/hospitals/appointments
exports.getHospitalAppointments = async (req, res) => {
  try {
    const appointments = await Appointment.find({
      scheduledBy: req.hospital._id,
    })
      .populate("userId", "firstName lastName email phone bloodType dateOfBirth")
      .populate({
        path: "receiveRequestId",
        populate: [
          { path: "userId", select: "firstName lastName email phone bloodType dateOfBirth" },
          { path: "donorId", select: "firstName lastName email phone bloodType dateOfBirth" }
        ]
      })
      .sort({ date: -1 })
      .lean();

    let decrypted = appointments.map((apt) => {
      if (apt.userId && apt.userId.phone) {
        try {
          apt.userId.phone = decryptPhone(apt.userId.phone);
        } catch (e) {
          // Keep encrypted if decryption fails
        }
      }
      if (apt.receiveRequestId) {
        if (apt.receiveRequestId.userId && apt.receiveRequestId.userId.phone) {
          try { apt.receiveRequestId.userId.phone = decryptPhone(apt.receiveRequestId.userId.phone); } catch (e) {}
        }
        if (apt.receiveRequestId.donorId && apt.receiveRequestId.donorId.phone) {
          try { apt.receiveRequestId.donorId.phone = decryptPhone(apt.receiveRequestId.donorId.phone); } catch (e) {}
        }
      }
      return apt;
    });

    // Filter out patient's separate appointment if it's a matched donation
    decrypted = decrypted.filter(apt => {
      if (apt.donationType === "none" && apt.receiveRequestId && apt.receiveRequestId.donorId) {
        return false;
      }
      return true;
    });

    // Enrich with blood type from MedicalRecord (User.bloodType may be empty)
    const userIds = decrypted.map((apt) => apt.userId?._id).filter(Boolean);
    const medRecords = await MedicalRecord.find({ userId: { $in: userIds } })
      .select("userId bloodType bloodEligible nextBloodEligibleDate")
      .lean();
    const recordMap = {};
    medRecords.forEach((r) => { recordMap[r.userId.toString()] = r; });

    const enriched = decrypted.map((apt) => {
      if (apt.userId?._id) {
        const rec = recordMap[apt.userId._id.toString()];
        if (rec) {
          apt.userId.bloodType = apt.userId.bloodType || rec.bloodType;
          apt.userId.bloodEligible = rec.bloodEligible;
          apt.userId.nextBloodEligibleDate = rec.nextBloodEligibleDate;
        }
      }
      return apt;
    });

    res.json(enriched);
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};

// @desc    Get completed donation history for this hospital
// @route   GET /api/hospitals/donations/history
// @query   ?bloodType=A+  &from=2025-01-01  &to=2025-12-31
exports.getDonationHistory = async (req, res) => {
  try {
    const { bloodType, from, to } = req.query;

    const appointmentFilter = {
      scheduledBy: req.hospital._id,
      status: "Completed",
    };

    if (from || to) {
      appointmentFilter.date = {};
      if (from) appointmentFilter.date.$gte = new Date(from);
      if (to) appointmentFilter.date.$lte = new Date(to);
    }

    const appointments = await Appointment.find(appointmentFilter)
      .populate("userId", "firstName lastName email phone")
      .sort({ date: -1 })
      .lean();

    // Optionally filter by blood type via medical records
    let result = appointments;
    if (bloodType) {
      const userIds = appointments.map((a) => a.userId?._id || a.userId);
      const records = await MedicalRecord.find({
        userId: { $in: userIds },
        bloodType,
      }).select("userId bloodType");

      const matchingUserIds = new Set(records.map((r) => r.userId.toString()));
      result = appointments.filter((a) => {
        const uid = (a.userId?._id || a.userId).toString();
        return matchingUserIds.has(uid);
      });
    }

    const decryptedHistory = result.map((apt) => {
      if (apt.userId && apt.userId.phone) {
        try {
          apt.userId.phone = decryptPhone(apt.userId.phone);
        } catch (e) {}
      }
      return apt;
    });

    res.json({ count: decryptedHistory.length, history: decryptedHistory });
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};

// ─────────────────────────────────────────────────────────────────────────────
// BLOOD INVENTORY
// ─────────────────────────────────────────────────────────────────────────────

// @desc    Add a blood inventory entry
// @route   POST /api/hospitals/inventory
exports.addInventory = async (req, res) => {
  try {
    const entry = await BloodInventory.create({
      ...req.body,
      hospitalId: req.hospital._id,
    });
    res.status(201).json(entry);
  } catch (error) {
    res.status(400).json({ message: error.message });
  }
};

// @desc    Get own blood inventory
// @route   GET /api/hospitals/inventory
exports.getInventory = async (req, res) => {
  try {
    const inventory = await BloodInventory.find({
      hospitalId: req.hospital._id,
    });
    res.json(inventory);
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};

// @desc    Trigger donor alert for low stock inventory item
// @route   POST /api/hospitals/inventory/:id/alert
exports.triggerInventoryAlert = async (req, res) => {
  try {
    const entry = await BloodInventory.findOne({
      _id: req.params.id,
      hospitalId: req.hospital._id,
    });
    if (!entry) return res.status(404).json({ message: "Inventory entry not found" });

    const BroadcastService = require("../services/broadcast.service");

    // Build a synthetic receive request to broadcast to nearby donors
    const hospital = await Hospital.findById(req.hospital._id);
    const syntheticRequest = {
      _id: entry._id,
      bloodType: entry.bloodType,
      isUrgent: true,
      location: hospital.location,
      hospitalId: req.hospital._id,
    };

    const result = await BroadcastService.broadcastUrgentRequest(syntheticRequest);

    res.json({
      message: `Donor alert triggered for ${entry.bloodType} blood type`,
      bloodType: entry.bloodType,
      currentBags: entry.availableBags,
      threshold: entry.lowStockThreshold,
      broadcastResult: result,
    });
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};


exports.updateInventory = async (req, res) => {
  try {
    const entry = await BloodInventory.findOneAndUpdate(
      { _id: req.params.id, hospitalId: req.hospital._id },
      { ...req.body, lastUpdate: Date.now() },
      { new: true, runValidators: true },
    );
    if (!entry)
      return res.status(404).json({ message: "Inventory entry not found" });

    // Process inventory update for low stock alerts
    try {
      const alertResult = await InventoryService.processInventoryUpdate(entry);
      console.log(`[HospitalController] Inventory update processed for ${entry.bloodType}:`, alertResult);
    } catch (alertError) {
      console.error(`[HospitalController] Error processing inventory alerts:`, alertError);
      // Don't fail the main update if alert processing fails
    }

    res.json(entry);
  } catch (error) {
    res.status(400).json({ message: error.message });
  }
};

// ─────────────────────────────────────────────────────────────────────────────
// NOTIFICATIONS
// ─────────────────────────────────────────────────────────────────────────────

// @desc    Get hospital notifications
// @route   GET /api/hospitals/notifications
exports.getHospitalNotifications = async (req, res) => {
  try {
    const notifications = await Notification.find({
      hospitalId: req.hospital._id,
    })
      .populate("appointmentId")
      .populate("alertId")
      .sort({ createdAt: -1 });
    res.json(notifications);
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};

// @desc    Mark a hospital notification as read
// @route   PATCH /api/hospitals/notifications/:id/read
exports.markHospitalNotifRead = async (req, res) => {
  try {
    const notification = await Notification.findOne({
      _id: req.params.id,
      hospitalId: req.hospital._id,
    });
    if (!notification)
      return res.status(404).json({ message: "Notification not found" });
    await notification.markRead();
    res.json(notification);
  } catch (error) {
    res.status(400).json({ message: error.message });
  }
};

// ─────────────────────────────────────────────────────────────────────────────
// EMERGENCY ALERT
// ─────────────────────────────────────────────────────────────────────────────

// @desc    Send Emergency Alert — broadcasts to all nearby users
// @route   POST /api/hospitals/send-alert
exports.sendAlert = async (req, res) => {
  try {
    const { requiredBags, location, bloodType, radiusKm = 20 } = req.body;

    // 1. Create the emergency alert record in the database
    const newAlert = await EmergencyAlert.create({
      hospitalId: req.hospital._id,
      requiredBags,
      location: location ? { ...location, type: "Point" } : undefined,
      bloodType,
      radiusKm,
    });

    // 2. Find nearby users using Geospatial query
    let userQuery = { role: "User" };
    if (location?.coordinates) {
      userQuery.location = {
        $near: {
          $geometry: { type: "Point", coordinates: location.coordinates },
          $maxDistance: radiusKm * 1000,
        },
      };
    }

    // We only need the ID and FCM Token to pass to the worker
    const nearbyUsers = await User.find(userQuery).select("_id fcmToken");

    // 3. Offload the heavy notification work to RabbitMQ
    if (nearbyUsers.length > 0) {
      await rabbitMQ.sendToQueue(rabbitMQ.queues.EMERGENCY_NOTIFICATIONS, {
        users: nearbyUsers.map((u) => ({ id: u._id, token: u.fcmToken })),
        hospitalName: req.hospital.name,
        bloodType: bloodType,
        alertId: newAlert._id
      });

      console.log(`🚀 [Controller] Emergency task queued for ${nearbyUsers.length} users.`);
    }

    // 4. Respond immediately to the hospital
    res.status(201).json({
      status: "success",
      message: "Emergency alert initiated. Notifications are being sent in the background.",
      alert: newAlert,
      notifiedUsersCount: nearbyUsers.length,
    });

  } catch (error) {
    console.error("❌ Error in sendAlert Controller:", error.message);
    res.status(400).json({ status: "fail", message: error.message });
  }
};
// ─────────────────────────────────────────────────────────────────────────────
// DASHBOARD STATS
// ─────────────────────────────────────────────────────────────────────────────

// @desc    Get dashboard statistics for this hospital
// @route   GET /api/hospitals/dashboard-stats
exports.getDashboardStats = async (req, res) => {
  try {
    const hospitalId = req.hospital._id;

    const [
      totalDonationRequests,
      pendingDonationRequests,
      totalReceiveRequests,
      pendingReceiveRequests,
      urgentReceiveRequests,
      completedAppointments,
      scheduledAppointments,
      lowInventory,
      unreadNotifications,
    ] = await Promise.all([
      DonationRequest.countDocuments({ reviewedBy: hospitalId }),
      DonationRequest.countDocuments({
        reviewedBy: hospitalId,
        status: "Pending",
      }),
      ReceiveRequest.countDocuments({ 
        $or: [{ reviewedBy: hospitalId }, { hospitalId: hospitalId }] 
      }),
      ReceiveRequest.countDocuments({
        $or: [{ reviewedBy: hospitalId }, { hospitalId: hospitalId }],
        status: "Pending",
      }),
      ReceiveRequest.countDocuments({
        $or: [{ reviewedBy: hospitalId }, { hospitalId: hospitalId }],
        isUrgent: true,
        status: { $in: ["Pending", "Matched"] },
      }),
      Appointment.countDocuments({
        scheduledBy: hospitalId,
        status: "Completed",
      }),
      Appointment.countDocuments({
        scheduledBy: hospitalId,
        status: "Scheduled",
      }),
      BloodInventory.find({
        hospitalId,
        $expr: { $lt: ["$availableBags", "$requiredBags"] },
      }).select("bloodType availableBags requiredBags"),
      Notification.countDocuments({ hospitalId, isRead: false }),
    ]);

    res.json({
      requests: {
        donation: {
          total: totalDonationRequests,
          pending: pendingDonationRequests,
        },
        receive: {
          total: totalReceiveRequests,
          pending: pendingReceiveRequests,
          urgent: urgentReceiveRequests,
        },
      },
      appointments: {
        completed: completedAppointments,
        scheduled: scheduledAppointments,
      },
      inventory: {
        lowStockItems: lowInventory,
        lowStockCount: lowInventory.length,
      },
      notifications: {
        unread: unreadNotifications,
      },
    });
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};

// ─────────────────────────────────────────────────────────────────────────────
// REPORTS
// ─────────────────────────────────────────────────────────────────────────────

// @desc    Generate Inventory Report
// @route   GET /api/hospitals/inventory-report
exports.generateInventoryReport = async (req, res) => {
  try {
    const inventory = await BloodInventory.find({
      hospitalId: req.hospital._id,
    });

    const summary = inventory.map((item) => ({
      bloodType: item.bloodType,
      availableBags: item.availableBags,
      requiredBags: item.requiredBags,
      status:
        item.availableBags >= item.requiredBags ? "Sufficient" : "Low Stock",
    }));

    const report = await Report.create({
      content: JSON.stringify({
        hospitalName: req.hospital.name,
        generatedAt: new Date().toISOString(),
        totalBloodTypes: inventory.length,
        lowStockCount: summary.filter((i) => i.status === "Low Stock").length,
        inventory: summary,
      }),
      type: "Inventory",
      hospitalId: req.hospital._id,
    });

    // Return parsed content for easy frontend consumption
    res.json({
      ...report.toObject(),
      content: JSON.parse(report.content),
    });
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};

// ─────────────────────────────────────────────────────────────────────────────
// HOSPITAL RECEIVE REQUEST (on behalf of patient)
// ─────────────────────────────────────────────────────────────────────────────

// @desc    Hospital submits a receive request on behalf of a patient
// @route   POST /api/hospital/receive-request
exports.submitReceiveRequestForPatient = async (req, res) => {
  try {
    const { bloodType, isUrgent, location, patientName, patientPhone, notes } = req.body;

    const newRequest = await ReceiveRequest.create({
      bloodType,
      isUrgent: isUrgent || false,
      location,
      notes,
      patientName,
      patientPhone,
      hospitalId: req.hospital._id,
      status: 'Pending',
    });

    // Record on blockchain
    const { txHash, blockIndex } = await blockchainService.recordReceiveRequest(newRequest);
    newRequest.blockchainTxHash = txHash;
    newRequest.blockIndex = blockIndex;
    await newRequest.save();

    // ── Broadcast notifications based on urgency ────────────────────────────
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
        console.error("[submitReceiveRequestForPatient] Broadcast failed:", broadcastError.message);
        // Don't fail the request creation if broadcast fails
      }
    }

    res.status(201).json(newRequest);
  } catch (error) {
    res.status(400).json({ message: error.message });
  }
};


// ─────────────────────────────────────────────────────────────────────────────
// DONOR TO RECEIVE REQUEST MATCHING
// ─────────────────────────────────────────────────────────────────────────────

// @desc    Get eligible receive requests for a specific donor
// @route   GET /api/hospital/donor/:donorId/eligible-requests

exports.getEligibleRequestsForDonor = async (req, res) => {
  try {
    const { donorId } = req.params;
    const cacheKey = `eligible_requests:${donorId}`;

    const cachedData = await redis.get(cacheKey);
    if (cachedData) {
      console.log(`🚀 Redis: Returning cached requests for donor ${donorId}`);
      return res.status(200).json(JSON.parse(cachedData));
    }

    console.log(`🐢 MongoDB: Fetching fresh data for donor ${donorId}`);

    const donorUser = await User.findById(donorId).select("location");
    const medicalRecord = await MedicalRecord.findOne({ userId: donorId });
    if (!medicalRecord) {
      return res.status(404).json({ message: "Donor medical record not found" });
    }

    const donorBloodType = medicalRecord.bloodType;
    const { getBloodDonateTo } = require("../utils/compatibility");
    const compatibleBloodTypes = getBloodDonateTo(donorBloodType);

    const hasGeo = donorUser?.location?.coordinates?.length === 2;

    let raw;
    if (hasGeo) {
      // Geo-sorted: nearest request to the donor first, urgent requests prioritized
      const geoResults = await ReceiveRequest.aggregate([
        {
          $geoNear: {
            near: donorUser.location,
            distanceField: "distanceMeters",
            spherical: true,
            query: {
              status: "Pending",
              bloodType: { $in: compatibleBloodTypes },
            },
          },
        },
        { $sort: { isUrgent: -1, distanceMeters: 1 } },
      ]);

      // Re-populate since aggregate doesn't run Mongoose populate
      raw = await ReceiveRequest.populate(geoResults, [
        { path: "userId", select: "firstName lastName email phone" },
        { path: "hospitalId", select: "name" },
      ]);
    } else {
      raw = await ReceiveRequest.find({
        status: "Pending",
        bloodType: { $in: compatibleBloodTypes },
      })
        .populate("userId", "firstName lastName email phone")
        .populate("hospitalId", "name")
        .sort({ isUrgent: -1, createdAt: -1 })
        .lean();
    }

    const eligibleRequests = raw.map(r => {
      const obj = r.toObject ? r.toObject() : r;
      if (obj.userId?.phone) {
        try { obj.userId.phone = decryptPhone(obj.userId.phone); }
        catch { obj.userId.phone = "N/A"; }
      }
      if (hasGeo && obj.distanceMeters != null) {
        obj.distanceKm = Math.round((obj.distanceMeters / 1000) * 10) / 10;  // ← جديد
      }
      return obj;
    });

    const finalResponse = {
      donorBloodType,
      compatibleBloodTypes,
      geoFiltered: hasGeo,           
      count: eligibleRequests.length,
      requests: eligibleRequests,
      source: "database"
    };

    await redis.set(cacheKey, JSON.stringify(finalResponse), "EX", 120);

    res.json(finalResponse);

  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};
// @desc    Assign donor to receive request and schedule appointment
// @route   POST /api/hospital/assign-donor-to-request
exports.assignDonorToReceiveRequest = async (req, res) => {
  try {
    const { donorId, requestId, appointmentDate, notes } = req.body;

    if (!donorId || !requestId || !appointmentDate) {
      return res.status(400).json({ 
        message: "donorId, requestId, and appointmentDate are required" 
      });
    }

    // Find the receive request
    const request = await ReceiveRequest.findById(requestId)
      .populate("userId", "firstName lastName email");
    
    if (!request) {
      return res.status(404).json({ message: "Receive request not found" });
    }

    if (request.status !== "Pending") {
      return res.status(400).json({ 
        message: `Request already ${request.status}. Cannot assign donor.` 
      });
    }

    // Find the donor
    const donor = await User.findById(donorId);
    if (!donor) {
      return res.status(404).json({ message: "Donor not found" });
    }

    // Verify donor is eligible
    const donorRecord = await MedicalRecord.findOne({ userId: donorId });
    if (!donorRecord || !donorRecord.bloodEligible) {
      return res.status(400).json({ 
        message: "Donor is not eligible to donate at this time" 
      });
    }

    // Verify blood type compatibility
    const { getBloodDonateTo } = require("../utils/compatibility");
    const compatibleTypes = getBloodDonateTo(donorRecord.bloodType);
    if (!compatibleTypes.includes(request.bloodType)) {
      return res.status(400).json({ 
        message: `Donor blood type ${donorRecord.bloodType} is not compatible with requested ${request.bloodType}` 
      });
    }

    // Update request status to Matched
    request.status = "Matched";
    request.reviewedBy = req.hospital._id;
    await request.save();

    // Create appointment for the donor
    const donorAppointment = await Appointment.create({
      userId: donorId,
      date: appointmentDate,
      notes: notes || `Blood donation for ${request.bloodType} receive request`,
      status: "Scheduled",
      scheduledBy: req.hospital._id,
      donationType: "blood",
      receiveRequestId: request._id
    });

    // Create appointment for the patient (requester) if exists
    let patientAppointment = null;
    if (request.userId) {
      patientAppointment = await Appointment.create({
        userId: request.userId._id,
        date: appointmentDate,
        notes: notes || `Blood transfusion appointment - ${request.bloodType} from matched donor`,
        status: "Scheduled",
        scheduledBy: req.hospital._id,
        donationType: "none",
        receiveRequestId: request._id
      });
    }

    // 1. Notify the donor via RabbitMQ
    await rabbitMQ.sendToQueue(rabbitMQ.queues.NOTIFICATIONS, {
        userId: donorId,
        title: "Match Found! 🩸",
        message: `You have been matched to donate ${request.bloodType} blood. Appointment scheduled for ${new Date(appointmentDate).toDateString()} at ${req.hospital.name}.`,
        type: "DONATION_MATCH",
        data: { 
            appointmentId: donorAppointment._id,
            requestId: request._id 
        }
    });

    // 2. Notify the patient (requester) via RabbitMQ
    if (request.userId && patientAppointment) {
        await rabbitMQ.sendToQueue(rabbitMQ.queues.NOTIFICATIONS, {
            userId: request.userId._id,
            title: "Donor Matched! 🎉",
            message: `A donor has been matched for your ${request.bloodType} blood request! Appointment scheduled for ${new Date(appointmentDate).toDateString()}.`,
            type: "PATIENT_MATCH",
            data: { 
                requestId: request._id,
                appointmentId: patientAppointment._id 
            }
        });
    }

    // 3. Notify the hospital via RabbitMQ
    await rabbitMQ.sendToQueue(rabbitMQ.queues.NOTIFICATIONS, {
        hospitalId: req.hospital._id, 
        title: "Match Assigned 🏥",
        message: `Donor ${donor.firstName} ${donor.lastName} assigned to receive request. Appointment scheduled for ${new Date(appointmentDate).toDateString()}.`,
        type: "HOSPITAL_UPDATE",
        data: { appointmentId: donorAppointment._id }
    }); 

    // 4. Send Confirmation Emails
    // Donor Email
    if (donor.email) {
      const ReminderService = require('../services/reminder.service');
      const rescheduleToken = ReminderService.generateRescheduleToken(donorAppointment._id);
      const rescheduleLink = `${process.env.FRONTEND_URL || 'https://medbridgee.vercel.app'}/reschedule/${rescheduleToken}`;

      await NotificationService.sendEmail(
        donor.email,
        "Donor Match Confirmed! 🩸 - MedBridge",
        "appointmentConfirmation",
        {
          name: donor.firstName,
          hospitalName: req.hospital.name,
          appointmentDate: formatEgyptDate(appointmentDate),
          appointmentTime: formatEgyptTime(appointmentDate),
          hospitalAddress: req.hospital.address,
          rescheduleLink,
          frontendUrl: process.env.FRONTEND_URL || "https://medbridgee.vercel.app"
        }
      );
    }

    // Patient Email
    if (request.userId && request.userId.email) {
      await NotificationService.sendEmail(
        request.userId.email,
        "Donor Found & Appointment Scheduled! 🎉 - MedBridge",
        "donorAssigned",
        {
          name: request.userId.firstName,
          hospitalName: req.hospital.name,
          appointmentDate: formatEgyptDate(appointmentDate),
          appointmentTime: formatEgyptTime(appointmentDate),
          hospitalAddress: req.hospital.address,
          bloodType: request.bloodType,
          donorName: `${donor.firstName} ${donor.lastName}`,
          donorBloodType: donor.bloodType,
          rescheduleLink: `${process.env.FRONTEND_URL || 'https://medbridgee.vercel.app'}/dashboard`,
          frontendUrl: process.env.FRONTEND_URL || "https://medbridgee.vercel.app"
        }
      );
    }

    res.status(201).json({
      message: "Donor assigned and appointments scheduled successfully",
      request,
      donorAppointment,
      patientAppointment,
      donor: {
        _id: donor._id,
        firstName: donor.firstName,
        lastName: donor.lastName,
        email: donor.email,
      },
    });
  } catch (error) {
    res.status(400).json({ message: error.message });
  }
};
// @desc    Find eligible receive requests for a donation request (matching patient)
// @route   GET /api/hospitals/donation/:id/eligible-patients
exports.getEligiblePatientsForDonation = async (req, res) => {
  try {
    const { id } = req.params;
    const donation = await DonationRequest.findById(id);
    if (!donation) return res.status(404).json({ message: "Donation request not found" });

    // Spec check: Who can receive this donor's blood?
    const { getBloodDonateTo } = require("../utils/compatibility");
    const compatibleTypes = getBloodDonateTo(donation.bloodType);
    
    // Find receive requests that can receive this blood type
    const requests = await ReceiveRequest.find({
      status: "Pending",
      bloodType: { $in: compatibleTypes }
    }).populate("userId", "firstName lastName email phone");

    res.json({ 
      donationBloodType: donation.bloodType, 
      compatibleTypes, 
      count: requests.length, 
      requests 
    });
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};


// ─────────────────────────────────────────────────────────────────────────────
// RESCHEDULE REVIEW
// ─────────────────────────────────────────────────────────────────────────────

/**
 * @desc  Get all pending reschedule requests for hospital
 * @route GET /api/hospitals/reschedule-requests
 * @access Protected (Hospital)
 */
exports.getPendingReschedules = async (req, res) => {
  try {
    const appointments = await Appointment.find({
      scheduledBy: req.hospital._id,
      rescheduleStatus: "pending_review",
    })
      .populate("userId", "firstName lastName email phone")
      .sort({ updatedAt: -1 });

    res.json({
      success: true,
      count: appointments.length,
      appointments,
    });
  } catch (error) {
    console.error("[Hospital] getPendingReschedules error:", error);
    res.status(500).json({ success: false, message: error.message });
  }
};

/**
 * @desc  Accept reschedule request
 * @route POST /api/hospitals/reschedule-requests/:appointmentId/accept
 * @access Protected (Hospital)
 */
exports.acceptReschedule = async (req, res) => {
  try {
    const { appointmentId } = req.params;

    const appointment = await Appointment.findOne({
      _id: appointmentId,
      scheduledBy: req.hospital._id,
      rescheduleStatus: "pending_review",
    })
      .populate("userId", "firstName lastName email fcmToken")
      .populate("scheduledBy", "name address phone");

    if (!appointment) {
      return res.status(404).json({
        success: false,
        message: "Reschedule request not found or already processed",
      });
    }

    // Apply the reschedule
    appointment.date = appointment.requestedDate;
    appointment.rescheduleStatus = "accepted";
    appointment.status = "Scheduled";
    appointment.remindersSent = { twentyFourHour: false, twoHour: false };
    appointment.lastDailyReminderDate = null;
    await appointment.save();

    const user = appointment.userId;
    const hospital = appointment.scheduledBy;

    // Send confirmation email to user
    if (user?.email) {
      try {
        const ReminderService = require("../services/reminder.service");
        const rescheduleToken = ReminderService.generateRescheduleToken(appointment._id);
        const rescheduleLink = `${process.env.FRONTEND_URL || "https://medbridgee.vercel.app"}/reschedule/${rescheduleToken}`;

        await NotificationService.sendEmail(
          user.email,
          `Reschedule Approved - ${formatEgyptDate(appointment.date)}`,
          "rescheduleConfirmed",
          {
            firstName: user.firstName,
            hospitalName: hospital?.name || "the hospital",
            appointmentDate: formatEgyptDate(appointment.date),
            appointmentTime: formatEgyptTime(appointment.date),
            hospitalAddress: hospital?.address || "",
            rescheduleLink,
            preparationTips: ReminderService.getPreparationTips(),
            itemsToBring: ReminderService.getItemsToBring(),
          }
        );
      } catch (emailError) {
        console.error("[Hospital] Reschedule confirmation email failed:", emailError.message);
      }
    }

    // In-app notification to user
    if (user?._id) {
      await Notification.create({
        userId: user._id,
        objective: `Your reschedule request has been approved! Your new appointment is on ${new Date(appointment.date).toDateString()} at ${hospital?.name || "the hospital"}.`,
        appointmentId: appointment._id,
        type: "reschedule_approved",
      });

      // Push notification to user
      if (user.fcmToken) {
        await NotificationService.sendPushNotification(
          user.fcmToken,
          "Reschedule Approved ✅",
          `Your appointment has been moved to ${new Date(appointment.date).toDateString()} at ${hospital?.name || "the hospital"}.`,
          { appointmentId: appointment._id.toString(), type: "reschedule_approved" }
        ).catch(err => console.error("[Hospital] FCM push to user failed:", err.message));
      }
    }

    // In-app notification back to hospital confirming action
    await Notification.create({
      hospitalId: req.hospital._id,
      objective: `You accepted the reschedule request from ${user?.firstName} ${user?.lastName}. New date: ${new Date(appointment.date).toDateString()}.`,
      appointmentId: appointment._id,
      type: "reschedule_accepted",
    });

    res.json({
      success: true,
      message: "Reschedule request accepted successfully",
      appointment,
    });
  } catch (error) {
    console.error("[Hospital] acceptReschedule error:", error);
    res.status(500).json({ success: false, message: error.message });
  }
};

/**
 * @desc  Propose alternative reschedule date
 * @route POST /api/hospitals/reschedule-requests/:appointmentId/propose
 * @access Protected (Hospital)
 */
exports.proposeReschedule = async (req, res) => {
  try {
    const { appointmentId } = req.params;
    const { proposedDate } = req.body;

    if (!proposedDate) {
      return res.status(400).json({
        success: false,
        message: "proposedDate is required",
      });
    }

    const parsedDate = new Date(proposedDate);
    if (isNaN(parsedDate.getTime()) || parsedDate <= new Date()) {
      return res.status(400).json({
        success: false,
        message: "Proposed date must be valid and in the future",
      });
    }

    const appointment = await Appointment.findOne({
      _id: appointmentId,
      scheduledBy: req.hospital._id,
      rescheduleStatus: "pending_review",
    })
      .populate("userId", "firstName lastName email fcmToken")
      .populate("scheduledBy", "name address phone");

    if (!appointment) {
      return res.status(404).json({
        success: false,
        message: "Reschedule request not found or already processed",
      });
    }

    // Store hospital's proposed date
    appointment.hospitalProposedDate = parsedDate;
    appointment.rescheduleStatus = "hospital_proposed";
    await appointment.save();

    const user = appointment.userId;
    const hospital = appointment.scheduledBy;

    // Send email with hospital's proposed date
    if (user?.email) {
      try {
        await NotificationService.sendEmail(
          user.email,
          `Alternative Date Proposed - ${formatEgyptDate(parsedDate)}`,
          "rescheduleProposed",
          {
            firstName: user.firstName,
            hospitalName: hospital?.name || "the hospital",
            requestedDate: formatEgyptDate(appointment.requestedDate),
            requestedTime: formatEgyptTime(appointment.requestedDate),
            proposedDate: formatEgyptDate(parsedDate),
            proposedTime: formatEgyptTime(parsedDate),
            hospitalAddress: hospital?.address || "",
            hospitalPhone: hospital?.phone || "",
            contactLink: `${process.env.FRONTEND_URL || "https://medbridgee.vercel.app"}/dashboard`,
            frontendUrl: process.env.FRONTEND_URL || "https://medbridgee.vercel.app",
          }
        );
      } catch (emailError) {
        console.error("[Hospital] Reschedule proposal email failed:", emailError.message);
      }
    }

    // In-app notification to user
    if (user?._id) {
      await Notification.create({
        userId: user._id,
        objective: `${hospital?.name || "The hospital"} has proposed an alternative date: ${new Date(parsedDate).toDateString()}. Please contact them to confirm.`,
        appointmentId: appointment._id,
        type: "reschedule_proposed",
      });

      // Push notification to user
      if (user.fcmToken) {
        await NotificationService.sendPushNotification(
          user.fcmToken,
          "New Date Proposed 📅",
          `${hospital?.name || "The hospital"} proposed ${new Date(parsedDate).toDateString()} as an alternative. Check your email for details.`,
          { appointmentId: appointment._id.toString(), type: "reschedule_proposed" }
        ).catch(err => console.error("[Hospital] FCM push to user failed:", err.message));
      }
    }

    // In-app notification back to hospital confirming action
    await Notification.create({
      hospitalId: req.hospital._id,
      objective: `You proposed ${new Date(parsedDate).toDateString()} as an alternative date for ${user?.firstName} ${user?.lastName}. Awaiting their confirmation.`,
      appointmentId: appointment._id,
      type: "reschedule_proposed",
    });

    res.json({
      success: true,
      message: "Alternative date proposed successfully",
      appointment,
    });
  } catch (error) {
    console.error("[Hospital] proposeReschedule error:", error);
    res.status(500).json({ success: false, message: error.message });
  }
};
