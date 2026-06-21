const User = require("../models/user.model");
const Hospital = require("../models/hospital.model");
const Notification = require("../models/notification.model");
const NotificationService = require("./notification.service");
const { isBloodCompatible } = require("../utils/compatibility");

/**
 * BroadcastService - Handles urgent blood request notifications
 * 
 * Main orchestrator for urgent request broadcasting with intelligent donor matching,
 * geospatial queries, and notification deduplication.
 */
class BroadcastService {
  /**
   * Core broadcast: notifies compatible donors + nearby hospitals within radiusKm.
   * Used for all blood requests (normal and urgent).
   * @param {Object} receiveRequest - The receive request
   * @param {number} radiusKm - Notification radius in km
   */
  static async broadcastRequest(receiveRequest, radiusKm = 20) {
    try {
      console.log(`[BroadcastService] Broadcasting request ${receiveRequest.receiveId} within ${radiusKm}km`);

      if (!receiveRequest.location || !receiveRequest.location.coordinates) {
        throw new Error("Request location is required for broadcasting");
      }

      const { location, bloodType } = receiveRequest;

      // Find matching donors AND nearby hospitals in parallel
      const [matchingDonors, nearbyHospitals] = await Promise.all([
        this.findMatchingDonors(location, bloodType, radiusKm),
        this.findNearbyHospitals(location, radiusKm)
      ]);

      console.log(`[BroadcastService] Found ${matchingDonors.length} donors and ${nearbyHospitals.length} hospitals within ${radiusKm}km`);

      // Notify both donors and hospitals
      const [donorResults, hospitalResults] = await Promise.all([
        this.notifyDonors(matchingDonors, receiveRequest),
        this.notifyHospitals(nearbyHospitals, receiveRequest)
      ]);

      return {
        success: true,
        donorsNotified: donorResults.notified,
        donorsSkipped: donorResults.skipped,
        hospitalsNotified: hospitalResults.notified,
        totalDonorsFound: matchingDonors.length,
        totalHospitalsFound: nearbyHospitals.length
      };

    } catch (error) {
      console.error(`[BroadcastService] Error in broadcastRequest:`, error);
      throw error;
    }
  }

  /**
   * Alias for normal (non-urgent) requests — 20km, donors + hospitals.
   */
  static async broadcastNormalRequest(receiveRequest) {
    return this.broadcastRequest(receiveRequest, 20);
  }

  /**
   * Alias for urgent requests — 20km, donors + hospitals.
   * Validates that the request is actually marked as urgent.
   */
  static async broadcastUrgentRequest(receiveRequest) {
    if (!receiveRequest.isUrgent) {
      throw new Error("Request is not marked as urgent");
    }
    return this.broadcastRequest(receiveRequest, 20);
  }

  /**
   * Find matching donors using MongoDB geospatial query with 2dsphere index
   * @param {Object} location - GeoJSON Point location
   * @param {string} bloodType - Required blood type
   * @param {number} radiusKm - Search radius in kilometers
   * @returns {Array} Sorted array of matching donors
   */
  static async findMatchingDonors(location, bloodType, radiusKm) {
    try {
      const radiusMeters = radiusKm * 1000;

      // Build the aggregation pipeline for geospatial query with sorting
      const pipeline = [
        // Geospatial query - find users within radius
        {
          $geoNear: {
            near: location,
            distanceField: "distance",
            maxDistance: radiusMeters,
            spherical: true,
            query: {
              isAvailable: true,
              fcmToken: { $exists: true, $ne: null, $ne: "" }
            }
          }
        },
        // Lookup medical records for eligibility and blood type
        {
          $lookup: {
            from: "medicalrecords",
            localField: "_id",
            foreignField: "userId",
            as: "medicalRecord"
          }
        },
        // Filter out users without medical records
        {
          $match: {
            "medicalRecord.0": { $exists: true }
          }
        },
        // Add computed fields
        {
          $addFields: {
            medicalRecord: { $arrayElemAt: ["$medicalRecord", 0] },
            distanceKm: { $divide: ["$distance", 1000] }
          }
        },
        // Filter by eligibility and blood type compatibility
        {
          $match: {
            $or: [
              { "medicalRecord.bloodEligible": true },
              { "medicalRecord.plasmaEligible": true }
            ]
          }
        }
      ];

      const users = await User.aggregate(pipeline);

      // Filter by blood type compatibility and sort by priority
      const compatibleDonors = users
        .filter(user => this.isCompatibleBloodType(user.medicalRecord.bloodType, bloodType))
        .map(user => ({
          ...user,
          isExactMatch: user.medicalRecord.bloodType === bloodType
        }))
        .sort((a, b) => {
          // Sort by exact match priority first, then by distance
          if (a.isExactMatch && !b.isExactMatch) return -1;
          if (!a.isExactMatch && b.isExactMatch) return 1;
          return a.distance - b.distance;
        })
        .slice(0, 100); // Limit to 100 closest donors

      console.log(`[BroadcastService] Found ${compatibleDonors.length} compatible donors within ${radiusKm}km`);
      return compatibleDonors;

    } catch (error) {
      console.error(`[BroadcastService] Error in findMatchingDonors:`, error);
      throw error;
    }
  }

  /**
   * Find nearby hospitals using geospatial query
   * @param {Object} location - GeoJSON Point location
   * @param {number} radiusKm - Search radius in kilometers
   * @returns {Array} Array of nearby hospitals
   */
  static async findNearbyHospitals(location, radiusKm) {
    try {
      const radiusMeters = radiusKm * 1000;

      const hospitals = await Hospital.aggregate([
        {
          $geoNear: {
            near: location,
            distanceField: "distance",
            maxDistance: radiusMeters,
            spherical: true,
            query: {
              isVerified: true
            }
          }
        },
        {
          $addFields: {
            distanceKm: { $divide: ["$distance", 1000] }
          }
        },
        {
          $sort: { distance: 1 }
        }
      ]);

      console.log(`[BroadcastService] Found ${hospitals.length} nearby hospitals within ${radiusKm}km`);
      return hospitals;

    } catch (error) {
      console.error(`[BroadcastService] Error in findNearbyHospitals:`, error);
      throw error;
    }
  }

  /**
   * Check blood type compatibility using compatibility matrix
   * @param {string} donorType - Donor's blood type
   * @param {string} requestedType - Requested blood type
   * @returns {boolean} True if compatible
   */
  static isCompatibleBloodType(donorType, requestedType) {
    return isBloodCompatible(donorType, requestedType);
  }

  /**
   * Send push and in-app notifications to donors
   * @param {Array} donors - Array of matching donors
   * @param {Object} requestDetails - The urgent request details
   * @returns {Object} Notification results
   */
  static async notifyDonors(donors, requestDetails) {
    let notified = 0;
    let skipped = 0;

    const notificationPromises = donors.map(async (donor) => {
      try {
        // Check for duplicate urgent broadcast notifications within 6-hour window
        const isDuplicate = await NotificationService.checkUrgentBroadcastDuplicate(
          donor._id.toString(),
          requestDetails._id.toString()
        );

        if (isDuplicate) {
          console.log(`[BroadcastService] Skipping duplicate notification for donor ${donor.userId}`);
          skipped++;
          return;
        }

        // Create in-app notification using NotificationService
        const hospitalName = requestDetails.reviewedBy?.name || "A nearby hospital";
        const distanceText = `${Math.round(donor.distanceKm * 10) / 10}km away`;
        
        const notificationData = {
          userId: donor._id,
          objective: `Urgent: ${requestDetails.bloodType} blood needed at ${hospitalName} (${distanceText})`,
          type: "urgent",
          requestId: requestDetails._id,
          metadata: {
            bloodType: requestDetails.bloodType,
            hospitalName,
            distance: donor.distanceKm,
            isExactMatch: donor.isExactMatch
          }
        };

        const notification = await NotificationService.createInAppNotification(notificationData);

        if (!notification) {
          console.log(`[BroadcastService] Notification creation prevented by deduplication for donor ${donor.userId}`);
          skipped++;
          return;
        }

        // Send push notification respecting user preferences
        if (donor.fcmToken) {
          const pushTitle = `Urgent: ${requestDetails.bloodType} Needed Nearby`;
          const pushBody = `${hospitalName} urgently needs ${requestDetails.bloodType} donors. You're ${distanceText}. Can you help?`;
          
          await NotificationService.sendPushWithPreferences(
            donor._id.toString(),
            donor.fcmToken,
            pushTitle,
            pushBody,
            {
              type: "urgent_request",
              requestId: requestDetails._id.toString(),
              bloodType: requestDetails.bloodType,
              distance: donor.distanceKm.toString()
            }
          );
        }

        notified++;
        console.log(`[BroadcastService] Notified donor ${donor.userId} (${donor.medicalRecord.bloodType} -> ${requestDetails.bloodType})`);

      } catch (error) {
        console.error(`[BroadcastService] Error notifying donor ${donor.userId}:`, error);
        skipped++;
      }
    });

    await Promise.allSettled(notificationPromises);

    console.log(`[BroadcastService] Donor notifications: ${notified} sent, ${skipped} skipped`);
    return { notified, skipped };
  }

  /**
   * Send in-app notifications to hospitals
   * @param {Array} hospitals - Array of nearby hospitals
   * @param {Object} requestDetails - The urgent request details
   * @returns {Object} Notification results
   */
  static async notifyHospitals(hospitals, requestDetails) {
    let notified = 0;
    let skipped = 0;

    const notificationPromises = hospitals.map(async (hospital) => {
      try {
        // Skip the hospital that created the request
        if (hospital._id.equals(requestDetails.hospitalId)) {
          skipped++;
          return;
        }

        // Check for duplicate notifications within 6-hour window
        const sixHoursAgo = new Date(Date.now() - 6 * 60 * 60 * 1000);
        const existingNotification = await Notification.findOne({
          hospitalId: hospital._id,
          requestId: requestDetails._id,
          type: "urgent",
          createdAt: { $gte: sixHoursAgo }
        });

        if (existingNotification) {
          console.log(`[BroadcastService] Skipping duplicate notification for hospital ${hospital.hospitalId}`);
          skipped++;
          return;
        }

        // Create in-app notification for hospital
        const distanceText = `${Math.round(hospital.distanceKm * 10) / 10}km away`;
        const requestingHospital = requestDetails.reviewedBy?.name || "A nearby hospital";
        
        const notification = new Notification({
          hospitalId: hospital._id,
          objective: `Urgent blood request: ${requestDetails.bloodType} needed at ${requestingHospital} (${distanceText})`,
          type: "urgent",
          requestId: requestDetails._id,
          metadata: {
            bloodType: requestDetails.bloodType,
            requestingHospital,
            distance: hospital.distanceKm,
            patientName: requestDetails.patientName
          }
        });

        await notification.save();
        notified++;
        console.log(`[BroadcastService] Notified hospital ${hospital.hospitalId}`);

      } catch (error) {
        console.error(`[BroadcastService] Error notifying hospital ${hospital.hospitalId}:`, error);
        skipped++;
      }
    });

    await Promise.allSettled(notificationPromises);

    console.log(`[BroadcastService] Hospital notifications: ${notified} sent, ${skipped} skipped`);
    return { notified, skipped };
  }
}

module.exports = BroadcastService;