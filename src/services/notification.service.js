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
        Buffer.from(process.env.FIREBASE_SERVICE_ACCOUNT_BASE64, 'base64').toString('utf8')
      );
      admin.initializeApp({
        credential: admin.credential.cert(serviceAccount),
      });
      console.log("Firebase Admin SDK initialized from environment variable.");
    } else {
      // Fallback to file (local development)
      try {
        const serviceAccount = require("../config/firebase-service-account.json");
        admin.initializeApp({
          credential: admin.credential.cert(serviceAccount),
        });
        console.log("Firebase Admin SDK initialized from file.");
      } catch (fileError) {
        console.warn("Firebase service account file not found. Push notifications will not work.");
        console.warn("To enable push notifications, add FIREBASE_SERVICE_ACCOUNT_BASE64 environment variable.");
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
      const filePath = path.join(__dirname, `../views/emails/${templateName}.html`);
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
      const transporter = nodemailer.createTransport({
        host: "sandbox.smtp.mailtrap.io",
        port: 587,
        secure: false,
        auth: {
          user: process.env.MAILTRAP_USER,
          pass: process.env.MAILTRAP_PASS,
        },
      });

      const html = this.generateEmailTemplate(templateName, replacements);

      const mailOptions = {
        from: '"MedBack Support" <support@medback.com>',
        to,
        subject,
        html,
      };

      const info = await transporter.sendMail(mailOptions);
      console.log("Email sent successfully:", info.messageId);
      return info;
    } catch (error) {
      console.error("Error in sendEmail service:", error);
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
      console.warn("Firebase not initialized. Skipping multicast push notification.");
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
      console.log(`Multicast sent. Success: ${response.successCount}, Failure: ${response.failureCount}`);
      return response;
    } catch (error) {
      console.error("Error sending multicast push notification:", error);
      return null;
    }
  }
}

module.exports = NotificationService;