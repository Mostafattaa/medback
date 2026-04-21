/**
 * Integration tests: Urgent Broadcast Flow
 * Requirements: 3.1-3.13
 */
const mongoose = require("mongoose");
const BroadcastService = require("../../broadcast.service");
const User = require("../../../models/user.model");
const Hospital = require("../../../models/hospital.model");
const Notification = require("../../../models/notification.model");
const NotificationService = require("../../notification.service");

jest.mock("../../../models/user.model");
jest.mock("../../../models/hospital.model");
jest.mock("../../../models/notification.model");
jest.mock("../../notification.service");

describe("Urgent Broadcast Flow", () => {
  const mockLocation = { type: "Point", coordinates: [31.24, 30.06] };
  const mockRequestId = new mongoose.Types.ObjectId();

  const makeRequest = (overrides = {}) => ({
    _id: mockRequestId,
    bloodType: "A+",
    isUrgent: true,
    location: mockLocation,
    hospitalId: new mongoose.Types.ObjectId(),
    ...overrides,
  });

  const makeDonor = (bloodType = "A+", distance = 5000) => ({
    _id: new mongoose.Types.ObjectId(),
    fcmToken: "fcm-token",
    isAvailable: true,
    distance,
    distanceKm: distance / 1000,
    isExactMatch: bloodType === "A+",
    medicalRecord: {
      bloodType,
      bloodEligible: true,
      plasmaEligible: false,
    },
    notificationPreferences: { push: true, urgentAlerts: true },
  });

  beforeEach(() => {
    jest.clearAllMocks();
    NotificationService.checkUrgentBroadcastDuplicate.mockResolvedValue(false);
    NotificationService.createInAppNotification.mockResolvedValue({ _id: "notif1" });
    NotificationService.sendPushWithPreferences.mockResolvedValue(true);
    Notification.findOne.mockResolvedValue(null);
    const mockSave = jest.fn().mockResolvedValue({});
    Notification.mockImplementation(() => ({ save: mockSave }));
  });

  describe("isCompatibleBloodType", () => {
    it("O- is compatible with all blood types (universal donor)", () => {
      const allTypes = ["O-", "O+", "A-", "A+", "B-", "B+", "AB-", "AB+"];
      allTypes.forEach((type) => {
        expect(BroadcastService.isCompatibleBloodType("O-", type)).toBe(true);
      });
    });

    it("AB+ can only donate to AB+", () => {
      expect(BroadcastService.isCompatibleBloodType("AB+", "AB+")).toBe(true);
      expect(BroadcastService.isCompatibleBloodType("AB+", "A+")).toBe(false);
      expect(BroadcastService.isCompatibleBloodType("AB+", "O-")).toBe(false);
    });

    it("A+ can donate to A+ and AB+", () => {
      expect(BroadcastService.isCompatibleBloodType("A+", "A+")).toBe(true);
      expect(BroadcastService.isCompatibleBloodType("A+", "AB+")).toBe(true);
      expect(BroadcastService.isCompatibleBloodType("A+", "B+")).toBe(false);
    });
  });

  describe("notifyDonors", () => {
    it("sends push and in-app notification to matching donors", async () => {
      const donors = [makeDonor("A+", 3000), makeDonor("O-", 5000)];
      const request = makeRequest();

      const result = await BroadcastService.notifyDonors(donors, request);

      expect(result.notified).toBe(2);
      expect(result.skipped).toBe(0);
      expect(NotificationService.createInAppNotification).toHaveBeenCalledTimes(2);
      expect(NotificationService.sendPushWithPreferences).toHaveBeenCalledTimes(2);
    });

    it("skips donors with duplicate notifications within 6h window", async () => {
      NotificationService.checkUrgentBroadcastDuplicate.mockResolvedValue(true);
      const donors = [makeDonor("A+")];
      const request = makeRequest();

      const result = await BroadcastService.notifyDonors(donors, request);

      expect(result.notified).toBe(0);
      expect(result.skipped).toBe(1);
      expect(NotificationService.createInAppNotification).not.toHaveBeenCalled();
    });
  });

  describe("broadcastUrgentRequest", () => {
    it("throws if request is not urgent", async () => {
      const request = makeRequest({ isUrgent: false });
      await expect(BroadcastService.broadcastUrgentRequest(request)).rejects.toThrow(
        "not marked as urgent"
      );
    });

    it("throws if location is missing", async () => {
      const request = makeRequest({ location: null });
      await expect(BroadcastService.broadcastUrgentRequest(request)).rejects.toThrow(
        "location is required"
      );
    });

    it("returns summary with donor and hospital counts", async () => {
      User.aggregate.mockResolvedValue([makeDonor("A+")]);
      Hospital.aggregate.mockResolvedValue([]);

      const result = await BroadcastService.broadcastUrgentRequest(makeRequest());

      expect(result.success).toBe(true);
      expect(result).toHaveProperty("donorsNotified");
      expect(result).toHaveProperty("hospitalsNotified");
    });
  });
});
