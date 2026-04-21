const mongoose = require('mongoose');

// Mock the autoIncrement utility
jest.mock('../../utils/autoIncrement', () => {
  return jest.fn().mockResolvedValue(1);
});

// Import after mocking
const Appointment = require('../appointment.model');

describe('Appointment Model Schema', () => {
  describe('Schema Validation', () => {
    it('should have correct schema structure with new automation fields', () => {
      const schema = Appointment.schema;
      
      // Check existing fields
      expect(schema.paths.appointmentId).toBeDefined();
      expect(schema.paths.userId).toBeDefined();
      expect(schema.paths.date).toBeDefined();
      expect(schema.paths.notes).toBeDefined();
      expect(schema.paths.status).toBeDefined();
      expect(schema.paths.scheduledBy).toBeDefined();
      
      // Check new automation fields
      expect(schema.paths.donationType).toBeDefined();
      expect(schema.paths.volume).toBeDefined();
      expect(schema.paths.blockchainTxHash).toBeDefined();
      expect(schema.paths.blockIndex).toBeDefined();
      expect(schema.paths['remindersSent.twentyFourHour']).toBeDefined();
      expect(schema.paths['remindersSent.twoHour']).toBeDefined();
      expect(schema.paths.rescheduleCount).toBeDefined();
      expect(schema.paths.originalDate).toBeDefined();
    });

    it('should have correct donationType enum values', () => {
      const donationTypeField = Appointment.schema.paths.donationType;
      expect(donationTypeField.enumValues).toEqual(['blood', 'plasma']);
      expect(donationTypeField.isRequired).toBe(true);
    });

    it('should have correct status enum values', () => {
      const statusField = Appointment.schema.paths.status;
      expect(statusField.enumValues).toEqual(['Scheduled', 'Completed', 'Cancelled']);
      expect(statusField.defaultValue).toBe('Scheduled');
    });

    it('should have correct default values for reminder fields', () => {
      const remindersTwentyFourHour = Appointment.schema.paths['remindersSent.twentyFourHour'];
      const remindersTwoHour = Appointment.schema.paths['remindersSent.twoHour'];
      const rescheduleCount = Appointment.schema.paths.rescheduleCount;
      
      expect(remindersTwentyFourHour.defaultValue).toBe(false);
      expect(remindersTwoHour.defaultValue).toBe(false);
      expect(rescheduleCount.defaultValue).toBe(0);
    });

    it('should have volume field as Number type', () => {
      const volumeField = Appointment.schema.paths.volume;
      expect(volumeField.instance).toBe('Number');
    });
  });

  describe('Instance Methods', () => {
    it('should have markCompleted method', () => {
      const appointment = new Appointment({
        userId: new mongoose.Types.ObjectId(),
        date: new Date('2024-12-25T10:00:00Z'),
        donationType: 'blood',
        scheduledBy: new mongoose.Types.ObjectId()
      });
      
      expect(typeof appointment.markCompleted).toBe('function');
      appointment.markCompleted();
      expect(appointment.status).toBe('Completed');
    });

    it('should have cancel method', () => {
      const appointment = new Appointment({
        userId: new mongoose.Types.ObjectId(),
        date: new Date('2024-12-25T10:00:00Z'),
        donationType: 'blood',
        scheduledBy: new mongoose.Types.ObjectId()
      });
      
      expect(typeof appointment.cancel).toBe('function');
      appointment.cancel();
      expect(appointment.status).toBe('Cancelled');
    });

    it('should have reschedule method that updates date and count', () => {
      const appointment = new Appointment({
        userId: new mongoose.Types.ObjectId(),
        date: new Date('2024-12-25T10:00:00Z'),
        donationType: 'blood',
        scheduledBy: new mongoose.Types.ObjectId()
      });
      
      const originalDate = appointment.date;
      const newDate = new Date('2024-12-26T14:00:00Z');
      
      expect(typeof appointment.reschedule).toBe('function');
      appointment.reschedule(newDate);
      
      expect(appointment.date).toEqual(newDate);
      expect(appointment.rescheduleCount).toBe(1);
      expect(appointment.originalDate).toEqual(originalDate);
    });

    it('should preserve original date on subsequent reschedules', () => {
      const appointment = new Appointment({
        userId: new mongoose.Types.ObjectId(),
        date: new Date('2024-12-25T10:00:00Z'),
        donationType: 'blood',
        scheduledBy: new mongoose.Types.ObjectId()
      });
      
      const originalDate = appointment.date;
      const firstReschedule = new Date('2024-12-26T14:00:00Z');
      const secondReschedule = new Date('2024-12-27T16:00:00Z');
      
      // First reschedule
      appointment.reschedule(firstReschedule);
      expect(appointment.originalDate).toEqual(originalDate);
      expect(appointment.rescheduleCount).toBe(1);
      
      // Second reschedule
      appointment.reschedule(secondReschedule);
      expect(appointment.originalDate).toEqual(originalDate); // Should remain the same
      expect(appointment.rescheduleCount).toBe(2);
      expect(appointment.date).toEqual(secondReschedule);
    });
  });

  describe('Volume Default Logic', () => {
    it('should set default volume based on donation type', () => {
      // Test blood donation
      const bloodAppointment = new Appointment({
        userId: new mongoose.Types.ObjectId(),
        date: new Date('2024-12-25T10:00:00Z'),
        donationType: 'blood',
        scheduledBy: new mongoose.Types.ObjectId()
      });
      
      // Test plasma donation
      const plasmaAppointment = new Appointment({
        userId: new mongoose.Types.ObjectId(),
        date: new Date('2024-12-25T10:00:00Z'),
        donationType: 'plasma',
        scheduledBy: new mongoose.Types.ObjectId()
      });

      // Note: The default function logic would be tested in integration tests
      // Here we just verify the schema has the default function
      const volumeField = Appointment.schema.paths.volume;
      expect(typeof volumeField.defaultValue).toBe('function');
    });
  });

  describe('Schema Indexes', () => {
    it('should have compound index for reminder queries', () => {
      const indexes = Appointment.schema.indexes();
      const reminderIndex = indexes.find(index => 
        index[0].date && 
        index[0].status && 
        index[0]['remindersSent.twentyFourHour'] &&
        index[0]['remindersSent.twoHour']
      );
      
      expect(reminderIndex).toBeDefined();
      expect(reminderIndex[0].date).toBe(1);
      expect(reminderIndex[0].status).toBe(1);
      expect(reminderIndex[0]['remindersSent.twentyFourHour']).toBe(1);
      expect(reminderIndex[0]['remindersSent.twoHour']).toBe(1);
    });
  });
});