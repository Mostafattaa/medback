require("dotenv").config();
const connectDB = require("../../src/config/db");
const EligibilityService = require("../../src/services/eligibility.service");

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
    console.log(`[CRON] [${timestamp}] Starting eligibility-unlock job`);

    const result = await EligibilityService.processEligibilityUnlocks();

    console.log(
      `[CRON] [${new Date().toISOString()}] eligibility-unlock completed:`,
      result
    );

    return res.json({
      message: "Eligibility unlock process completed.",
      summary: result,
    });
  } catch (error) {
    console.error("[CRON] eligibility-unlock failed:", error);
    return res.status(500).json({
      message: "Eligibility unlock process failed",
      error: error.message,
    });
  }
};
