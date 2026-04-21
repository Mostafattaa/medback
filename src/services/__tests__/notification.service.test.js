const NotificationService = require("../notification.service");
const Notification = require("../../models/notification.model");
const User = require("../../models/user.model");

// Mock the models
jest.mock("../../models/notification.model");
jest.mock("../../models/user.model");

describe("NotificationService", () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  describe("checkDuplicateNotification", () => {
    it("should return existing notification if found within 1-hour window", async () => {
      const mockNotification = {
        _id: "notification123",
        userId: "user123",
        objective: "Test notification",
        requestId: "request123",
        isRead: false,
        createdAt: new Date()
      };

      Notification.findOne.mockReturnValue({
        sort: jest.fn().mockReturnValue({
          lean: jest.fn().mockResolvedValue(mockNotification)
        })
      });

      const result = await NotificationService.checkDuplicateNotification(
        "user123",
        "Test notification",
        "request123"
      );

      expect(result).toEqual(mockNotification);
      expect(Notification.findOne).toHaveBeenCalledWith({
        userId: "user123",
        objective: "Test notification",
        requestId: "request123",
        createdAt: { $gte: expect.any(Date) }
      });
    });

    it("should return null if no duplicate found", async () => {
      Notification.findOne.mockReturnValue({
        sort: jest.fn().mockReturnValue({
          lean: jest.fn().mockResolvedValue(null)
        })
      });

      const result = await NotificationService.checkDuplicateNotification(
        "user123",
        "Test notification",
        "request123"
      );

      expect(result).toBeNull();
    });

    it("should handle query without requestId", async () => {
      Notification.findOne.mockReturnValue({
        sort: jest.fn().mockReturnValue({
          lean: jest.fn().mockResolvedValue(null)
        })
      });

      await NotificationService.checkDuplicateNotification(
        "user123",
        "Test notification"
      );

      expect(Notification.findOne).toHaveBeenCalledWith({
        userId: "user123",
        objective: "Test notification",
        createdAt: { $gte: expect.any(Date) }
      });
    });
  });

  describe("checkUrgentBroadcastDuplicate", () => {
    it("should return true if duplicate urgent broadcast exists within 6-hour window", async () => {
      const mockNotification = {
        _id: "notification123",
        userId: "user123",
        requestId: "request123",
        type: "urgent",
        createdAt: new Date()
      };

      Notification.findOne.mockReturnValue({
        lean: jest.fn().mockResolvedValue(mockNotification)
      });

      const result = await NotificationService.checkUrgentBroadcastDuplicate(
        "user123",
        "request123"
      );

      expect(result).toBe(true);
      expect(Notification.findOne).toHaveBeenCalledWith({
        userId: "user123",
        requestId: "request123",
        type: "urgent",
        createdAt: { $gte: expect.any(Date) }
      });
    });

    it("should return false if no duplicate found", async () => {
      Notification.findOne.mockReturnValue({
        lean: jest.fn().mockResolvedValue(null)
      });

      const result = await NotificationService.checkUrgentBroadcastDuplicate(
        "user123",
        "request123"
      );

      expect(result).toBe(false);
    });
  });

  describe("createInAppNotification", () => {
    it("should prevent duplicate if existing unread notification found", async () => {
      const existingNotification = {
        _id: "existing123",
        userId: "user123",
        objective: "Test notification",
        isRead: false,
        createdAt: new Date()
      };

      // Mock checkDuplicateNotification to return existing unread notification
      jest.spyOn(NotificationService, "checkDuplicateNotification")
        .mockResolvedValue(existingNotification);

      const result = await NotificationService.createInAppNotification({
        userId: "user123",
        objective: "Test notification",
        requestId: "request123"
      });

      expect(result).toBeNull();
      expect(NotificationService.checkDuplicateNotification).toHaveBeenCalledWith(
        "user123",
        "Test notification",
        "request123"
      );
    });

    it("should allow duplicate if existing notification is read", async () => {
      const existingNotification = {
        _id: "existing123",
        userId: "user123",
        objective: "Test notification",
        isRead: true,
        createdAt: new Date()
      };

      const mockNewNotification = {
        _id: "new123",
        userId: "user123",
        objective: "Test notification",
        save: jest.fn().mockResolvedValue(true)
      };

      // Mock checkDuplicateNotification to return existing read notification
      jest.spyOn(NotificationService, "checkDuplicateNotification")
        .mockResolvedValue(existingNotification);

      // Mock Notification constructor
      Notification.mockImplementation(() => mockNewNotification);

      const result = await NotificationService.createInAppNotification({
        userId: "user123",
        objective: "Test notification",
        requestId: "request123"
      });

      expect(result).toEqual(mockNewNotification);
      expect(mockNewNotification.save).toHaveBeenCalled();
    });

    it("should create notification if no duplicate found", async () => {
      const mockNewNotification = {
        _id: "new123",
        userId: "user123",
        objective: "Test notification",
        save: jest.fn().mockResolvedValue(true)
      };

      // Mock checkDuplicateNotification to return null
      jest.spyOn(NotificationService, "checkDuplicateNotification")
        .mockResolvedValue(null);

      // Mock Notification constructor
      Notification.mockImplementation(() => mockNewNotification);

      const result = await NotificationService.createInAppNotification({
        userId: "user123",
        objective: "Test notification",
        requestId: "request123"
      });

      expect(result).toEqual(mockNewNotification);
      expect(mockNewNotification.save).toHaveBeenCalled();
    });
  });

  describe("isUrgentAlertsEnabled", () => {
    it("should return true if urgent alerts are enabled", async () => {
      const mockUser = {
        _id: "user123",
        notificationPreferences: {
          urgentAlerts: true
        }
      };

      User.findById.mockReturnValue({
        select: jest.fn().mockReturnValue({
          lean: jest.fn().mockResolvedValue(mockUser)
        })
      });

      const result = await NotificationService.isUrgentAlertsEnabled("user123");

      expect(result).toBe(true);
      expect(User.findById).toHaveBeenCalledWith("user123");
    });

    it("should return false if urgent alerts are disabled", async () => {
      const mockUser = {
        _id: "user123",
        notificationPreferences: {
          urgentAlerts: false
        }
      };

      User.findById.mockReturnValue({
        select: jest.fn().mockReturnValue({
          lean: jest.fn().mockResolvedValue(mockUser)
        })
      });

      const result = await NotificationService.isUrgentAlertsEnabled("user123");

      expect(result).toBe(false);
    });

    it("should return false if user not found", async () => {
      User.findById.mockReturnValue({
        select: jest.fn().mockReturnValue({
          lean: jest.fn().mockResolvedValue(null)
        })
      });

      const result = await NotificationService.isUrgentAlertsEnabled("user123");

      expect(result).toBe(false);
    });

    it("should default to true if urgentAlerts preference is undefined", async () => {
      const mockUser = {
        _id: "user123",
        notificationPreferences: {}
      };

      User.findById.mockReturnValue({
        select: jest.fn().mockReturnValue({
          lean: jest.fn().mockResolvedValue(mockUser)
        })
      });

      const result = await NotificationService.isUrgentAlertsEnabled("user123");

      expect(result).toBe(true);
    });
  });
});