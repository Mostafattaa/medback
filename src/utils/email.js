const nodemailer = require("nodemailer");
const fs = require("fs");
const path = require("path");

const sendEmail = async (options) => {
  const transporter = nodemailer.createTransport({
    host: "sandbox.smtp.mailtrap.io",
    port: 2525,
    auth: {
      user: process.env.MAILTRAP_USER,
      pass: process.env.MAILTRAP_PASS,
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

  // 3) خيارات الإيميل
  const mailOptions = {
    from: `"MedBridge Team" <${process.env.EMAIL_USER}>`,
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
