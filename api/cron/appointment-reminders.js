require("dotenv").config();
const connectDB = require("../../src/config/db");
const ReminderService = require("../../src/services/reminder.service");

let isConnected = false;

module.exports = async (req, res) => {
  if (req.method !== "POST") {
    return res.status(405).json({ message: "Method not allowed" });
  }

  // Validate cron secret
  const secret = req.headers["x-cron-secret"];
  if (secret !== process.env.CRON_SECRET) {
    return res.status(401).json({ message: "Unauthorized" });
  }

  // Ensure DB connection
  if (!isConnected) {
    try {
      await connectDB();
      isConnected = true;
    } catch (error) {
      console.error("[CRON] DB connection failed:", error.message);
      return res.status(500).json({ message: "Database connection failed" });
    }
  }

  try {
    const timestamp = new Date().toISOString();
    console.log(`[CRON] [${timestamp}] Starting appointment-reminders job`);

    const [appointments24h, appointments2h] = await Promise.all([
      ReminderService.find24HourReminders(),
      ReminderService.find2HourReminders(),
    ]);

    for (const appointment of appointments24h) {
      await ReminderService.send24HourReminder(appointment);
    }

    for (const appointment of appointments2h) {
      await ReminderService.send2HourReminder(appointment);
    }

    const totalAffected = appointments24h.length + appointments2h.length;
    console.log(
      `[CRON] [${new Date().toISOString()}] appointment-reminders completed. ` +
        `Affected: ${totalAffected} (24h: ${appointments24h.length}, 2h: ${appointments2h.length})`
    );

    return res.json({
      message: "Appointment reminders processed.",
      summary: {
        twentyFourHour: appointments24h.length,
        twoHour: appointments2h.length,
        total: totalAffected,
      },
    });
  } catch (error) {
    console.error("[CRON] appointment-reminders failed:", error);
    return res.status(500).json({
      message: "Appointment reminders job failed",
      error: error.message,
    });
  }
};
