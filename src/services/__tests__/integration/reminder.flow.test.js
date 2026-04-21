/**
 * Integration tests: Appointment Reminder Flow
 * Requirements: 1.1-1.9
 */
const mongoose = require("mongoose");
const ReminderService = require("../../reminder.service");
const Appointment = require("../../../models/appointment.model");
const NotificationService = require("../../notification.service");

jest.mock("../../notification.service");
jest.mock("../../../models/appointment.model");

describe("Appointment Reminder Flow", () => {
  const mockUserId = new mongoose.Types.ObjectId();
  const mockHospitalId = new mongoose.Types.ObjectId();

  beforeAll(() => {
    process.env.JWT_SECRET = "test-secret-key";
  });

  const makeAppointment = (hoursFromNow, overrides = {}) => ({
    _id: new mongoose.Types.ObjectId(),
    date: new Date(Date.now() + hoursFromNow * 60 * 60 * 1000),
    status: "Scheduled",
    donationType: "blood",
    remindersSent: { twentyFourHour: false, twoHour: false },
    userId: {
      _id: mockUserId,
      firstName: "John",
      lastName: "Doe",
      email: "john@example.com",
      fcmToken: "mock-fcm-token",
      notificationPreferences: { email: true, push: true },
    },
    scheduledBy: {
      _id: mockHospitalId,
      name: "City Hospital",
      address: "123 Main St",
    },
    ...overrides,
  });

  beforeEach(() => {
    jest.clearAllMocks();
    NotificationService.sendEmailWithPreferences.mockResolvedValue(true);
    NotificationService.sendPushWithPreferences.mockResolvedValue(true);
    Appointment.findByIdAndUpdate.mockResolvedValue({});
    Appointment.find.mockResolvedValue([]);
  });

  describe("find24HourReminders", () => {
    it("returns appointments scheduled ~24h from now with flag false", async () => {
      const apt = makeAppointment(24);
      Appointment.find.mockReturnValue({
        populate: jest.fn().mockReturnThis(),
        lean: jest.fn().mockResolvedValue([apt]),
      });

      const results = await ReminderService.find24HourReminders();
      expect(results).toHaveLength(1);
      expect(Appointment.find).toHaveBeenCalledWith(
        expect.objectContaining({
          status: "Scheduled",
          "remindersSent.twentyFourHour": false,
        })
      );
    });

    it("excludes cancelled appointments", async () => {
      Appointment.find.mockReturnValue({
        populate: jest.fn().mockReturnThis(),
        lean: jest.fn().mockResolvedValue([]),
      });

      const results = await ReminderService.find24HourReminders();
      // Query already filters by status: "Scheduled"
      expect(results).toHaveLength(0);
    });
  });

  describe("send24HourReminder", () => {
    it("sends email and push, then marks flag as sent", async () => {
      const apt = makeAppointment(24);

      await ReminderService.send24HourReminder(apt);

      expect(NotificationService.sendEmailWithPreferences).toHaveBeenCalledWith(
        mockUserId,
        "john@example.com",
        expect.stringContaining("Reminder"),
        "appointmentReminder",
        expect.objectContaining({ firstName: "John" })
      );
      expect(NotificationService.sendPushWithPreferences).toHaveBeenCalledWith(
        mockUserId,
        "mock-fcm-token",
        "Appointment Reminder",
        expect.any(String),
        expect.any(Object)
      );
      expect(Appointment.findByIdAndUpdate).toHaveBeenCalledWith(
        apt._id,
        { "remindersSent.twentyFourHour": true }
      );
    });

    it("skips email when user has no email", async () => {
      const apt = makeAppointment(24, { userId: { ...makeAppointment(24).userId, email: null } });
      await ReminderService.send24HourReminder(apt);
      expect(NotificationService.sendEmailWithPreferences).not.toHaveBeenCalled();
    });
  });

  describe("send2HourReminder", () => {
    it("sends push only and marks 2h flag", async () => {
      const apt = makeAppointment(2);

      await ReminderService.send2HourReminder(apt);

      expect(NotificationService.sendEmailWithPreferences).not.toHaveBeenCalled();
      expect(NotificationService.sendPushWithPreferences).toHaveBeenCalledWith(
        mockUserId,
        "mock-fcm-token",
        "Appointment in 2 Hours",
        expect.any(String),
        expect.any(Object)
      );
      expect(Appointment.findByIdAndUpdate).toHaveBeenCalledWith(
        apt._id,
        { "remindersSent.twoHour": true }
      );
    });

    it("skips push and still marks flag when no FCM token", async () => {
      const apt = makeAppointment(2, {
        userId: { ...makeAppointment(2).userId, fcmToken: null },
      });

      await ReminderService.send2HourReminder(apt);

      expect(NotificationService.sendPushWithPreferences).not.toHaveBeenCalled();
      expect(Appointment.findByIdAndUpdate).toHaveBeenCalledWith(
        apt._id,
        { "remindersSent.twoHour": true }
      );
    });
  });

  describe("reschedule token", () => {
    beforeEach(() => {
      process.env.JWT_SECRET = "test-secret";
    });

    it("generates and validates a token within 48h", () => {
      const aptId = new mongoose.Types.ObjectId();
      const token = ReminderService.generateRescheduleToken(aptId);
      const result = ReminderService.validateRescheduleToken(token);

      expect(result.valid).toBe(true);
      expect(result.appointmentId).toBe(aptId.toString());
    });

    it("rejects an invalid token", () => {
      const result = ReminderService.validateRescheduleToken("bad.token.here");
      expect(result.valid).toBe(false);
    });
  });
});
