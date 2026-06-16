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
      .populate("scheduledBy", "name address");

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

    // Store original date and update
    const originalDate = appointment.date;
    appointment.originalDate = originalDate;
    appointment.date = parsedDate;
    appointment.rescheduleCount += 1;
    appointment.status = "Scheduled";
    // Reset reminder flags so new reminders will be sent
    appointment.remindersSent = { twentyFourHour: false, twoHour: false };
    await appointment.save();

    const user = appointment.userId;
    const hospital = appointment.scheduledBy;

    // Send confirmation email to donor
    if (user?.email) {
      try {
        const formattedNewDate = parsedDate.toLocaleDateString("en-US", {
          weekday: "long", year: "numeric", month: "long", day: "numeric", timeZone: "Africa/Cairo"
        });
        const formattedNewTime = parsedDate.toLocaleTimeString("en-US", {
          hour: "numeric", minute: "2-digit", hour12: true, timeZone: "Africa/Cairo"
        });

        await NotificationService.sendEmailWithPreferences(
          user._id,
          user.email,
          `Appointment Rescheduled - ${formattedNewDate}`,
          "appointmentReminder",
          {
            firstName: user.firstName,
            appointmentDate: formattedNewDate,
            appointmentTime: formattedNewTime,
            hospitalName: hospital?.name || "the hospital",
            hospitalAddress: hospital?.address || "",
            rescheduleLink: "#",
            preparationTips: ReminderService.getPreparationTips(),
            itemsToBring: ReminderService.getItemsToBring(),
          }
        );
      } catch (emailError) {
        console.error("[RescheduleController] Confirmation email failed:", emailError.message);
      }
    }

    // Notify hospital
    if (hospital?._id) {
      await Notification.create({
        hospitalId: hospital._id,
        objective: `Appointment rescheduled by donor from ${new Date(originalDate).toDateString()} to ${parsedDate.toDateString()}.`,
        appointmentId: appointment._id,
      });
    }

    // In-app notification for donor
    if (user?._id) {
      await Notification.create({
        userId: user._id,
        objective: `Your appointment has been rescheduled to ${parsedDate.toDateString()} at ${hospital?.name || "the hospital"}.`,
        appointmentId: appointment._id,
        type: "reminder",
      });
    }

    res.json({
      success: true,
      message: "Appointment rescheduled successfully",
      appointment: {
        _id: appointment._id,
        newDate: appointment.date,
        originalDate,
        hospital: { name: hospital?.name, address: hospital?.address },
      },
    });
  } catch (error) {
    console.error("[RescheduleController] rescheduleAppointment error:", error);
    res.status(500).json({ success: false, error: { message: error.message } });
  }
};
