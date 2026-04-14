const nodemailer = require("nodemailer");
const fs = require("fs");
const path = require("path");

const sendEmail = async (options) => {
  const mailUser = process.env.EMAIL_USER;
  const mailPass = process.env.EMAIL_PASS;
  const mailHost = process.env.EMAIL_HOST || "smtp.gmail.com";
  const mailPort = process.env.EMAIL_PORT || 465;

  if (!mailUser || !mailPass) {
    console.error(
      "CRITICAL: Email credentials missing in environment variables!",
    );
    throw new Error("Email service is not configured (missing credentials).");
  }

  const transporter = nodemailer.createTransport({
    host: mailHost,
    port: parseInt(mailPort),
    secure: parseInt(mailPort) === 465, // Use SSL for 465
    auth: {
      user: mailUser,
      pass: mailPass,
    },
  });

  let htmlContent;

  // 2) منطق الـ Template
  if (options.template) {
    const templatePath = path.join(
      process.cwd(),
      "src",
      "views",
      "emails",
      `${options.template}.html`,
    );

    try {
      if (fs.existsSync(templatePath)) {
        htmlContent = fs.readFileSync(templatePath, "utf8");

        if (options.data) {
          Object.keys(options.data).forEach((key) => {
            htmlContent = htmlContent.replace(
              new RegExp(`{{${key}}}`, "g"),
              options.data[key],
            );
          });
        }
      } else {
        console.error("Template file not found at path:", templatePath);
      }
    } catch (err) {
      console.error("Error reading HTML template:", err.message);
    }
  }

  const fromEmail = process.env.EMAIL_USER || "no-reply@medbridge.com";

  // 3) خيارات الإيميل
  const mailOptions = {
    from: `"MedBridge Team" <${fromEmail}>`,
    to: options.email,
    subject: options.subject,
    text: options.message,
    html: htmlContent,
  };

  // 4) الإرسال الفعلي (داخل الدالة)
  console.log("Attempting to send email to:", options.email);
  const info = await transporter.sendMail(mailOptions);
  console.log("Email sent successfully! Message ID:", info.messageId);
};

// التصدير يكون في النهاية خالص
module.exports = sendEmail;
