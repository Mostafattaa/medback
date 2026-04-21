const MedicalRecord = require("../models/medical-record.model");
const User = require("../models/user.model");
const Notification = require("../models/notification.model");
const NotificationService = require("./notification.service");

class EligibilityService {
  /**
   * Find donors eligible for blood donation (nextBloodEligibleDate <= currentDate and bloodEligible is false)
   * @returns {Promise<Array>} Medical records of donors eligible for blood donation
   */
  static async findBloodEligibleDonors() {
    try {
      const currentDate = new Date();
      
      const eligibleRecords = await MedicalRecord.find({
        nextBloodEligibleDate: { $lte: currentDate },
        bloodEligible: false,
        permanentlyDeferred: false
      })
      .populate("userId", "firstName lastName email fcmToken notificationPreferences isAvailable")
      .lean();
      return eligibleRecords.filter(record => record.userId); // Ensure user exists
    } catch (error) {
      console.error("Error finding blood eligible donors:", error);
      throw error;
    }
  }

  /**
   * Find donors eligible for plasma donation (nextPlasmaEligibleDate <= currentDate and plasmaEligible is false)
   * @returns {Promise<Array>} Medical records of donors eligible for plasma donation
   */
  static async findPlasmaEligibleDonors() {
    try {
      const currentDate = new Date();
      
      const eligibleRecords = await MedicalRecord.find({
        nextPlasmaEligibleDate: { $lte: currentDate },
        plasmaEligible: false,
        permanentlyDeferred: false
      })
      .populate("userId", "firstName lastName email fcmToken notificationPreferences isAvailable")
      .lean();

      return eligibleRecords.filter(record => record.userId); // Ensure user exists
    } catch (error) {
      console.error("Error finding plasma eligible donors:", error);
      throw error;
    }
  }

  /**
   * Update eligibility fields and User isAvailable status
   * @param {Object} medicalRecord - Medical record to update
   * @param {String} type - "blood" or "plasma" or "both"
   */
  static async unlockEligibility(medicalRecord, type) {
    try {
      const updateData = {};
      
      if (type === "blood" || type === "both") {
        updateData.bloodEligible = true;
      }
      
      if (type === "plasma" || type === "both") {
        updateData.plasmaEligible = true;
      }

      // Update medical record
      await MedicalRecord.findByIdAndUpdate(medicalRecord._id, updateData);

      // Update user availability - user is available if eligible for either blood or plasma
      const updatedRecord = await MedicalRecord.findById(medicalRecord._id);
      const isAvailable = updatedRecord.bloodEligible || updatedRecord.plasmaEligible;
      
      await User.findByIdAndUpdate(medicalRecord.userId._id || medicalRecord.userId, {
        isAvailable: isAvailable
      });

      console.log(`Eligibility unlocked for user ${medicalRecord.userId._id || medicalRecord.userId}: ${type}`);
    } catch (error) {
      console.error("Error unlocking eligibility:", error);
      throw error;
    }
  }

  /**
   * Send eligibility notification to user
   * @param {Object} user - User object with notification preferences
   * @param {Array} types - Array of eligibility types ["blood", "plasma"]
   */
  static async sendEligibilityNotification(user, types) {
    try {
      if (!user || !types || types.length === 0) {
        console.log("Skipping eligibility notification - missing user or types");
        return;
      }

      // Determine notification message based on types
      let typeText;
      if (types.includes("blood") && types.includes("plasma")) {
        typeText = "blood and plasma";
      } else if (types.includes("blood")) {
        typeText = "blood";
      } else if (types.includes("plasma")) {
        typeText = "plasma";
      } else {
        typeText = "donation";
      }

      const title = "You're Eligible to Donate Again!";
      const body = `Great news! You can now donate ${typeText}. Schedule your next appointment today.`;
      const objective = `You're eligible to donate ${typeText} again`;

      // Send push notification using preference-aware method
      if (user.fcmToken) {
        try {
          const pushSent = await NotificationService.sendPushWithPreferences(
            user._id,
            user.fcmToken,
            title,
            body,
            {
              type: "eligibility_unlock",
              userId: user._id.toString(),
              eligibilityTypes: types.join(",")
            }
          );
          
          if (pushSent) {
            console.log(`Eligibility push notification sent to user ${user._id}`);
          }
        } catch (pushError) {
          console.error(`Failed to send eligibility push to user ${user._id}:`, pushError);
        }
      }

      // Create in-app notification using deduplication logic
      try {
        const notification = await NotificationService.createInAppNotification({
          userId: user._id,
          objective: objective,
          type: "eligibility",
          metadata: {
            eligibilityTypes: types,
            title: title,
            body: body
          }
        });

        if (notification) {
          console.log(`Eligibility in-app notification created for user ${user._id}`);
        } else {
          console.log(`Skipping duplicate eligibility notification for user ${user._id}`);
        }
      } catch (notificationError) {
        console.error(`Failed to create eligibility in-app notification for user ${user._id}:`, notificationError);
      }
    } catch (error) {
      console.error("Error sending eligibility notification:", error);
      throw error;
    }
  }

  /**
   * Process all eligible donors and unlock their eligibility
   * This is the main method called by the daily cron job
   * @returns {Promise<Object>} Summary of processed records
   */
  static async processEligibilityUnlocks() {
    try {
      console.log("Starting eligibility unlock process...");
      
      const bloodEligibleRecords = await this.findBloodEligibleDonors();
      const plasmaEligibleRecords = await this.findPlasmaEligibleDonors();
      
      let processedCount = 0;
      let errorCount = 0;
      const processedUsers = new Set(); // Track users to avoid duplicate notifications

      // Process blood eligible donors
      for (const record of bloodEligibleRecords) {
        try {
          await this.unlockEligibility(record, "blood");
          
          // Send notification if user hasn't been processed yet
          if (!processedUsers.has(record.userId._id.toString())) {
            // Check if user is also plasma eligible
            const isAlsoPlasmaEligible = plasmaEligibleRecords.some(
              pr => pr.userId._id.toString() === record.userId._id.toString()
            );
            
            const types = isAlsoPlasmaEligible ? ["blood", "plasma"] : ["blood"];
            await this.sendEligibilityNotification(record.userId, types);
            
            processedUsers.add(record.userId._id.toString());
          }
          
          processedCount++;
        } catch (error) {
          console.error(`Error processing blood eligibility for user ${record.userId._id}:`, error);
          errorCount++;
        }
      }

      // Process plasma eligible donors (skip those already processed)
      for (const record of plasmaEligibleRecords) {
        try {
          await this.unlockEligibility(record, "plasma");
          
          // Send notification if user hasn't been processed yet
          if (!processedUsers.has(record.userId._id.toString())) {
            await this.sendEligibilityNotification(record.userId, ["plasma"]);
            processedUsers.add(record.userId._id.toString());
          }
          
          processedCount++;
        } catch (error) {
          console.error(`Error processing plasma eligibility for user ${record.userId._id}:`, error);
          errorCount++;
        }
      }

      const summary = {
        bloodEligibleFound: bloodEligibleRecords.length,
        plasmaEligibleFound: plasmaEligibleRecords.length,
        totalProcessed: processedCount,
        uniqueUsersNotified: processedUsers.size,
        errors: errorCount
      };

      console.log("Eligibility unlock process completed:", summary);
      return summary;
    } catch (error) {
      console.error("Error in processEligibilityUnlocks:", error);
      throw error;
    }
  }
}

module.exports = EligibilityService;