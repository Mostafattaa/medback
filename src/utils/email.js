const nodemailer = require('nodemailer');
const fs = require('fs');
const path = require('path');

const sendEmail = async (options) => {
  const transporter = nodemailer.createTransport({
    host: "sandbox.smtp.mailtrap.io",
    port: 587,
    auth: {
      user: process.env.MAILTRAP_USER,
      pass: process.env.MAILTRAP_PASS
    }
  });

  let htmlContent;
  if (options.template) {
   
    const templatePath = path.join(process.cwd(), 'src', 'views', 'emails', `${options.template}.html`);
    
   
    console.log("Looking for email template at:", templatePath);

    try {
      if (fs.existsSync(templatePath)) {
        htmlContent = fs.readFileSync(templatePath, 'utf8');

        if (options.data) {
          Object.keys(options.data).forEach((key) => {
            htmlContent = htmlContent.replace(new RegExp(`{{${key}}}`, 'g'), options.data[key]);
          });
        }
      } else {
        console.error("Template file not found at path:", templatePath);
      }
    } catch (err) {
      console.error("Error reading HTML template:", err.message);
    }
  }

  const mailOptions = {
    from: '"MedBridge System" <no-reply@medbridge.com>',
    to: options.email,
    subject: options.subject,
    text: options.message,
    html: htmlContent
  };

  await transporter.sendMail(mailOptions);
};

module.exports = sendEmail;