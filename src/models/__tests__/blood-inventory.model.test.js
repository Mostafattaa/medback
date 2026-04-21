const mongoose = require('mongoose');

// Mock the autoIncrement utility
jest.mock('../../utils/autoIncrement', () => {
  return jest.fn().mockResolvedValue(1);
});

// Import after mocking
const BloodInventory = require('../blood-inventory.model');

describe('BloodInventory Model Schema', () => {
  describe('Schema Validation', () => {
    it('should have correct schema structure with threshold fields', () => {
      const schema = BloodInventory.schema;
      
      // Check existing fields
      expect(schema.paths.inventoryId).toBeDefined();
      expect(schema.paths.hospitalId).toBeDefined();
      expect(schema.paths.bloodType).toBeDefined();
      expect(schema.paths.availableBags).toBeDefined();
      expect(schema.paths.requiredBags).toBeDefined();
      expect(schema.paths.lastUpdate).toBeDefined();
      
      // Check new threshold fields
      expect(schema.paths.lowStockThreshold).toBeDefined();
      expect(schema.paths.lastLowStockAlert).toBeDefined();
    });

    it('should have correct field types and defaults', () => {
      const schema = BloodInventory.schema;
      
      // Check lowStockThreshold field
      const thresholdField = schema.paths.lowStockThreshold;
      expect(thresholdField.instance).toBe('Number');
      expect(thresholdField.defaultValue).toBe(5);
      
      // Check lastLowStockAlert field
      const alertField = schema.paths.lastLowStockAlert;
      expect(alertField.instance).toBe('Date');
      expect(alertField.defaultValue).toBeUndefined(); // No default value
      
      // Check existing defaults
      expect(schema.paths.availableBags.defaultValue).toBe(0);
      expect(schema.paths.requiredBags.defaultValue).toBe(0);
    });

    it('should have required fields properly configured', () => {
      const schema = BloodInventory.schema;
      
      expect(schema.paths.hospitalId.isRequired).toBe(true);
      expect(schema.paths.bloodType.isRequired).toBe(true);
      // Optional fields don't have isRequired property, they're undefined
      expect(schema.paths.lowStockThreshold.isRequired).toBeUndefined();
      expect(schema.paths.lastLowStockAlert.isRequired).toBeUndefined();
    });
  });

  describe('Virtual Fields', () => {
    it('should have isLowStock virtual field', () => {
      const schema = BloodInventory.schema;
      expect(schema.virtuals.isLowStock).toBeDefined();
    });

    it('should calculate isLowStock correctly when below threshold', () => {
      const inventory = new BloodInventory({
        hospitalId: new mongoose.Types.ObjectId(),
        bloodType: 'A+',
        availableBags: 3,
        lowStockThreshold: 5
      });
      
      expect(inventory.isLowStock).toBe(true);
    });

    it('should calculate isLowStock correctly when at threshold', () => {
      const inventory = new BloodInventory({
        hospitalId: new mongoose.Types.ObjectId(),
        bloodType: 'A+',
        availableBags: 5,
        lowStockThreshold: 5
      });
      
      expect(inventory.isLowStock).toBe(false);
    });

    it('should calculate isLowStock correctly when above threshold', () => {
      const inventory = new BloodInventory({
        hospitalId: new mongoose.Types.ObjectId(),
        bloodType: 'A+',
        availableBags: 10,
        lowStockThreshold: 5
      });
      
      expect(inventory.isLowStock).toBe(false);
    });

    it('should use default threshold when not specified', () => {
      const inventory = new BloodInventory({
        hospitalId: new mongoose.Types.ObjectId(),
        bloodType: 'A+',
        availableBags: 3
        // lowStockThreshold not specified, should default to 5
      });
      
      expect(inventory.lowStockThreshold).toBe(5);
      expect(inventory.isLowStock).toBe(true);
    });
  });

  describe('Instance Methods', () => {
    it('should have updateAvail method', () => {
      const inventory = new BloodInventory({
        hospitalId: new mongoose.Types.ObjectId(),
        bloodType: 'A+',
        availableBags: 10,
        requiredBags: 15
      });
      
      expect(typeof inventory.updateAvail).toBe('function');
    });

    it('should have checkLevels method', () => {
      const inventory = new BloodInventory({
        hospitalId: new mongoose.Types.ObjectId(),
        bloodType: 'A+',
        availableBags: 10,
        requiredBags: 15
      });
      
      expect(typeof inventory.checkLevels).toBe('function');
    });

    it('should update available and required bags with updateAvail', () => {
      const inventory = new BloodInventory({
        hospitalId: new mongoose.Types.ObjectId(),
        bloodType: 'A+',
        availableBags: 10,
        requiredBags: 15
      });
      
      // Mock the save method to avoid database operations
      inventory.save = jest.fn().mockResolvedValue(inventory);
      
      inventory.updateAvail(20, 25);
      
      expect(inventory.availableBags).toBe(20);
      expect(inventory.requiredBags).toBe(25);
      expect(inventory.lastUpdate).toBeDefined();
    });
  });

  describe('Schema Indexes', () => {
    it('should have compound index for hospitalId and isLowStock', () => {
      const indexes = BloodInventory.schema.indexes();
      const compoundIndex = indexes.find(index => 
        index[0].hospitalId && index[0].isLowStock
      );
      
      expect(compoundIndex).toBeDefined();
      expect(compoundIndex[0].hospitalId).toBe(1);
      expect(compoundIndex[0].isLowStock).toBe(1);
    });
  });

  describe('Edge Cases', () => {
    it('should handle zero available bags correctly', () => {
      const inventory = new BloodInventory({
        hospitalId: new mongoose.Types.ObjectId(),
        bloodType: 'O-',
        availableBags: 0,
        lowStockThreshold: 5
      });
      
      expect(inventory.isLowStock).toBe(true);
    });

    it('should handle zero threshold correctly', () => {
      const inventory = new BloodInventory({
        hospitalId: new mongoose.Types.ObjectId(),
        bloodType: 'O-',
        availableBags: 0,
        lowStockThreshold: 0
      });
      
      expect(inventory.isLowStock).toBe(false);
    });

    it('should handle negative available bags correctly', () => {
      const inventory = new BloodInventory({
        hospitalId: new mongoose.Types.ObjectId(),
        bloodType: 'AB+',
        availableBags: -1,
        lowStockThreshold: 5
      });
      
      expect(inventory.isLowStock).toBe(true);
    });

    it('should handle custom threshold values', () => {
      const inventory = new BloodInventory({
        hospitalId: new mongoose.Types.ObjectId(),
        bloodType: 'B-',
        availableBags: 8,
        lowStockThreshold: 10
      });
      
      expect(inventory.isLowStock).toBe(true);
      
      // Update threshold
      inventory.lowStockThreshold = 5;
      expect(inventory.isLowStock).toBe(false);
    });
  });

  describe('Timestamps', () => {
    it('should have timestamps enabled', () => {
      const schema = BloodInventory.schema;
      expect(schema.options.timestamps).toBe(true);
    });

    it('should set lastLowStockAlert when provided', () => {
      const alertDate = new Date('2024-01-15T10:00:00Z');
      const inventory = new BloodInventory({
        hospitalId: new mongoose.Types.ObjectId(),
        bloodType: 'A+',
        availableBags: 3,
        lastLowStockAlert: alertDate
      });
      
      expect(inventory.lastLowStockAlert).toEqual(alertDate);
    });
  });
});