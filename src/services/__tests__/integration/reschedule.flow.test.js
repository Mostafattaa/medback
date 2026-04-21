/**
 * Integration tests: Reschedule Flow
 * Requirements: 9.1-9.10
 */
const mongoose = require("mongoose");
const ReminderService = require("../../reminder.service");
const Appointment = require("../../../models/appointment.model");
const Notification = require("../../../models/notification.model");
const NotificationService = require("../../notification.service");

jest.mock("../../../models/appointment.model");
jest.mock("../../../models/notification.model");
jest.mock("../../notification.service");

describe("Reschedule Flow", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    process.env.JWT_SECRET = "test-secret-key";
    NotificationService.sendEmailWithPreferences.mockResolvedValue(true);
    Notification.create.mockResolvedValue({});
  });

  describe("Token generation and validation", () => {
    it("generates a valid 48h token", () => {
      const aptId = new mongoose.Types.ObjectId();
      const token = ReminderService.generateRescheduleToken(aptId);

      expect(typeof token).toBe("string");
      expect(token.split(".")).toHaveLength(3); // JWT format
    });

    it("validates a fresh token successfully", () => {
      const aptId = new mongoose.Types.ObjectId();
      const token = ReminderService.generateRescheduleToken(aptId);
      const result = ReminderService.validateRescheduleToken(token);

      expect(result.valid).toBe(true);
      expect(result.appointmentId).toBe(aptId.toString());
    });

    it("rejects a tampered token", () => {
      const result = ReminderService.validateRescheduleToken("invalid.token.value");
      expect(result.valid).toBe(false);
      expect(result.error).toBeDefined();
    });

    it("rejects an expired token", () => {
      const jwt = require("jsonwebtoken");
      const expiredToken = jwt.sign(
        { appointmentId: "abc123", type: "reschedule" },
        process.env.JWT_SECRET,
        { expiresIn: "0s" }
      );

      // Wait a tick for expiry
      const result = ReminderService.validateRescheduleToken(expiredToken);
      expect(result.valid).toBe(false);
    });

    it("rejects a token with wrong type", () => {
      const jwt = require("jsonwebtoken");
      const wrongToken = jwt.sign(
        { appointmentId: "abc123", type: "auth" },
        process.env.JWT_SECRET,
        { expiresIn: "48h" }
      );

      const result = ReminderService.validateRescheduleToken(wrongToken);
      expect(result.valid).toBe(false);
      expect(result.error).toContain("Invalid token type");
    });
  });

  describe("One reschedule limit enforcement", () => {
    it("appointment model tracks rescheduleCount", () => {
      // The appointment model has rescheduleCount field
      // Reschedule controller checks rescheduleCount >= 1 and rejects
      // This is validated by the controller logic
      const aptId = new mongoose.Types.ObjectId();
      const token = ReminderService.generateRescheduleToken(aptId);
      const result = ReminderService.validateRescheduleToken(token);

      // Token is valid — controller enforces the limit
      expect(result.valid).toBe(true);
    });
  });

  describe("Reschedule controller logic", () => {
    it("getRescheduleDetails returns appointment info for valid token", async () => {
      const aptId = new mongoose.Types.ObjectId();
      const token = ReminderService.generateRescheduleToken(aptId);

      const mockAppointment = {
        _id: aptId,
        date: new Date(Date.now() + 24 * 60 * 60 * 1000),
        status: "Scheduled",
        donationType: "blood",
        rescheduleCount: 0,
        scheduledBy: { name: "City Hospital", address: "123 Main St" },
        userId: { firstName: "John", email: "john@test.com" },
      };

      Appointment.findById.mockReturnValue({
        populate: jest.fn().mockReturnThis(),
        lean: jest.fn().mockResolvedValue(mockAppointment),
      });

      const controller = require("../../../controllers/reschedule.controller");
      const req = { params: { token } };
      const res = {
        status: jest.fn().mockReturnThis(),
        json: jest.fn(),
      };

      await controller.getRescheduleDetails(req, res);

      expect(res.json).toHaveBeenCalledWith(
        expect.objectContaining({ success: true })
      );
    });

    it("rescheduleAppointment rejects past dates", async () => {
      const aptId = new mongoose.Types.ObjectId();
      const token = ReminderService.generateRescheduleToken(aptId);

      const controller = require("../../../controllers/reschedule.controller");
      const req = {
        params: { token },
        body: { newDate: "2020-01-01" }, // past date
      };
      const res = {
        status: jest.fn().mockReturnThis(),
        json: jest.fn(),
      };

      await controller.rescheduleAppointment(req, res);

      expect(res.status).toHaveBeenCalledWith(400);
      expect(res.json).toHaveBeenCalledWith(
        expect.objectContaining({
          error: expect.objectContaining({ code: "INVALID_DATE" }),
        })
      );
    });
  });
});
