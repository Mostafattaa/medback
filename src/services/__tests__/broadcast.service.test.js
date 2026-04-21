const BroadcastService = require("../broadcast.service");
const User = require("../../models/user.model");
const Hospital = require("../../models/hospital.model");
const Notification = require("../../models/notification.model");
const NotificationService = require("../notification.service");

// Mock dependencies
jest.mock("../../models/user.model");
jest.mock("../../models/hospital.model");
jest.mock("../../models/notification.model");
jest.mock("../notification.service");

describe("BroadcastService", () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  describe("broadcastUrgentRequest", () => {
    const mockReceiveRequest = {
      _id: "request123",
      receiveId: 1,
      isUrgent: true,
      bloodType: "A+",
      location: {
        type: "Point",
        coordinates: [-74.006, 40.7128] // NYC coordinates
      },
      reviewedBy: {
        name: "City Hospital"
      }
    };

    it("should successfully broadcast urgent request", async () => {
      const mockDonors = [
        {
          _id: "donor1",
          userId: 1,
          fcmToken: "token1",
          medicalRecord: { bloodType: "A+" },
          distanceKm: 2.5,
          isExactMatch: true
        }
      ];

      const mockHospitals = [
        {
          _id: "hospital1",
          hospitalId: 1,
          name: "General Hospital",
          distanceKm: 3.0
        }
      ];

      // Mock service methods
      jest.spyOn(BroadcastService, "findMatchingDonors").mockResolvedValue(mockDonors);
      jest.spyOn(BroadcastService, "findNearbyHospitals").mockResolvedValue(mockHospitals);
      jest.spyOn(BroadcastService, "notifyDonors").mockResolvedValue({ notified: 1, skipped: 0 });
      jest.spyOn(BroadcastService, "notifyHospitals").mockResolvedValue({ notified: 1, skipped: 0 });

      const result = await BroadcastService.broadcastUrgentRequest(mockReceiveRequest);

      expect(result).toEqual({
        success: true,
        donorsNotified: 1,
        donorsSkipped: 0,
        hospitalsNotified: 1,
        totalDonorsFound: 1,
        totalHospitalsFound: 1
      });

      expect(BroadcastService.findMatchingDonors).toHaveBeenCalledWith(
        mockReceiveRequest.location,
        "A+",
        20
      );
      expect(BroadcastService.findNearbyHospitals).toHaveBeenCalledWith(
        mockReceiveRequest.location,
        20
      );
    });

    it("should throw error for non-urgent request", async () => {
      const nonUrgentRequest = { ...mockReceiveRequest, isUrgent: false };

      await expect(BroadcastService.broadcastUrgentRequest(nonUrgentRequest))
        .rejects.toThrow("Request is not marked as urgent");
    });

    it("should throw error for request without location", async () => {
      const requestWithoutLocation = { ...mockReceiveRequest, location: null };

      await expect(BroadcastService.broadcastUrgentRequest(requestWithoutLocation))
        .rejects.toThrow("Request location is required for broadcasting");
    });
  });

  describe("isCompatibleBloodType", () => {
    it("should return true for compatible blood types", () => {
      expect(BroadcastService.isCompatibleBloodType("O-", "A+")).toBe(true);
      expect(BroadcastService.isCompatibleBloodType("A+", "A+")).toBe(true);
      expect(BroadcastService.isCompatibleBloodType("A-", "AB+")).toBe(true);
    });

    it("should return false for incompatible blood types", () => {
      expect(BroadcastService.isCompatibleBloodType("AB+", "O-")).toBe(false);
      expect(BroadcastService.isCompatibleBloodType("B+", "A+")).toBe(false);
    });
  });

  describe("findMatchingDonors", () => {
    const mockLocation = {
      type: "Point",
      coordinates: [-74.006, 40.7128]
    };

    it("should call User.aggregate with correct parameters", async () => {
      const mockAggregateResult = [
        {
          _id: "donor1",
          userId: 1,
          fcmToken: "token1",
          isAvailable: true,
          distance: 2500, // 2.5km
          medicalRecord: {
            bloodType: "A+",
            bloodEligible: true,
            plasmaEligible: false
          },
          distanceKm: 2.5
        }
      ];

      User.aggregate.mockResolvedValue(mockAggregateResult);
      jest.spyOn(BroadcastService, "isCompatibleBloodType").mockReturnValue(true);

      const result = await BroadcastService.findMatchingDonors(mockLocation, "A+", 20);

      expect(result).toHaveLength(1);
      expect(result[0].isExactMatch).toBe(true);
      expect(User.aggregate).toHaveBeenCalledWith(expect.arrayContaining([
        expect.objectContaining({
          $geoNear: expect.objectContaining({
            near: mockLocation,
            maxDistance: 20000,
            spherical: true
          })
        })
      ]));
    });
  });

  describe("findNearbyHospitals", () => {
    const mockLocation = {
      type: "Point", 
      coordinates: [-74.006, 40.7128]
    };

    it("should call Hospital.aggregate with correct parameters", async () => {
      const mockHospitals = [
        {
          _id: "hospital1",
          hospitalId: 1,
          name: "City Hospital",
          isVerified: true,
          distance: 3000,
          distanceKm: 3.0
        }
      ];

      Hospital.aggregate.mockResolvedValue(mockHospitals);

      const result = await BroadcastService.findNearbyHospitals(mockLocation, 20);

      expect(result).toEqual(mockHospitals);
      expect(Hospital.aggregate).toHaveBeenCalledWith(expect.arrayContaining([
        expect.objectContaining({
          $geoNear: expect.objectContaining({
            near: mockLocation,
            maxDistance: 20000,
            spherical: true,
            query: { isVerified: true }
          })
        })
      ]));
    });
  });

  describe("notifyDonors", () => {
    const mockDonors = [
      {
        _id: "donor1",
        userId: 1,
        fcmToken: "token1",
        distanceKm: 2.5,
        medicalRecord: { bloodType: "A+" },
        isExactMatch: true
      }
    ];

    const mockRequest = {
      _id: "request123",
      bloodType: "A+",
      reviewedBy: { name: "City Hospital" }
    };

    it("should send notifications to eligible donors", async () => {
      Notification.findOne.mockResolvedValue(null); // No duplicate notifications
      
      // Mock Notification constructor and save method
      const mockNotificationSave = jest.fn().mockResolvedValue();
      Notification.mockImplementation(() => ({
        save: mockNotificationSave
      }));
      
      NotificationService.sendPushNotification.mockResolvedValue();

      const result = await BroadcastService.notifyDonors(mockDonors, mockRequest);

      expect(result.notified).toBe(1);
      expect(result.skipped).toBe(0);

      // Should create in-app notifications
      expect(mockNotificationSave).toHaveBeenCalledTimes(1);
      
      // Should send push notification
      expect(NotificationService.sendPushNotification).toHaveBeenCalledTimes(1);
      expect(NotificationService.sendPushNotification).toHaveBeenCalledWith(
        "token1",
        "Urgent: A+ Needed Nearby",
        expect.stringContaining("City Hospital urgently needs A+ donors"),
        expect.objectContaining({
          type: "urgent_request",
          requestId: "request123",
          bloodType: "A+"
        })
      );
    });

    it("should skip duplicate notifications within 6-hour window", async () => {
      const existingNotification = { _id: "existing123" };
      Notification.findOne.mockResolvedValue(existingNotification);

      const result = await BroadcastService.notifyDonors([mockDonors[0]], mockRequest);

      expect(result.notified).toBe(0);
      expect(result.skipped).toBe(1);

      expect(Notification.findOne).toHaveBeenCalledWith({
        userId: "donor1",
        requestId: "request123",
        type: "urgent",
        createdAt: { $gte: expect.any(Date) }
      });
    });
  });

  describe("notifyHospitals", () => {
    const mockHospitals = [
      {
        _id: "hospital1",
        hospitalId: 1,
        name: "General Hospital",
        distanceKm: 3.0
      }
    ];

    const mockRequest = {
      _id: "request123",
      bloodType: "A+",
      hospitalId: "hospital2", // Different from mockHospitals[0]._id
      reviewedBy: { name: "City Hospital" },
      patientName: "John Doe"
    };

    it("should send notifications to nearby hospitals", async () => {
      Notification.findOne.mockResolvedValue(null);
      
      // Mock Notification constructor and save method
      const mockNotificationSave = jest.fn().mockResolvedValue();
      Notification.mockImplementation(() => ({
        save: mockNotificationSave
      }));

      // Mock ObjectId.equals method to return false (different hospital)
      mockHospitals[0]._id.equals = jest.fn().mockReturnValue(false);

      const result = await BroadcastService.notifyHospitals(mockHospitals, mockRequest);

      expect(result.notified).toBe(1);
      expect(result.skipped).toBe(0);

      expect(mockNotificationSave).toHaveBeenCalledTimes(1);
    });
  });
});