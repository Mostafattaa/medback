/**
 * Integration tests: Notification Preferences Enforcement
 * Requirements: 15.1-15.10
 */
const mongoose = require("mongoose");
const NotificationService = require("../../notification.service");
const User = require("../../../models/user.model");
const Notification = require("../../../models/notification.model");

jest.mock("../../../models/user.model");
jest.mock("../../../models/notification.model");

// Mock Firebase admin
jest.mock("firebase-admin", () => ({
  apps: [],
  initializeApp: jest.fn(),
  credential: { cert: jest.fn() },
  messaging: () => ({
    send: jest.fn().mockResolvedValue("message-id"),
    sendEachForMulticast: jest.fn().mockResolvedValue({ successCount: 1, failureCount: 0 }),
  }),
}));

describe("Notification Preferences Enforcement", () => {
  const userId = new mongoose.Types.ObjectId();

  beforeEach(() => {
    jest.clearAllMocks();
    Notification.findOne.mockReturnValue({
      sort: jest.fn().mockReturnThis(),
      lean: jest.fn().mockResolvedValue(null),
    });
    const mockSave = jest.fn().mockResolvedValue({});
    Notification.mockImplementation(() => ({ save: mockSave }));
  });

  describe("sendEmailWithPreferences", () => {
    it("sends email when email preference is enabled", async () => {
      User.findById.mockReturnValue({
        select: jest.fn().mockReturnThis(),
        lean: jest.fn().mockResolvedValue({
          notificationPreferences: { email: true },
        }),
      });

      // Mock the internal sendEmail
      jest.spyOn(NotificationService, "sendEmail").mockResolvedValue(true);

      const result = await NotificationService.sendEmailWithPreferences(
        userId, "test@example.com", "Subject", "template", {}
      );

      expect(result).toBe(true);
      expect(NotificationService.sendEmail).toHaveBeenCalled();
    });

    it("skips email when email preference is disabled", async () => {
      User.findById.mockReturnValue({
        select: jest.fn().mockReturnThis(),
        lean: jest.fn().mockResolvedValue({
          notificationPreferences: { email: false },
        }),
      });

      jest.spyOn(NotificationService, "sendEmail").mockResolvedValue(true);

      const result = await NotificationService.sendEmailWithPreferences(
        userId, "test@example.com", "Subject", "template", {}
      );

      expect(result).toBe(false);
      expect(NotificationService.sendEmail).not.toHaveBeenCalled();
    });
  });

  describe("sendPushWithPreferences", () => {
    it("sends push when push preference is enabled", async () => {
      User.findById.mockReturnValue({
        select: jest.fn().mockReturnThis(),
        lean: jest.fn().mockResolvedValue({
          notificationPreferences: { push: true },
        }),
      });

      jest.spyOn(NotificationService, "sendPushNotification").mockResolvedValue("msg-id");

      const result = await NotificationService.sendPushWithPreferences(
        userId, "fcm-token", "Title", "Body", {}
      );

      expect(result).toBe(true);
    });

    it("skips push when push preference is disabled", async () => {
      User.findById.mockReturnValue({
        select: jest.fn().mockReturnThis(),
        lean: jest.fn().mockResolvedValue({
          notificationPreferences: { push: false },
        }),
      });

      jest.spyOn(NotificationService, "sendPushNotification").mockResolvedValue("msg-id");

      const result = await NotificationService.sendPushWithPreferences(
        userId, "fcm-token", "Title", "Body", {}
      );

      expect(result).toBe(false);
      expect(NotificationService.sendPushNotification).not.toHaveBeenCalled();
    });
  });

  describe("isUrgentAlertsEnabled", () => {
    it("returns true when urgentAlerts preference is enabled", async () => {
      User.findById.mockReturnValue({
        select: jest.fn().mockReturnThis(),
        lean: jest.fn().mockResolvedValue({
          notificationPreferences: { urgentAlerts: true },
        }),
      });

      const result = await NotificationService.isUrgentAlertsEnabled(userId);
      expect(result).toBe(true);
    });

    it("returns false when urgentAlerts preference is disabled", async () => {
      User.findById.mockReturnValue({
        select: jest.fn().mockReturnThis(),
        lean: jest.fn().mockResolvedValue({
          notificationPreferences: { urgentAlerts: false },
        }),
      });

      const result = await NotificationService.isUrgentAlertsEnabled(userId);
      expect(result).toBe(false);
    });

    it("returns false when user not found", async () => {
      User.findById.mockReturnValue({
        select: jest.fn().mockReturnThis(),
        lean: jest.fn().mockResolvedValue(null),
      });

      const result = await NotificationService.isUrgentAlertsEnabled(userId);
      expect(result).toBe(false);
    });
  });

  describe("createInAppNotification (always created regardless of preferences)", () => {
    it("creates in-app notification regardless of push/email preferences", async () => {
      const mockSave = jest.fn().mockResolvedValue({});
      Notification.mockImplementation(() => ({ save: mockSave }));

      const result = await NotificationService.createInAppNotification({
        userId,
        objective: "Test notification",
        type: "general",
      });

      expect(mockSave).toHaveBeenCalled();
      expect(result).not.toBeNull();
    });

    it("prevents duplicate unread in-app notifications within 1h", async () => {
      Notification.findOne.mockReturnValue({
        sort: jest.fn().mockReturnThis(),
        lean: jest.fn().mockResolvedValue({ _id: "existing", isRead: false }),
      });

      const result = await NotificationService.createInAppNotification({
        userId,
        objective: "Test notification",
        type: "general",
      });

      expect(result).toBeNull();
    });

    it("allows duplicate when existing notification is read", async () => {
      Notification.findOne.mockReturnValue({
        sort: jest.fn().mockReturnThis(),
        lean: jest.fn().mockResolvedValue({ _id: "existing", isRead: true }),
      });
      const mockSave = jest.fn().mockResolvedValue({});
      Notification.mockImplementation(() => ({ save: mockSave }));

      const result = await NotificationService.createInAppNotification({
        userId,
        objective: "Test notification",
        type: "general",
      });

      expect(mockSave).toHaveBeenCalled();
    });
  });
});
