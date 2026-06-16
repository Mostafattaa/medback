const jwt = require("jsonwebtoken");
const Appointment = require("../models/appointment.model");
const User = require("../models/user.model");
const Hospital = require("../models/hospital.model");
const NotificationService = require("./notification.service");
const sendEmail = require("../utils/email");

class ReminderService {
  /**
   * Find appointments that need 24-hour reminders
   * @returns {Promise<Array>} Appointments needing 24h reminders
   */
  static async find24HourReminders() {
    try {
      // Calculate time window: 24 hours from now (±15 minutes for job frequency)
      const now = new Date();
      const twentyFourHoursFromNow = new Date(now.getTime() + 24 * 60 * 60 * 1000);
      const windowStart = new Date(twentyFourHoursFromNow.getTime() - 15 * 60 * 1000); // 15 min before
      const windowEnd = new Date(twentyFourHoursFromNow.getTime() + 15 * 60 * 1000); // 15 min after

      const appointments = await Appointment.find({
        date: {
          $gte: windowStart,
          $lte: windowEnd
        },
        status: "Scheduled",
        "remindersSent.twentyFourHour": false
      })
      .populate("userId", "firstName lastName email fcmToken notificationPreferences")
      .populate("scheduledBy", "name address")
      .lean();

      return appointments;
    } catch (error) {
      console.error("Error finding 24-hour reminders:", error);
      throw error;
    }
  }

  /**
   * Find appointments that need 2-hour reminders
   * @returns {Promise<Array>} Appointments needing 2h reminders
   */
  static async find2HourReminders() {
    try {
      // Calculate time window: 2 hours from now (±15 minutes for job frequency)
      const now = new Date();
      const twoHoursFromNow = new Date(now.getTime() + 2 * 60 * 60 * 1000);
      const windowStart = new Date(twoHoursFromNow.getTime() - 15 * 60 * 1000); // 15 min before
      const windowEnd = new Date(twoHoursFromNow.getTime() + 15 * 60 * 1000); // 15 min after

      const appointments = await Appointment.find({
        date: {
          $gte: windowStart,
          $lte: windowEnd
        },
        status: "Scheduled",
        "remindersSent.twoHour": false
      })
      .populate("userId", "firstName lastName email fcmToken notificationPreferences")
      .populate("scheduledBy", "name address")
      .lean();

      return appointments;
    } catch (error) {
      console.error("Error finding 2-hour reminders:", error);
      throw error;
    }
  }

  /**
   * Send 24-hour reminder (email + push notification)
   * @param {Object} appointment - Appointment object with populated user and hospital
   */
  static async send24HourReminder(appointment) {
    try {
      const user = appointment.userId;
      const hospital = appointment.scheduledBy;

      if (!user || !hospital) {
        console.error("Missing user or hospital data for appointment:", appointment._id);
        return;
      }

      // Generate reschedule token
      const rescheduleToken = this.generateRescheduleToken(appointment._id);
      const rescheduleLink = `${process.env.FRONTEND_URL || 'http://localhost:3000'}/reschedule/${rescheduleToken}`;

      // Format appointment date and time in Egypt Timezone
      const appointmentDate = new Date(appointment.date);
      const formattedDate = appointmentDate.toLocaleDateString('en-US', {
        weekday: 'long',
        year: 'numeric',
        month: 'long',
        day: 'numeric',
        timeZone: 'Africa/Cairo'
      });
      const formattedTime = appointmentDate.toLocaleTimeString('en-US', {
        hour: 'numeric',
        minute: '2-digit',
        hour12: true,
        timeZone: 'Africa/Cairo'
      });

      // Send email reminder using preference-aware method
      if (user.email) {
        try {
          const emailSent = await NotificationService.sendEmailWithPreferences(
            user._id,
            user.email,
            `Appointment Reminder - Tomorrow at ${formattedTime}`,
            "appointmentReminder",
            {
              firstName: user.firstName,
              appointmentDate: formattedDate,
              appointmentTime: formattedTime,
              hospitalName: hospital.name,
              hospitalAddress: hospital.address,
              rescheduleLink: rescheduleLink,
              timeLeft: "24",
              timeLeftUnit: "hours until your appointment",
              preparationTips: this.getPreparationTips(),
              itemsToBring: this.getItemsToBring()
            }
          );
          
          if (emailSent) {
            console.log(`24h reminder email sent to ${user.email}`);
          }
        } catch (emailError) {
          console.error(`Failed to send 24h reminder email to ${user.email}:`, emailError);
        }
      }

      // Send push notification using preference-aware method
      if (user.fcmToken) {
        try {
          const pushSent = await NotificationService.sendPushWithPreferences(
            user._id,
            user.fcmToken,
            "Appointment Reminder",
            `Your donation appointment at ${hospital.name} is tomorrow at ${formattedTime}`,
            {
              type: "appointment_reminder",
              appointmentId: appointment._id.toString(),
              hospitalName: hospital.name,
              appointmentTime: formattedTime
            }
          );
          
          if (pushSent) {
            console.log(`24h reminder push notification sent to user ${user._id}`);
          }
        } catch (pushError) {
          console.error(`Failed to send 24h reminder push to user ${user._id}:`, pushError);
        }
      }

      // Update reminder sent flag
      await Appointment.findByIdAndUpdate(appointment._id, {
        "remindersSent.twentyFourHour": true
      });

      console.log(`24h reminder processed for appointment ${appointment._id}`);
    } catch (error) {
      console.error("Error sending 24-hour reminder:", error);
      throw error;
    }
  }

  /**
   * Send 2-hour reminder (push notification only)
   * @param {Object} appointment - Appointment object with populated user and hospital
   */
  static async send2HourReminder(appointment) {
    try {
      const user = appointment.userId;
      const hospital = appointment.scheduledBy;

      if (!user || !hospital) {
        console.error("Missing user or hospital data for appointment:", appointment._id);
        return;
      }

      if (!user.fcmToken) {
        console.log(`Skipping 2h reminder for user ${user._id} - no FCM token`);
        await Appointment.findByIdAndUpdate(appointment._id, {
          "remindersSent.twoHour": true
        });
        return;
      }

      // Format appointment time in Egypt Timezone
      const appointmentDate = new Date(appointment.date);
      const formattedTime = appointmentDate.toLocaleTimeString('en-US', {
        hour: 'numeric',
        minute: '2-digit',
        hour12: true,
        timeZone: 'Africa/Cairo'
      });

      // Send push notification using preference-aware method
      try {
        const pushSent = await NotificationService.sendPushWithPreferences(
          user._id,
          user.fcmToken,
          "Appointment in 2 Hours",
          `Your donation appointment at ${hospital.name} is in 2 hours. See you soon!`,
          {
            type: "appointment_reminder_2h",
            appointmentId: appointment._id.toString(),
            hospitalName: hospital.name,
            appointmentTime: formattedTime
          }
        );
        
        if (pushSent) {
          console.log(`2h reminder push notification sent to user ${user._id}`);
        } else {
          console.log(`Skipping 2h reminder for user ${user._id} - push disabled or no FCM token`);
        }
      } catch (pushError) {
        console.error(`Failed to send 2h reminder push to user ${user._id}:`, pushError);
      }

      // Update reminder sent flag
      await Appointment.findByIdAndUpdate(appointment._id, {
        "remindersSent.twoHour": true
      });

      console.log(`2h reminder processed for appointment ${appointment._id}`);
    } catch (error) {
      console.error("Error sending 2-hour reminder:", error);
      throw error;
    }
  }

  /**
   * Generate JWT token for appointment rescheduling
   * @param {String} appointmentId - MongoDB ObjectId of the appointment
   * @returns {String} JWT token valid for 48 hours
   */
  static generateRescheduleToken(appointmentId) {
    try {
      const payload = {
        appointmentId: appointmentId.toString(),
        type: "reschedule",
        iat: Math.floor(Date.now() / 1000)
      };

      return jwt.sign(payload, process.env.JWT_SECRET, {
        expiresIn: "48h"
      });
    } catch (error) {
      console.error("Error generating reschedule token:", error);
      throw error;
    }
  }

  /**
   * Validate reschedule token and return appointment ID
   * @param {String} token - JWT token to validate
   * @returns {Object} { valid: boolean, appointmentId?: string, error?: string }
   */
  static validateRescheduleToken(token) {
    try {
      const decoded = jwt.verify(token, process.env.JWT_SECRET);
      
      if (decoded.type !== "reschedule") {
        return { valid: false, error: "Invalid token type" };
      }

      return { 
        valid: true, 
        appointmentId: decoded.appointmentId 
      };
    } catch (error) {
      if (error.name === "TokenExpiredError") {
        return { valid: false, error: "Token has expired" };
      } else if (error.name === "JsonWebTokenError") {
        return { valid: false, error: "Invalid token" };
      } else {
        console.error("Error validating reschedule token:", error);
        return { valid: false, error: "Token validation failed" };
      }
    }
  }

  /**
   * Find appointments needing daily countdown reminders (7 days before down to 2 days before)
   * Sends once per day — safe for UTC (Vercel/MongoDB).
   * @returns {Promise<Array>} Appointments needing a daily reminder today
   */
  static async findDailyReminders() {
    try {
      const now = new Date();
      // Look for appointments happening between 2 and 7 days from now
      const minDate = new Date(now.getTime() + 2 * 24 * 60 * 60 * 1000);
      const maxDate = new Date(now.getTime() + 7 * 24 * 60 * 60 * 1000);

      // UTC midnight of today — avoids local timezone issues on Vercel
      const todayUTCMidnight = new Date(Date.UTC(
        now.getUTCFullYear(),
        now.getUTCMonth(),
        now.getUTCDate(),
        0, 0, 0, 0
      ));

      const appointments = await Appointment.find({
        date: { $gte: minDate, $lte: maxDate },
        status: "Scheduled",
        // Only send if no reminder sent today (UTC-based)
        $or: [
          { lastDailyReminderDate: null },
          { lastDailyReminderDate: { $exists: false } },
          { lastDailyReminderDate: { $lt: todayUTCMidnight } }
        ]
      })
      .populate("userId", "firstName lastName email fcmToken notificationPreferences")
      .populate("scheduledBy", "name address")
      .lean();

      return appointments;
    } catch (error) {
      console.error("Error finding daily reminders:", error);
      throw error;
    }
  }

  /**
   * Send a daily countdown reminder email
   * @param {Object} appointment - Appointment object with populated user and hospital
   */
  static async sendDailyReminder(appointment) {
    try {
      const user = appointment.userId;
      const hospital = appointment.scheduledBy;

      if (!user || !hospital || !user.email) {
        console.log(`[ReminderService] Skipping daily reminder — missing user/hospital/email for appointment ${appointment._id}`);
        return;
      }

      const rescheduleToken = this.generateRescheduleToken(appointment._id);
      const rescheduleLink = `${process.env.FRONTEND_URL || 'http://localhost:3000'}/reschedule/${rescheduleToken}`;

      const appointmentDate = new Date(appointment.date);
      const now = new Date();
      const msLeft = appointmentDate - now;
      const daysLeft = Math.ceil(msLeft / (1000 * 60 * 60 * 24));

      const formattedDate = appointmentDate.toLocaleDateString('en-US', {
        weekday: 'long', year: 'numeric', month: 'long', day: 'numeric', timeZone: 'Africa/Cairo'
      });
      const formattedTime = appointmentDate.toLocaleTimeString('en-US', {
        hour: 'numeric', minute: '2-digit', hour12: true, timeZone: 'Africa/Cairo'
      });

      try {
        const emailSent = await NotificationService.sendEmailWithPreferences(
          user._id,
          user.email,
          `${daysLeft} Day${daysLeft !== 1 ? 's' : ''} Until Your Donation at ${hospital.name}`,
          "appointmentReminder",
          {
            firstName: user.firstName,
            appointmentDate: formattedDate,
            appointmentTime: formattedTime,
            hospitalName: hospital.name,
            hospitalAddress: hospital.address,
            rescheduleLink,
            timeLeft: daysLeft.toString(),
            timeLeftUnit: `day${daysLeft !== 1 ? 's' : ''} until your appointment`,
          }
        );

        if (emailSent) {
          console.log(`[ReminderService] Daily reminder (${daysLeft} days) sent to ${user.email}`);
        }
      } catch (emailError) {
        console.error(`[ReminderService] Failed to send daily reminder to ${user.email}:`, emailError);
      }

      // Update lastDailyReminderDate to today so we don't resend today
      await Appointment.findByIdAndUpdate(appointment._id, {
        lastDailyReminderDate: new Date()
      });

      console.log(`[ReminderService] Daily reminder processed for appointment ${appointment._id} (${daysLeft} days left)`);
    } catch (error) {
      console.error("Error sending daily reminder:", error);
      throw error;
    }
  }

  /**
   * Get preparation tips for email template
   * @returns {String} HTML formatted preparation tips
   */
  static getPreparationTips() {
    const tips = [
      "Drink at least 500 ml of water before donation",
      "Eat iron-rich foods in the 24 hours before donation (beans, red meat, spinach)",
      "Get at least 7 hours of sleep the night before",
      "Avoid fatty foods and alcohol on the day of donation"
    ];
    return tips.map(tip => `<li>${tip}</li>`).join("");
  }

  /**
   * Get items to bring for email template
   * @returns {String} HTML formatted items list
   */
  static getItemsToBring() {
    const items = [
      "Valid National ID or Passport",
      "Comfortable clothing with sleeves that roll up easily",
      "List of any current medications",
      "A light snack and water for after the donation"
    ];
    return items.map(item => `<li>${item}</li>`).join("");
  }
}

module.exports = ReminderService;