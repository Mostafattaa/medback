const jwt = require("jsonwebtoken");
const ReminderService = require("../reminder.service");
const Appointment = require("../../models/appointment.model");
const User = require("../../models/user.model");
const Hospital = require("../../models/hospital.model");
const NotificationService = require("../notification.service");
const sendEmail = require("../../utils/email");

// Mock dependencies
jest.mock("../../models/appointment.model");
jest.mock("../../models/user.model");
jest.mock("../../models/hospital.model");
jest.mock("../notification.service");
jest.mock("../../utils/email");
jest.mock("jsonwebtoken");

describe("ReminderService", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    process.env.JWT_SECRET = "test-secret";
    process.env.FRONTEND_URL = "http://localhost:3000";
  });

  describe("find24HourReminders", () => {
    it("should find appointments 24 hours away with correct filters", async () => {
      const mockAppointments = [
        {
          _id: "appointment1",
          date: new Date(Date.now() + 24 * 60 * 60 * 1000),
          status: "Scheduled",
          remindersSent: { twentyFourHour: false },
          userId: { firstName: "John", email: "john@test.com" },
          scheduledBy: { name: "Test Hospital" }
        }
      ];

      const mockQuery = {
        populate: jest.fn().mockReturnThis(),
        lean: jest.fn().mockResolvedValue(mockAppointments)
      };
      Appointment.find.mockReturnValue(mockQuery);

      const result = await ReminderService.find24HourReminders();

      expect(Appointment.find).toHaveBeenCalledWith({
        date: {
          $gte: expect.any(Date),
          $lte: expect.any(Date)
        },
        status: "Scheduled",
        "remindersSent.twentyFourHour": false
      });
      expect(result).toEqual(mockAppointments);
    });

    it("should handle errors gracefully", async () => {
      Appointment.find.mockImplementation(() => {
        throw new Error("Database error");
      });

      await expect(ReminderService.find24HourReminders()).rejects.toThrow("Database error");
    });
  });

  describe("find2HourReminders", () => {
    it("should find appointments 2 hours away with correct filters", async () => {
      const mockAppointments = [
        {
          _id: "appointment1",
          date: new Date(Date.now() + 2 * 60 * 60 * 1000),
          status: "Scheduled",
          remindersSent: { twoHour: false },
          userId: { firstName: "John", fcmToken: "token123" },
          scheduledBy: { name: "Test Hospital" }
        }
      ];

      const mockQuery = {
        populate: jest.fn().mockReturnThis(),
        lean: jest.fn().mockResolvedValue(mockAppointments)
      };
      Appointment.find.mockReturnValue(mockQuery);

      const result = await ReminderService.find2HourReminders();

      expect(Appointment.find).toHaveBeenCalledWith({
        date: {
          $gte: expect.any(Date),
          $lte: expect.any(Date)
        },
        status: "Scheduled",
        "remindersSent.twoHour": false
      });
      expect(result).toEqual(mockAppointments);
    });
  });

  describe("send24HourReminder", () => {
    const mockAppointment = {
      _id: "appointment1",
      date: new Date(Date.now() + 24 * 60 * 60 * 1000),
      userId: {
        _id: "user1",
        firstName: "John",
        email: "john@test.com",
        fcmToken: "token123",
        notificationPreferences: { email: true, push: true }
      },
      scheduledBy: {
        name: "Test Hospital",
        address: "123 Test St"
      }
    };

    beforeEach(() => {
      jwt.sign.mockReturnValue("mock-token");
      Appointment.findByIdAndUpdate.mockResolvedValue({});
    });

    it("should send both email and push notification when preferences allow", async () => {
      sendEmail.mockResolvedValue({});
      NotificationService.sendPushNotification.mockResolvedValue({});

      await ReminderService.send24HourReminder(mockAppointment);

      expect(NotificationService.sendEmailWithPreferences).toHaveBeenCalledWith(
        "user1",
        "john@test.com",
        expect.stringContaining("Appointment Reminder"),
        "appointmentReminder",
        expect.objectContaining({
          firstName: "John",
          hospitalName: "Test Hospital",
          hospitalAddress: "123 Test St",
          rescheduleLink: expect.stringContaining("reschedule/mock-token")
        })
      );

      expect(NotificationService.sendPushWithPreferences).toHaveBeenCalledWith(
        "user1",
        "token123",
        "Appointment Reminder",
        expect.stringContaining("Test Hospital"),
        expect.objectContaining({
          type: "appointment_reminder",
          appointmentId: "appointment1"
        })
      );

      expect(Appointment.findByIdAndUpdate).toHaveBeenCalledWith("appointment1", {
        "remindersSent.twentyFourHour": true
      });
    });

    it("should skip email when email preference is disabled", async () => {
      const appointmentWithEmailDisabled = {
        ...mockAppointment,
        userId: {
          ...mockAppointment.userId,
          notificationPreferences: { email: false, push: true }
        }
      };

      await ReminderService.send24HourReminder(appointmentWithEmailDisabled);

      expect(NotificationService.sendEmailWithPreferences).toHaveBeenCalled();
      expect(NotificationService.sendPushWithPreferences).toHaveBeenCalled();
    });

    it("should skip push notification when push preference is disabled", async () => {
      const appointmentWithPushDisabled = {
        ...mockAppointment,
        userId: {
          ...mockAppointment.userId,
          notificationPreferences: { email: true, push: false }
        }
      };

      await ReminderService.send24HourReminder(appointmentWithPushDisabled);

      expect(NotificationService.sendEmailWithPreferences).toHaveBeenCalled();
      expect(NotificationService.sendPushWithPreferences).toHaveBeenCalled();
    });

    it("should handle missing user or hospital gracefully", async () => {
      const appointmentWithoutUser = {
        ...mockAppointment,
        userId: null
      };

      await ReminderService.send24HourReminder(appointmentWithoutUser);

      expect(NotificationService.sendEmailWithPreferences).not.toHaveBeenCalled();
      expect(NotificationService.sendPushWithPreferences).not.toHaveBeenCalled();
      expect(Appointment.findByIdAndUpdate).not.toHaveBeenCalled();
    });

    it("should continue processing even if email fails", async () => {
      sendEmail.mockRejectedValue(new Error("Email failed"));
      NotificationService.sendPushNotification.mockResolvedValue({});

      await ReminderService.send24HourReminder(mockAppointment);

      expect(NotificationService.sendPushWithPreferences).toHaveBeenCalled();
      expect(Appointment.findByIdAndUpdate).toHaveBeenCalled();
    });
  });

  describe("send2HourReminder", () => {
    const mockAppointment = {
      _id: "appointment1",
      date: new Date(Date.now() + 2 * 60 * 60 * 1000),
      userId: {
        _id: "user1",
        firstName: "John",
        fcmToken: "token123",
        notificationPreferences: { push: true }
      },
      scheduledBy: {
        name: "Test Hospital"
      }
    };

    beforeEach(() => {
      Appointment.findByIdAndUpdate.mockResolvedValue({});
    });

    it("should send push notification when preferences allow", async () => {
      NotificationService.sendPushNotification.mockResolvedValue({});

      await ReminderService.send2HourReminder(mockAppointment);

      expect(NotificationService.sendPushWithPreferences).toHaveBeenCalledWith(
        "user1",
        "token123",
        "Appointment in 2 Hours",
        expect.stringContaining("Test Hospital"),
        expect.objectContaining({
          type: "appointment_reminder_2h",
          appointmentId: "appointment1"
        })
      );

      expect(Appointment.findByIdAndUpdate).toHaveBeenCalledWith("appointment1", {
        "remindersSent.twoHour": true
      });
    });

    it("should skip notification when push preference is disabled", async () => {
      const appointmentWithPushDisabled = {
        ...mockAppointment,
        userId: {
          ...mockAppointment.userId,
          notificationPreferences: { push: false }
        }
      };

      await ReminderService.send2HourReminder(appointmentWithPushDisabled);

      expect(NotificationService.sendPushWithPreferences).toHaveBeenCalled();
      expect(Appointment.findByIdAndUpdate).toHaveBeenCalledWith("appointment1", {
        "remindersSent.twoHour": true
      });
    });

    it("should skip notification when no FCM token", async () => {
      const appointmentWithoutToken = {
        ...mockAppointment,
        userId: {
          ...mockAppointment.userId,
          fcmToken: null
        }
      };

      await ReminderService.send2HourReminder(appointmentWithoutToken);

      expect(NotificationService.sendPushWithPreferences).not.toHaveBeenCalled();
      expect(Appointment.findByIdAndUpdate).toHaveBeenCalledWith("appointment1", {
        "remindersSent.twoHour": true
      });
    });
  });

  describe("generateRescheduleToken", () => {
    it("should generate a valid JWT token with correct payload", () => {
      const appointmentId = "appointment123";
      jwt.sign.mockReturnValue("mock-jwt-token");

      const result = ReminderService.generateRescheduleToken(appointmentId);

      expect(jwt.sign).toHaveBeenCalledWith(
        {
          appointmentId: "appointment123",
          type: "reschedule",
          iat: expect.any(Number)
        },
        "test-secret",
        { expiresIn: "48h" }
      );
      expect(result).toBe("mock-jwt-token");
    });

    it("should handle errors gracefully", () => {
      jwt.sign.mockImplementation(() => {
        throw new Error("JWT error");
      });

      expect(() => ReminderService.generateRescheduleToken("appointment123"))
        .toThrow("JWT error");
    });
  });

  describe("validateRescheduleToken", () => {
    it("should return valid result for correct token", () => {
      jwt.verify.mockReturnValue({
        appointmentId: "appointment123",
        type: "reschedule"
      });

      const result = ReminderService.validateRescheduleToken("valid-token");

      expect(result).toEqual({
        valid: true,
        appointmentId: "appointment123"
      });
    });

    it("should return invalid result for wrong token type", () => {
      jwt.verify.mockReturnValue({
        appointmentId: "appointment123",
        type: "access"
      });

      const result = ReminderService.validateRescheduleToken("wrong-type-token");

      expect(result).toEqual({
        valid: false,
        error: "Invalid token type"
      });
    });

    it("should handle expired token", () => {
      const expiredError = new Error("Token expired");
      expiredError.name = "TokenExpiredError";
      jwt.verify.mockImplementation(() => {
        throw expiredError;
      });

      const result = ReminderService.validateRescheduleToken("expired-token");

      expect(result).toEqual({
        valid: false,
        error: "Token has expired"
      });
    });

    it("should handle invalid token", () => {
      const invalidError = new Error("Invalid token");
      invalidError.name = "JsonWebTokenError";
      jwt.verify.mockImplementation(() => {
        throw invalidError;
      });

      const result = ReminderService.validateRescheduleToken("invalid-token");

      expect(result).toEqual({
        valid: false,
        error: "Invalid token"
      });
    });
  });

  describe("getPreparationTips", () => {
    it("should return HTML formatted preparation tips", () => {
      const result = ReminderService.getPreparationTips();

      expect(result).toContain("<li>Drink at least 500 ml of water before donation</li>");
      expect(result).toContain("<li>Eat iron-rich foods in the 24 hours before donation (beans, red meat, spinach)</li>");
      expect(result).toContain("<li>Get at least 7 hours of sleep the night before</li>");
      expect(result).toContain("<li>Avoid fatty foods and alcohol on the day of donation</li>");
    });
  });

  describe("getItemsToBring", () => {
    it("should return HTML formatted items list", () => {
      const result = ReminderService.getItemsToBring();

      expect(result).toContain("<li>Valid National ID or Passport</li>");
      expect(result).toContain("<li>Comfortable clothing with sleeves that roll up easily</li>");
      expect(result).toContain("<li>List of any current medications</li>");
      expect(result).toContain("<li>A light snack and water for after the donation</li>");
    });
  });
});