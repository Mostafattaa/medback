const mongoose = require('mongoose');

// Mock the autoIncrement utility
jest.mock('../../utils/autoIncrement', () => {
  return jest.fn().mockResolvedValue(1);
});

// Import after mocking
const Notification = require('../notification.model');

describe('Notification Model Schema', () => {
  describe('Schema Validation', () => {
    it('should have correct schema structure with new automation fields', () => {
      const schema = Notification.schema;
      
      // Check existing fields
      expect(schema.paths.notificationId).toBeDefined();
      expect(schema.paths.userId).toBeDefined();
      expect(schema.paths.hospitalId).toBeDefined();
      expect(schema.paths.objective).toBeDefined();
      expect(schema.paths.isRead).toBeDefined();
      expect(schema.paths.appointmentId).toBeDefined();
      expect(schema.paths.alertId).toBeDefined();
      expect(schema.paths.requestId).toBeDefined();
      
      // Check new automation fields
      expect(schema.paths.type).toBeDefined();
      expect(schema.paths.metadata).toBeDefined();
    });

    it('should have correct type enum values', () => {
      const typeField = Notification.schema.paths.type;
      expect(typeField.enumValues).toEqual([
        'reminder',
        'eligibility',
        'urgent',
        'inventory',
        'general',
        'reschedule_request',
        'reschedule_pending',
        'reschedule_accepted',
        'reschedule_proposed',
        'reschedule_approved',
      ]);
      expect(typeField.defaultValue).toBe('general');
    });

    it('should have metadata field as Mixed type', () => {
      const metadataField = Notification.schema.paths.metadata;
      expect(metadataField.instance).toBe('Mixed');
    });

    it('should have correct default values', () => {
      const isReadField = Notification.schema.paths.isRead;
      const typeField = Notification.schema.paths.type;
      
      expect(isReadField.defaultValue).toBe(false);
      expect(typeField.defaultValue).toBe('general');
    });
  });

  describe('Schema Indexes', () => {
    it('should have compound index for deduplication', () => {
      const indexes = Notification.schema.indexes();
      const deduplicationIndex = indexes.find(index => 
        index[0].userId && 
        index[0].objective && 
        index[0].requestId &&
        index[0].createdAt
      );
      
      expect(deduplicationIndex).toBeDefined();
      expect(deduplicationIndex[0].userId).toBe(1);
      expect(deduplicationIndex[0].objective).toBe(1);
      expect(deduplicationIndex[0].requestId).toBe(1);
      expect(deduplicationIndex[0].createdAt).toBe(1);
    });
  });

  describe('Instance Methods', () => {
    it('should have markRead method', () => {
      const notification = new Notification({
        userId: new mongoose.Types.ObjectId(),
        objective: 'Test notification',
        type: 'reminder'
      });
      
      expect(typeof notification.markRead).toBe('function');
    });
  });

  describe('Type Field Validation', () => {
    it('should accept all valid type enum values', () => {
      const validTypes = [
        'reminder', 'eligibility', 'urgent', 'inventory', 'general',
        'reschedule_request', 'reschedule_pending', 'reschedule_accepted',
        'reschedule_proposed', 'reschedule_approved',
      ];
      
      validTypes.forEach(type => {
        const notification = new Notification({
          userId: new mongoose.Types.ObjectId(),
          objective: `Test ${type} notification`,
          type: type
        });
        
        expect(notification.type).toBe(type);
      });
    });

    it('should default to general when type is not specified', () => {
      const notification = new Notification({
        userId: new mongoose.Types.ObjectId(),
        objective: 'Test notification'
      });
      
      expect(notification.type).toBe('general');
    });
  });

  describe('Metadata Field', () => {
    it('should store complex metadata objects', () => {
      const complexMetadata = {
        bloodType: 'A+',
        distance: 5.2,
        urgentRequest: true,
        hospitalInfo: {
          name: 'City Hospital',
          address: '123 Main St'
        },
        tags: ['urgent', 'nearby']
      };

      const notification = new Notification({
        userId: new mongoose.Types.ObjectId(),
        objective: 'Urgent blood request',
        type: 'urgent',
        metadata: complexMetadata
      });

      expect(notification.metadata).toEqual(complexMetadata);
    });

    it('should allow undefined metadata', () => {
      const notification = new Notification({
        userId: new mongoose.Types.ObjectId(),
        objective: 'Simple notification',
        type: 'general'
      });

      expect(notification.metadata).toBeUndefined();
    });
  });
});