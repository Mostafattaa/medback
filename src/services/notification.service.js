const fs = require("fs");
const path = require("path");
const nodemailer = require("nodemailer");
const admin = require("firebase-admin");
const serviceAccount = require("../config/firebase-service-account.json");

// Initialize Firebase Admin SDK
try {
  if (!admin.apps.length) {
    admin.initializeApp({
      credential: admin.credential.cert(serviceAccount),
    });
    console.log("Firebase Admin SDK initialized successfully.");
  }
} catch (error) {
  console.error("Firebase Admin SDK initialization error:", error);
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
    }
  }

  /**
  
   */
  static async sendMulticastPushNotification(tokens, title, body, data = {}) {
    const validTokens = tokens.filter((t) => t && t.trim() !== "");
    if (validTokens.length === 0) return;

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
    }
  }
}

module.exports = NotificationService;