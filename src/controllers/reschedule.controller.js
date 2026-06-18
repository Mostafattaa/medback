const Appointment = require("../models/appointment.model");
const Hospital = require("../models/hospital.model");
const User = require("../models/user.model");
const Notification = require("../models/notification.model");
const ReminderService = require("../services/reminder.service");
const NotificationService = require("../services/notification.service");

/**
 * @desc  Validate token and return appointment details
 * @route GET /api/reschedule/:token
 * @access Public (token-based)
 */
exports.getRescheduleDetails = async (req, res) => {
  try {
    const { token } = req.params;

    // Validate token
    const tokenResult = ReminderService.validateRescheduleToken(token);
    if (!tokenResult.valid) {
      return res.status(400).json({
        success: false,
        error: { code: "INVALID_TOKEN", message: tokenResult.error },
      });
    }

    const appointment = await Appointment.findById(tokenResult.appointmentId)
      .populate("userId", "firstName lastName email")
      .populate("scheduledBy", "name address phone")
      .lean();

    if (!appointment) {
      return res.status(404).json({
        success: false,
        error: { code: "NOT_FOUND", message: "Appointment not found" },
      });
    }

    if (appointment.status === "Cancelled") {
      return res.status(400).json({
        success: false,
        error: { code: "CANCELLED", message: "This appointment has been cancelled" },
      });
    }

    if (appointment.rescheduleCount >= 1) {
      return res.status(400).json({
        success: false,
        error: {
          code: "RESCHEDULE_LIMIT",
          message: "This appointment has already been rescheduled once. Please contact the hospital directly.",
        },
      });
    }

    res.json({
      success: true,
      appointment: {
        _id: appointment._id,
        date: appointment.date,
        status: appointment.status,
        donationType: appointment.donationType,
        hospital: appointment.scheduledBy,
        rescheduleCount: appointment.rescheduleCount,
        canReschedule: appointment.rescheduleCount < 1,
      },
    });
  } catch (error) {
    console.error("[RescheduleController] getRescheduleDetails error:", error);
    res.status(500).json({ success: false, error: { message: error.message } });
  }
};

/**
 * @desc  Process reschedule request
 * @route POST /api/reschedule/:token
 * @access Public (token-based)
 */
exports.rescheduleAppointment = async (req, res) => {
  try {
    const { token } = req.params;
    const { newDate } = req.body;

    if (!newDate) {
      return res.status(400).json({
        success: false,
        error: { code: "MISSING_DATE", message: "newDate is required" },
      });
    }

    // Validate token
    const tokenResult = ReminderService.validateRescheduleToken(token);
    if (!tokenResult.valid) {
      return res.status(400).json({
        success: false,
        error: { code: "INVALID_TOKEN", message: tokenResult.error },
      });
    }

    // Validate new date is in the future
    const parsedDate = new Date(newDate);
    if (isNaN(parsedDate.getTime()) || parsedDate <= new Date()) {
      return res.status(400).json({
        success: false,
        error: { code: "INVALID_DATE", message: "New date must be in the future" },
      });
    }

    const appointment = await Appointment.findById(tokenResult.appointmentId)
      .populate("userId", "firstName lastName email fcmToken")
      .populate("scheduledBy", "name address email fcmToken");

    if (!appointment) {
      return res.status(404).json({
        success: false,
        error: { code: "NOT_FOUND", message: "Appointment not found" },
      });
    }

    if (appointment.status === "Cancelled") {
      return res.status(400).json({
        success: false,
        error: { code: "CANCELLED", message: "This appointment has been cancelled" },
      });
    }

    // Enforce one reschedule limit
    if (appointment.rescheduleCount >= 1) {
      return res.status(400).json({
        success: false,
        error: {
          code: "RESCHEDULE_LIMIT",
          message: "This appointment has already been rescheduled once. Please contact the hospital directly.",
        },
      });
    }

    // Store original date and set status to pending review (requires hospital approval)
    const originalDate = appointment.date;
    if (!appointment.originalDate) {
      appointment.originalDate = originalDate;
    }
    appointment.requestedDate = parsedDate; // Store user's requested date
    appointment.rescheduleStatus = "pending_review"; // Wait for hospital approval
    appointment.rescheduleCount += 1;
    await appointment.save();

    const user = appointment.userId;
    const hospital = appointment.scheduledBy;

    // Notify hospital about pending reschedule request
    if (hospital?._id) {
      await Notification.create({
        hospitalId: hospital._id,
        objective: `Reschedule request from ${user.firstName} ${user.lastName}: ${new Date(originalDate).toDateString()} → ${parsedDate.toDateString()}. Review pending.`,
        appointmentId: appointment._id,
        type: "reschedule_request",
      });

      // Push notification to hospital
      if (hospital.fcmToken) {
        await NotificationService.sendPushNotification(
          hospital.fcmToken,
          "New Reschedule Request",
          `${user.firstName} ${user.lastName} wants to reschedule from ${new Date(originalDate).toDateString()} to ${parsedDate.toDateString()}`,
          { appointmentId: appointment._id.toString(), type: "reschedule_request" }
        ).catch(err => console.error("[Reschedule] FCM push to hospital failed:", err.message));
      }

      // NOTE: Email to hospital is intentionally skipped — hospital accounts use mock emails.
    }

    // In-app notification for user confirming request was submitted
    if (user?._id) {
      await Notification.create({
        userId: user._id,
        objective: `Your reschedule request for ${parsedDate.toDateString()} has been submitted to ${hospital?.name || "the hospital"}. You will be notified once reviewed.`,
        appointmentId: appointment._id,
        type: "reschedule_pending",
      });

      // Confirmation email to user
      if (user.email) {
        await NotificationService.sendEmail(
          user.email,
          "Reschedule Request Submitted - MedBridge",
          "rescheduleSubmitted",
          {
            firstName: user.firstName,
            hospitalName: hospital?.name || "the hospital",
            originalDate: new Date(originalDate).toDateString(),
            requestedDate: parsedDate.toDateString(),
            dashboardUrl: `${process.env.FRONTEND_URL || "https://medbridgee.vercel.app"}/appointments`,
            frontendUrl: process.env.FRONTEND_URL || "https://medbridgee.vercel.app",
          }
        ).catch(err => console.error("[Reschedule] Confirmation email to user failed:", err.message));
      }
    }

    res.json({
      success: true,
      message: "Reschedule request submitted successfully. Awaiting hospital review.",
      appointment: {
        _id: appointment._id,
        requestedDate: appointment.requestedDate,
        originalDate,
        rescheduleStatus: appointment.rescheduleStatus,
        hospital: { name: hospital?.name, address: hospital?.address },
      },
    });
  } catch (error) {
    console.error("[RescheduleController] rescheduleAppointment error:", error);
    res.status(500).json({ success: false, error: { message: error.message } });
  }
};
