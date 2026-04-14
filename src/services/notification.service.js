const fs = require("fs");
const path = require("path");
const nodemailer = require("nodemailer");
const admin = require("firebase-admin");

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
