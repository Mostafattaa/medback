/**
 * Integration tests: Eligibility Unlock Flow
 * Requirements: 2.1-2.9
 */
const mongoose = require("mongoose");
const EligibilityService = require("../../eligibility.service");
const MedicalRecord = require("../../../models/medical-record.model");
const User = require("../../../models/user.model");
const NotificationService = require("../../notification.service");

jest.mock("../../../models/medical-record.model");
jest.mock("../../../models/user.model");
jest.mock("../../notification.service");

describe("Eligibility Unlock Flow", () => {
  const mockUserId = new mongoose.Types.ObjectId();

  const makeRecord = (overrides = {}) => ({
    _id: new mongoose.Types.ObjectId(),
    userId: {
      _id: mockUserId,
      firstName: "Jane",
      email: "jane@example.com",
      fcmToken: "fcm-token",
      notificationPreferences: { push: true },
    },
    bloodEligible: false,
    plasmaEligible: false,
    nextBloodEligibleDate: new Date(Date.now() - 1000), // past
    nextPlasmaEligibleDate: new Date(Date.now() - 1000), // past
    permanentlyDeferred: false,
    ...overrides,
  });

  beforeEach(() => {
    jest.clearAllMocks();
    NotificationService.sendPushWithPreferences.mockResolvedValue(true);
    NotificationService.createInAppNotification.mockResolvedValue({ _id: "notif1" });
    MedicalRecord.findByIdAndUpdate.mockResolvedValue({});
    MedicalRecord.findById.mockResolvedValue({
      bloodEligible: true,
      plasmaEligible: false,
    });
    User.findByIdAndUpdate.mockResolvedValue({});
  });

  describe("findBloodEligibleDonors", () => {
    it("queries records where nextBloodEligibleDate <= now and bloodEligible is false", async () => {
      MedicalRecord.find.mockReturnValue({
        populate: jest.fn().mockReturnThis(),
        lean: jest.fn().mockResolvedValue([makeRecord()]),
      });

      const results = await EligibilityService.findBloodEligibleDonors();

      expect(MedicalRecord.find).toHaveBeenCalledWith(
        expect.objectContaining({
          bloodEligible: false,
          permanentlyDeferred: false,
        })
      );
      expect(results).toHaveLength(1);
    });
  });

  describe("unlockEligibility", () => {
    it("sets bloodEligible true and updates user isAvailable", async () => {
      const record = makeRecord();

      await EligibilityService.unlockEligibility(record, "blood");

      expect(MedicalRecord.findByIdAndUpdate).toHaveBeenCalledWith(
        record._id,
        expect.objectContaining({ bloodEligible: true })
      );
      expect(User.findByIdAndUpdate).toHaveBeenCalledWith(
        mockUserId,
        expect.objectContaining({ isAvailable: expect.any(Boolean) })
      );
    });

    it("sets plasmaEligible true for plasma type", async () => {
      const record = makeRecord();
      MedicalRecord.findById.mockResolvedValue({ bloodEligible: false, plasmaEligible: true });

      await EligibilityService.unlockEligibility(record, "plasma");

      expect(MedicalRecord.findByIdAndUpdate).toHaveBeenCalledWith(
        record._id,
        expect.objectContaining({ plasmaEligible: true })
      );
    });
  });

  describe("sendEligibilityNotification", () => {
    it("sends push and in-app notification for blood eligibility", async () => {
      const user = makeRecord().userId;

      await EligibilityService.sendEligibilityNotification(user, ["blood"]);

      expect(NotificationService.sendPushWithPreferences).toHaveBeenCalledWith(
        user._id,
        user.fcmToken,
        expect.stringContaining("Eligible"),
        expect.stringContaining("blood"),
        expect.any(Object)
      );
      expect(NotificationService.createInAppNotification).toHaveBeenCalledWith(
        expect.objectContaining({ userId: user._id, type: "eligibility" })
      );
    });

    it("mentions both types when eligible for blood and plasma", async () => {
      const user = makeRecord().userId;

      await EligibilityService.sendEligibilityNotification(user, ["blood", "plasma"]);

      expect(NotificationService.sendPushWithPreferences).toHaveBeenCalledWith(
        expect.anything(),
        expect.anything(),
        expect.any(String),
        expect.stringContaining("blood and plasma"),
        expect.any(Object)
      );
    });
  });

  describe("processEligibilityUnlocks", () => {
    it("processes blood and plasma eligible donors and returns summary", async () => {
      const record = makeRecord();
      MedicalRecord.find.mockReturnValue({
        populate: jest.fn().mockReturnThis(),
        lean: jest.fn().mockResolvedValue([record]),
      });

      const summary = await EligibilityService.processEligibilityUnlocks();

      expect(summary).toMatchObject({
        bloodEligibleFound: expect.any(Number),
        plasmaEligibleFound: expect.any(Number),
        totalProcessed: expect.any(Number),
      });
    });
  });
});
