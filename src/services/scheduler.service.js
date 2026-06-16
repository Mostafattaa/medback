const cron = require("node-cron");
const ReminderService = require("./reminder.service");
const EligibilityService = require("./eligibility.service");

const MAX_RETRIES = 3;
const RETRY_DELAY_MS = 5 * 60 * 1000; // 5 minutes

class SchedulerService {
  /**
   * Log job execution to database
   */
  static async logJob(jobName, status, startTime, metadata = {}) {
    try {
      const JobLog = require("../models/job-log.model");
      const endTime = new Date();
      await JobLog.create({
        jobName,
        status,
        startTime,
        endTime,
        durationMs: endTime - startTime,
        recordsProcessed: metadata.recordsProcessed || 0,
        error: metadata.error,
        metadata,
      });
    } catch (logError) {
      // Don't let logging failures break the job
      console.error("[SCHEDULER] Failed to write job log:", logError.message);
    }
  }

  /**
   * Handle job errors with retry logic
   */
  static async handleJobError(jobName, error, retryCount) {
    console.error(
      `[SCHEDULER] Job "${jobName}" failed (attempt ${retryCount + 1}/${MAX_RETRIES}):`,
      error.message
    );

    if (retryCount < MAX_RETRIES - 1) {
      console.log(
        `[SCHEDULER] Retrying "${jobName}" in ${RETRY_DELAY_MS / 1000 / 60} minutes...`
      );
      await new Promise((resolve) => setTimeout(resolve, RETRY_DELAY_MS));
      return true;
    }

    console.error(`[SCHEDULER] Job "${jobName}" failed after ${MAX_RETRIES} attempts. Giving up.`);
    return false;
  }

  /**
   * Start the appointment reminder cron job (every 15 minutes)
   */
  static startReminderJob() {
    cron.schedule("*/15 * * * *", async () => {
      const jobName = "appointment-reminders";
      const startTime = new Date();
      console.log(`[SCHEDULER] [${startTime.toISOString()}] Starting job: ${jobName}`);

      let retryCount = 0;
      let success = false;

      while (retryCount < MAX_RETRIES && !success) {
        try {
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
            `[SCHEDULER] [${new Date().toISOString()}] Job "${jobName}" completed. ` +
              `Affected: ${totalAffected} (24h: ${appointments24h.length}, 2h: ${appointments2h.length})`
          );

          await this.logJob(jobName, "success", startTime, {
            recordsProcessed: totalAffected,
            twentyFourHour: appointments24h.length,
            twoHour: appointments2h.length,
          });
          success = true;
        } catch (error) {
          const shouldRetry = await this.handleJobError(jobName, error, retryCount);
          if (!shouldRetry) {
            await this.logJob(jobName, "failed", startTime, {
              error: error.message,
              retryCount,
            });
            break;
          }
          retryCount++;
        }
      }
    });

    console.log("[SCHEDULER] Reminder job scheduled (every 15 minutes)");
  }

  /**
   * Start the eligibility unlock cron job (daily at 00:00 UTC)
   */
  static startEligibilityJob() {
    cron.schedule("0 0 * * *", async () => {
      const jobName = "eligibility-unlock";
      const startTime = new Date();
      console.log(`[SCHEDULER] [${startTime.toISOString()}] Starting job: ${jobName}`);

      let retryCount = 0;
      let success = false;

      while (retryCount < MAX_RETRIES && !success) {
        try {
          const result = await EligibilityService.processEligibilityUnlocks();

          console.log(
            `[SCHEDULER] [${new Date().toISOString()}] Job "${jobName}" completed. ` +
              `Processed: ${result.totalProcessed} (blood: ${result.bloodEligibleFound}, plasma: ${result.plasmaEligibleFound})`
          );

          await this.logJob(jobName, "success", startTime, {
            recordsProcessed: result.totalProcessed,
            ...result,
          });
          success = true;
        } catch (error) {
          const shouldRetry = await this.handleJobError(jobName, error, retryCount);
          if (!shouldRetry) {
            await this.logJob(jobName, "failed", startTime, {
              error: error.message,
              retryCount,
            });
            break;
          }
          retryCount++;
        }
      }
    });

    console.log("[SCHEDULER] Eligibility unlock job scheduled (daily at 00:00 UTC)");
  }

  /**
   * Start the daily countdown reminder job (runs once per day at 08:00 AM UTC)
   * Sends a "X days left" email to donors with appointments in the next 2–7 days.
   */
  static startDailyReminderJob() {
    cron.schedule("0 8 * * *", async () => {
      const jobName = "daily-appointment-reminders";
      const startTime = new Date();
      console.log(`[SCHEDULER] [${startTime.toISOString()}] Starting job: ${jobName}`);

      let retryCount = 0;
      let success = false;

      while (retryCount < MAX_RETRIES && !success) {
        try {
          const appointments = await ReminderService.findDailyReminders();

          for (const appointment of appointments) {
            await ReminderService.sendDailyReminder(appointment);
          }

          console.log(
            `[SCHEDULER] [${new Date().toISOString()}] Job "${jobName}" completed. ` +
              `Daily reminders sent: ${appointments.length}`
          );

          await this.logJob(jobName, "success", startTime, {
            recordsProcessed: appointments.length,
          });
          success = true;
        } catch (error) {
          const shouldRetry = await this.handleJobError(jobName, error, retryCount);
          if (!shouldRetry) {
            await this.logJob(jobName, "failed", startTime, {
              error: error.message,
              retryCount,
            });
            break;
          }
          retryCount++;
        }
      }
    });

    console.log("[SCHEDULER] Daily reminder job scheduled (every day at 08:00 UTC)");
  }

  /**
   * Initialize and start all cron jobs
   */
  static initializeJobs() {
    console.log("[SCHEDULER] Initializing cron jobs...");
    this.startReminderJob();
    this.startEligibilityJob();
    this.startDailyReminderJob();
    console.log("[SCHEDULER] All cron jobs initialized.");
  }
}

module.exports = SchedulerService;
