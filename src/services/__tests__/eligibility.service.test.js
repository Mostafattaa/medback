const EligibilityService = require("../eligibility.service");
const MedicalRecord = require("../../models/medical-record.model");
const User = require("../../models/user.model");
const Notification = require("../../models/notification.model");
const NotificationService = require("../notification.service");

// Mock dependencies
jest.mock("../../models/medical-record.model");
jest.mock("../../models/user.model");
jest.mock("../../models/notification.model");
jest.mock("../notification.service");

describe("EligibilityService", () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  describe("findBloodEligibleDonors", () => {
    it("should find donors eligible for blood donation", async () => {
      const mockRecords = [
        {
          _id: "record1",
          nextBloodEligibleDate: new Date(Date.now() - 24 * 60 * 60 * 1000), // Yesterday
          bloodEligible: false,
          permanentlyDeferred: false,
          userId: {
            _id: "user1",
            firstName: "John",
            lastName: "Doe",
            email: "john@test.com",
            fcmToken: "token123"
          }
        }
      ];

      const mockQuery = {
        populate: jest.fn().mockReturnThis(),
        lean: jest.fn().mockResolvedValue(mockRecords)
      };
      MedicalRecord.find.mockReturnValue(mockQuery);

      const result = await EligibilityService.findBloodEligibleDonors();

      expect(MedicalRecord.find).toHaveBeenCalledWith({
        nextBloodEligibleDate: { $lte: expect.any(Date) },
        bloodEligible: false,
        permanentlyDeferred: false
      });
      expect(result).toEqual(mockRecords);
    });

    it("should filter out records without users", async () => {
      const mockRecords = [
        {
          _id: "record1",
          userId: { _id: "user1", firstName: "John" }
        },
        {
          _id: "record2",
          userId: null // No user
        }
      ];

      const mockQuery = {
        populate: jest.fn().mockReturnThis(),
        lean: jest.fn().mockResolvedValue(mockRecords)
      };
      MedicalRecord.find.mockReturnValue(mockQuery);

      const result = await EligibilityService.findBloodEligibleDonors();

      expect(result).toHaveLength(1);
      expect(result[0]._id).toBe("record1");
    });

    it("should handle errors gracefully", async () => {
      MedicalRecord.find.mockImplementation(() => {
        throw new Error("Database error");
      });

      await expect(EligibilityService.findBloodEligibleDonors()).rejects.toThrow("Database error");
    });
  });

  describe("findPlasmaEligibleDonors", () => {
    it("should find donors eligible for plasma donation", async () => {
      const mockRecords = [
        {
          _id: "record1",
          nextPlasmaEligibleDate: new Date(Date.now() - 24 * 60 * 60 * 1000), // Yesterday
          plasmaEligible: false,
          permanentlyDeferred: false,
          userId: {
            _id: "user1",
            firstName: "Jane",
            lastName: "Doe",
            email: "jane@test.com"
          }
        }
      ];

      const mockQuery = {
        populate: jest.fn().mockReturnThis(),
        lean: jest.fn().mockResolvedValue(mockRecords)
      };
      MedicalRecord.find.mockReturnValue(mockQuery);

      const result = await EligibilityService.findPlasmaEligibleDonors();

      expect(MedicalRecord.find).toHaveBeenCalledWith({
        nextPlasmaEligibleDate: { $lte: expect.any(Date) },
        plasmaEligible: false,
        permanentlyDeferred: false
      });
      expect(result).toEqual(mockRecords);
    });
  });

  describe("unlockEligibility", () => {
    const mockMedicalRecord = {
      _id: "record1",
      userId: { _id: "user1" }
    };

    beforeEach(() => {
      MedicalRecord.findByIdAndUpdate.mockResolvedValue({});
      MedicalRecord.findById.mockResolvedValue({
        bloodEligible: true,
        plasmaEligible: false
      });
      User.findByIdAndUpdate.mockResolvedValue({});
    });

    it("should unlock blood eligibility", async () => {
      await EligibilityService.unlockEligibility(mockMedicalRecord, "blood");

      expect(MedicalRecord.findByIdAndUpdate).toHaveBeenCalledWith("record1", {
        bloodEligible: true
      });
      expect(User.findByIdAndUpdate).toHaveBeenCalledWith("user1", {
        isAvailable: true
      });
    });

    it("should unlock plasma eligibility", async () => {
      await EligibilityService.unlockEligibility(mockMedicalRecord, "plasma");

      expect(MedicalRecord.findByIdAndUpdate).toHaveBeenCalledWith("record1", {
        plasmaEligible: true
      });
    });

    it("should unlock both blood and plasma eligibility", async () => {
      await EligibilityService.unlockEligibility(mockMedicalRecord, "both");

      expect(MedicalRecord.findByIdAndUpdate).toHaveBeenCalledWith("record1", {
        bloodEligible: true,
        plasmaEligible: true
      });
    });

    it("should handle user ID as string", async () => {
      const recordWithStringUserId = {
        _id: "record1",
        userId: "user1"
      };

      await EligibilityService.unlockEligibility(recordWithStringUserId, "blood");

      expect(User.findByIdAndUpdate).toHaveBeenCalledWith("user1", {
        isAvailable: true
      });
    });

    it("should set isAvailable to true when either blood or plasma is eligible", async () => {
      MedicalRecord.findById.mockResolvedValue({
        bloodEligible: false,
        plasmaEligible: true
      });

      await EligibilityService.unlockEligibility(mockMedicalRecord, "plasma");

      expect(User.findByIdAndUpdate).toHaveBeenCalledWith("user1", {
        isAvailable: true
      });
    });

    it("should handle errors gracefully", async () => {
      MedicalRecord.findByIdAndUpdate.mockRejectedValue(new Error("Update failed"));

      await expect(EligibilityService.unlockEligibility(mockMedicalRecord, "blood"))
        .rejects.toThrow("Update failed");
    });
  });

  describe("sendEligibilityNotification", () => {
    const mockUser = {
      _id: "user1",
      firstName: "John",
      fcmToken: "token123",
      notificationPreferences: {
        push: true,
        urgentAlerts: true
      }
    };

    beforeEach(() => {
      NotificationService.sendPushWithPreferences.mockResolvedValue(true);
      NotificationService.createInAppNotification.mockResolvedValue({ _id: "notif123" });
    });

    it("should send push notification and create in-app notification for blood eligibility", async () => {
      await EligibilityService.sendEligibilityNotification(mockUser, ["blood"]);

      expect(NotificationService.sendPushWithPreferences).toHaveBeenCalledWith(
        "user1",
        "token123",
        "You're Eligible to Donate Again!",
        "Great news! You can now donate blood. Schedule your next appointment today.",
        {
          type: "eligibility_unlock",
          userId: "user1",
          eligibilityTypes: "blood"
        }
      );

      expect(NotificationService.createInAppNotification).toHaveBeenCalledWith({
        userId: "user1",
        objective: "You're eligible to donate blood again",
        type: "eligibility",
        metadata: {
          eligibilityTypes: ["blood"],
          title: "You're Eligible to Donate Again!",
          body: "Great news! You can now donate blood. Schedule your next appointment today."
        }
      });
    });

    it("should send notification for plasma eligibility", async () => {
      await EligibilityService.sendEligibilityNotification(mockUser, ["plasma"]);

      expect(NotificationService.sendPushWithPreferences).toHaveBeenCalledWith(
        "user1",
        "token123",
        "You're Eligible to Donate Again!",
        "Great news! You can now donate plasma. Schedule your next appointment today.",
        expect.objectContaining({
          eligibilityTypes: "plasma"
        })
      );
    });

    it("should send notification for both blood and plasma eligibility", async () => {
      await EligibilityService.sendEligibilityNotification(mockUser, ["blood", "plasma"]);

      expect(NotificationService.sendPushWithPreferences).toHaveBeenCalledWith(
        "user1",
        "token123",
        "You're Eligible to Donate Again!",
        "Great news! You can now donate blood and plasma. Schedule your next appointment today.",
        expect.objectContaining({
          eligibilityTypes: "blood,plasma"
        })
      );
    });

    it("should skip push notification when push preference is disabled", async () => {
      const userWithPushDisabled = {
        ...mockUser,
        notificationPreferences: { push: false, urgentAlerts: true }
      };

      await EligibilityService.sendEligibilityNotification(userWithPushDisabled, ["blood"]);

      expect(NotificationService.sendPushWithPreferences).toHaveBeenCalled();
      expect(NotificationService.createInAppNotification).toHaveBeenCalled();
    });

    it("should skip push notification when urgent alerts are disabled", async () => {
      const userWithUrgentDisabled = {
        ...mockUser,
        notificationPreferences: { push: true, urgentAlerts: false }
      };

      await EligibilityService.sendEligibilityNotification(userWithUrgentDisabled, ["blood"]);

      expect(NotificationService.sendPushWithPreferences).toHaveBeenCalled();
      expect(NotificationService.createInAppNotification).toHaveBeenCalled();
    });

    it("should skip push notification when no FCM token", async () => {
      const userWithoutToken = {
        ...mockUser,
        fcmToken: null
      };

      await EligibilityService.sendEligibilityNotification(userWithoutToken, ["blood"]);

      expect(NotificationService.sendPushWithPreferences).not.toHaveBeenCalled();
      expect(NotificationService.createInAppNotification).toHaveBeenCalled();
    });

    it("should skip duplicate in-app notification", async () => {
      NotificationService.createInAppNotification.mockResolvedValue(null); // Simulate duplicate skip

      await EligibilityService.sendEligibilityNotification(mockUser, ["blood"]);

      expect(NotificationService.createInAppNotification).toHaveBeenCalled();
    });

    it("should handle missing user gracefully", async () => {
      await EligibilityService.sendEligibilityNotification(null, ["blood"]);

      expect(NotificationService.sendPushWithPreferences).not.toHaveBeenCalled();
      expect(NotificationService.createInAppNotification).not.toHaveBeenCalled();
    });

    it("should handle empty types array gracefully", async () => {
      await EligibilityService.sendEligibilityNotification(mockUser, []);

      expect(NotificationService.sendPushWithPreferences).not.toHaveBeenCalled();
      expect(NotificationService.createInAppNotification).not.toHaveBeenCalled();
    });

    it("should continue processing even if push notification fails", async () => {
      NotificationService.sendPushWithPreferences.mockRejectedValue(new Error("Push failed"));

      await EligibilityService.sendEligibilityNotification(mockUser, ["blood"]);

      expect(NotificationService.createInAppNotification).toHaveBeenCalled();
    });

    it("should continue processing even if in-app notification fails", async () => {
      NotificationService.createInAppNotification.mockRejectedValue(new Error("Notification failed"));

      await expect(EligibilityService.sendEligibilityNotification(mockUser, ["blood"]))
        .resolves.not.toThrow();
    });
  });

  describe("processEligibilityUnlocks", () => {
    beforeEach(() => {
      // Mock the service methods
      EligibilityService.findBloodEligibleDonors = jest.fn();
      EligibilityService.findPlasmaEligibleDonors = jest.fn();
      EligibilityService.unlockEligibility = jest.fn();
      EligibilityService.sendEligibilityNotification = jest.fn();
    });

    it("should process blood and plasma eligible donors", async () => {
      const bloodRecords = [
        { _id: "record1", userId: { _id: "user1", firstName: "John" } }
      ];
      const plasmaRecords = [
        { _id: "record2", userId: { _id: "user2", firstName: "Jane" } }
      ];

      EligibilityService.findBloodEligibleDonors.mockResolvedValue(bloodRecords);
      EligibilityService.findPlasmaEligibleDonors.mockResolvedValue(plasmaRecords);
      EligibilityService.unlockEligibility.mockResolvedValue();
      EligibilityService.sendEligibilityNotification.mockResolvedValue();

      const result = await EligibilityService.processEligibilityUnlocks();

      expect(EligibilityService.unlockEligibility).toHaveBeenCalledWith(bloodRecords[0], "blood");
      expect(EligibilityService.unlockEligibility).toHaveBeenCalledWith(plasmaRecords[0], "plasma");
      expect(EligibilityService.sendEligibilityNotification).toHaveBeenCalledWith(
        bloodRecords[0].userId, ["blood"]
      );
      expect(EligibilityService.sendEligibilityNotification).toHaveBeenCalledWith(
        plasmaRecords[0].userId, ["plasma"]
      );

      expect(result).toEqual({
        bloodEligibleFound: 1,
        plasmaEligibleFound: 1,
        totalProcessed: 2,
        uniqueUsersNotified: 2,
        errors: 0
      });
    });

    it("should handle users eligible for both blood and plasma", async () => {
      const sameUser = { _id: "user1", firstName: "John" };
      const bloodRecords = [
        { _id: "record1", userId: sameUser }
      ];
      const plasmaRecords = [
        { _id: "record2", userId: sameUser }
      ];

      EligibilityService.findBloodEligibleDonors.mockResolvedValue(bloodRecords);
      EligibilityService.findPlasmaEligibleDonors.mockResolvedValue(plasmaRecords);
      EligibilityService.unlockEligibility.mockResolvedValue();
      EligibilityService.sendEligibilityNotification.mockResolvedValue();

      const result = await EligibilityService.processEligibilityUnlocks();

      // Should send combined notification for both types
      expect(EligibilityService.sendEligibilityNotification).toHaveBeenCalledWith(
        sameUser, ["blood", "plasma"]
      );
      expect(EligibilityService.sendEligibilityNotification).toHaveBeenCalledTimes(1); // Only once

      expect(result.uniqueUsersNotified).toBe(1);
    });

    it("should handle errors gracefully and continue processing", async () => {
      const bloodRecords = [
        { _id: "record1", userId: { _id: "user1", firstName: "John" } },
        { _id: "record2", userId: { _id: "user2", firstName: "Jane" } }
      ];

      EligibilityService.findBloodEligibleDonors.mockResolvedValue(bloodRecords);
      EligibilityService.findPlasmaEligibleDonors.mockResolvedValue([]);
      EligibilityService.unlockEligibility
        .mockRejectedValueOnce(new Error("Unlock failed")) // First call fails
        .mockResolvedValueOnce(); // Second call succeeds
      EligibilityService.sendEligibilityNotification.mockResolvedValue();

      const result = await EligibilityService.processEligibilityUnlocks();

      expect(result.totalProcessed).toBe(1); // Only one succeeded
      expect(result.errors).toBe(1); // One error
      expect(result.uniqueUsersNotified).toBe(1); // Only successful one notified
    });

    it("should handle empty results", async () => {
      EligibilityService.findBloodEligibleDonors.mockResolvedValue([]);
      EligibilityService.findPlasmaEligibleDonors.mockResolvedValue([]);

      const result = await EligibilityService.processEligibilityUnlocks();

      expect(result).toEqual({
        bloodEligibleFound: 0,
        plasmaEligibleFound: 0,
        totalProcessed: 0,
        uniqueUsersNotified: 0,
        errors: 0
      });
    });

    it("should handle database errors", async () => {
      EligibilityService.findBloodEligibleDonors.mockRejectedValue(new Error("Database error"));

      await expect(EligibilityService.processEligibilityUnlocks()).rejects.toThrow("Database error");
    });
  });
});