const fs = require("fs");
const path = require("path");
const nodemailer = require("nodemailer");
const admin = require("firebase-admin");
const Notification = require("../models/notification.model");
const User = require("../models/user.model");

// Initialize Firebase Admin SDK
try {
  if (!admin.apps.length) {
    // Try to load from environment variable first (Vercel)
    if (process.env.FIREBASE_SERVICE_ACCOUNT_BASE64) {
      const serviceAccount = JSON.parse(
        Buffer.from(
          process.env.FIREBASE_SERVICE_ACCOUNT_BASE64,
          "base64",
        ).toString("utf8"),
      );
      admin.initializeApp({
        credential: admin.credential.cert(serviceAccount),
      });
      console.log("Firebase Admin SDK initialized from environment variable.");
    } else {
      // Safe fallback for local development
      const localPath = path.join(
        __dirname,
        "../config/firebase-service-account.json",
      );
      if (fs.existsSync(localPath)) {
        try {
          const serviceAccount = JSON.parse(fs.readFileSync(localPath, "utf8"));
          admin.initializeApp({
            credential: admin.credential.cert(serviceAccount),
          });
          console.log("Firebase Admin SDK initialized from local file.");
        } catch (err) {
          console.warn("Failed to parse local Firebase JSON:", err.message);
        }
      } else {
        console.warn(
          "Firebase credentials missing. Push notifications will not be available. (For production, set FIREBASE_SERVICE_ACCOUNT_BASE64)",
        );
      }
    }
  }
} catch (error) {
  console.error("Firebase Admin SDK initialization error:", error);
  console.warn("Push notifications will not be available.");
}

class NotificationService {
  /**
   * Check for duplicate notifications within 1-hour window
   * @param {string} userId - User ID
   * @param {string} objective - Notification objective/message
   * @param {string} requestId - Request ID (optional)
   * @returns {Promise<Object|null>} Existing notification if found, null otherwise
   */
  static async checkDuplicateNotification(userId, objective, requestId = null) {
    try {
      const oneHourAgo = new Date(Date.now() - 60 * 60 * 1000); // 1 hour ago
      
      const query = {
        userId,
        objective,
        createdAt: { $gte: oneHourAgo }
      };
      
      // Include requestId in query if provided
      if (requestId) {
        query.requestId = requestId;
      }
      
      const existingNotification = await Notification.findOne(query)
        .sort({ createdAt: -1 })
        .lean();
        
      return existingNotification;
    } catch (error) {
      console.error("Error checking duplicate notification:", error);
      return null;
    }
  }

  /**
   * Check for duplicate urgent broadcast notifications within 6-hour window
   * @param {string} userId - User ID
   * @param {string} requestId - Request ID
   * @returns {Promise<boolean>} True if duplicate exists, false otherwise
   */
  static async checkUrgentBroadcastDuplicate(userId, requestId) {
    try {
      const sixHoursAgo = new Date(Date.now() - 6 * 60 * 60 * 1000); // 6 hours ago
      
      const existingNotification = await Notification.findOne({
        userId,
        requestId,
        type: "urgent",
        createdAt: { $gte: sixHoursAgo }
      }).lean();
      
      return !!existingNotification;
    } catch (error) {
      console.error("Error checking urgent broadcast duplicate:", error);
      return false;
    }
  }

  /**
   * Create in-app notification with deduplication check
   * @param {Object} notificationData - Notification data
   * @returns {Promise<Object|null>} Created notification or null if duplicate
   */
  static async createInAppNotification(notificationData) {
    try {
      const { userId, objective, requestId, type = "general", metadata = {} } = notificationData;
      
      // Check for duplicates within 1-hour window
      const existingNotification = await this.checkDuplicateNotification(userId, objective, requestId);
      
      if (existingNotification && !existingNotification.isRead) {
        console.log("Duplicate notification prevented - existing unread notification found");
        return null;
      }
      
      // Create new notification
      const notification = new Notification({
        userId,
        objective,
        requestId,
        type,
        metadata,
        ...notificationData
      });
      
      await notification.save();
      return notification;
    } catch (error) {
      console.error("Error creating in-app notification:", error);
      throw error;
    }
  }

  /**
   * Send email notification respecting user preferences
   * @param {string} userId - User ID
   * @param {string} to - Email address
   * @param {string} subject - Email subject
   * @param {string} templateName - Template name
   * @param {Object} replacements - Template replacements
   * @returns {Promise<boolean>} Success status
   */
  static async sendEmailWithPreferences(userId, to, subject, templateName, replacements) {
    try {
      // Get user notification preferences
      const user = await User.findById(userId).select("notificationPreferences").lean();
      
      if (!user) {
        console.error("User not found for email notification:", userId);
        return false;
      }
      
      // Check if email notifications are enabled
      const emailEnabled = user.notificationPreferences?.email !== false;
      
      if (!emailEnabled) {
        console.log("Email notification skipped - user preference disabled");
        return false;
      }
      
      // Send email using existing method
      await this.sendEmail(to, subject, templateName, replacements);
      return true;
    } catch (error) {
      console.error("Error sending email with preferences:", error);
      return false;
    }
  }

  /**
   * Send push notification respecting user preferences
   * @param {string} userId - User ID
   * @param {string} token - FCM token
   * @param {string} title - Notification title
   * @param {string} body - Notification body
   * @param {Object} data - Additional data
   * @returns {Promise<boolean>} Success status
   */
  static async sendPushWithPreferences(userId, token, title, body, data = {}) {
    try {
      // Get user notification preferences
      const user = await User.findById(userId).select("notificationPreferences").lean();
      
      if (!user) {
        console.error("User not found for push notification:", userId);
        return false;
      }
      
      // Check if push notifications are enabled
      const pushEnabled = user.notificationPreferences?.push !== false;
      
      if (!pushEnabled) {
        console.log("Push notification skipped - user preference disabled");
        return false;
      }
      
      // Send push notification using existing method
      const response = await this.sendPushNotification(token, title, body, data);
      return !!response;
    } catch (error) {
      console.error("Error sending push with preferences:", error);
      return false;
    }
  }

  /**
   * Send multicast push notification respecting user preferences
   * @param {Array} userTokenPairs - Array of {userId, token} objects
   * @param {string} title - Notification title
   * @param {string} body - Notification body
   * @param {Object} data - Additional data
   * @returns {Promise<Object>} Response with success/failure counts
   */
  static async sendMulticastPushWithPreferences(userTokenPairs, title, body, data = {}) {
    try {
      // Filter tokens based on user preferences
      const validTokens = [];
      
      for (const { userId, token } of userTokenPairs) {
        if (!token) continue;
        
        const user = await User.findById(userId).select("notificationPreferences").lean();
        if (!user) continue;
        
        const pushEnabled = user.notificationPreferences?.push !== false;
        if (pushEnabled) {
          validTokens.push(token);
        }
      }
      
      if (validTokens.length === 0) {
        console.log("No valid tokens after preference filtering");
        return { successCount: 0, failureCount: 0 };
      }
      
      // Send multicast using existing method
      const response = await this.sendMulticastPushNotification(validTokens, title, body, data);
      return response || { successCount: 0, failureCount: validTokens.length };
    } catch (error) {
      console.error("Error sending multicast push with preferences:", error);
      return { successCount: 0, failureCount: userTokenPairs.length };
    }
  }

  /**
   * Check if user has urgent alerts enabled
   * @param {string} userId - User ID
   * @returns {Promise<boolean>} True if urgent alerts enabled
   */
  static async isUrgentAlertsEnabled(userId) {
    try {
      const user = await User.findById(userId).select("notificationPreferences").lean();
      if (!user) return false;
      
      return user.notificationPreferences?.urgentAlerts !== false;
    } catch (error) {
      console.error("Error checking urgent alerts preference:", error);
      return false;
    }
  }
  static generateEmailTemplate(templateName, replacements) {
    try {
      const filePath = path.join(
        __dirname,
        `../views/emails/${templateName}.html`,
      );
      let html = fs.readFileSync(filePath, "utf8");

      Object.keys(replacements).forEach((key) => {
        const placeholder = `{{${key}}}`;
        html = html.split(placeholder).join(replacements[key]);
      });

      return html;
    } catch (error) {
      console.error("Error generating email template:", error);
      return null;
    }
  }

  static async sendEmail(to, subject, templateName, replacements) {
    try {
      const { sendEmail: unifiedSendEmail } = require("../utils/email");
      return await unifiedSendEmail({
        email: to,
        subject,
        template: templateName,
        data: replacements,
      });
    } catch (error) {
      console.error("Error in sendEmail (via unified utility):", error);
      // Queue for retry
      try {
        const EmailQueue = require("../models/email-queue.model");
        await EmailQueue.create({
          to,
          subject,
          templateName,
          replacements,
          lastError: error.message,
          nextRetry: new Date(Date.now() + 15 * 60 * 1000),
        });
        console.log(`[NotificationService] Email queued for retry: ${to}`);
      } catch (queueError) {
        console.error("[NotificationService] Failed to queue email:", queueError.message);
      }
      throw error;
    }
  }

  //
  static async sendPushNotification(token, title, body, data = {}) {
    if (!token) return;

    // Check if Firebase is initialized
    if (!admin.apps.length) {
      console.warn("Firebase not initialized. Skipping push notification.");
      return null;
    }

    try {
      const message = {
        notification: { title, body },
        data: {
          ...data,
          click_action: "FLUTTER_NOTIFICATION_CLICK",
        },
        token,
      };
      const response = await admin.messaging().send(message);
      console.log("Successfully sent push notification:", response);
      return response;
    } catch (error) {
      console.error("Error sending push notification:", error);
      // Handle invalid FCM token — clear it from the user record
      if (
        error.code === "messaging/invalid-registration-token" ||
        error.code === "messaging/registration-token-not-registered"
      ) {
        console.warn(`[NotificationService] Invalid FCM token detected. Clearing token.`);
        try {
          const User = require("../models/user.model");
          await User.findOneAndUpdate({ fcmToken: token }, { $unset: { fcmToken: "" } });
        } catch (clearError) {
          console.error("[NotificationService] Failed to clear invalid FCM token:", clearError.message);
        }
      }
      return null;
    }
  }

  /**
  
   */
  static async sendMulticastPushNotification(tokens, title, body, data = {}) {
    const validTokens = tokens.filter((t) => t && t.trim() !== "");
    if (validTokens.length === 0) return;

    // Check if Firebase is initialized
    if (!admin.apps.length) {
      console.warn(
        "Firebase not initialized. Skipping multicast push notification.",
      );
      return null;
    }

    try {
      const message = {
        notification: { title, body },
        data: {
          ...data,
          click_action: "FLUTTER_NOTIFICATION_CLICK",
        },
        tokens: validTokens,
      };
      const response = await admin.messaging().sendEachForMulticast(message);
      console.log(
        `Multicast sent. Success: ${response.successCount}, Failure: ${response.failureCount}`,
      );
      return response;
    } catch (error) {
      console.error("Error sending multicast push notification:", error);
      return null;
    }
  }
}

module.exports = NotificationService;
