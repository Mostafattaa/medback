const InventoryService = require("../inventory.service");
const BloodInventory = require("../../models/blood-inventory.model");
const Notification = require("../../models/notification.model");
const mongoose = require("mongoose");

// Mock the models
jest.mock("../../models/blood-inventory.model");
jest.mock("../../models/notification.model");

describe("InventoryService", () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  describe("checkLowStock", () => {
    it("should return true when availableBags is below lowStockThreshold", () => {
      const inventoryItem = {
        availableBags: 3,
        lowStockThreshold: 5
      };

      const result = InventoryService.checkLowStock(inventoryItem);
      expect(result).toBe(true);
    });

    it("should return false when availableBags equals lowStockThreshold", () => {
      const inventoryItem = {
        availableBags: 5,
        lowStockThreshold: 5
      };

      const result = InventoryService.checkLowStock(inventoryItem);
      expect(result).toBe(false);
    });

    it("should return false when availableBags is above lowStockThreshold", () => {
      const inventoryItem = {
        availableBags: 8,
        lowStockThreshold: 5
      };

      const result = InventoryService.checkLowStock(inventoryItem);
      expect(result).toBe(false);
    });

    it("should throw error when inventoryItem is null", () => {
      expect(() => {
        InventoryService.checkLowStock(null);
      }).toThrow("Inventory item is required");
    });

    it("should throw error when availableBags is not a number", () => {
      const inventoryItem = {
        availableBags: "3",
        lowStockThreshold: 5
      };

      expect(() => {
        InventoryService.checkLowStock(inventoryItem);
      }).toThrow("availableBags and lowStockThreshold must be numbers");
    });

    it("should throw error when lowStockThreshold is not a number", () => {
      const inventoryItem = {
        availableBags: 3,
        lowStockThreshold: "5"
      };

      expect(() => {
        InventoryService.checkLowStock(inventoryItem);
      }).toThrow("availableBags and lowStockThreshold must be numbers");
    });
  });

  describe("isDuplicateAlert", () => {
    it("should return true when duplicate alert exists within 24 hours", async () => {
      const hospitalId = new mongoose.Types.ObjectId();
      const bloodType = "A+";
      
      Notification.findOne.mockResolvedValue({ _id: "existing-alert" });

      const result = await InventoryService.isDuplicateAlert(hospitalId, bloodType);
      
      expect(result).toBe(true);
      expect(Notification.findOne).toHaveBeenCalledWith({
        hospitalId,
        type: "inventory",
        "metadata.bloodType": bloodType,
        createdAt: { $gte: expect.any(Date) }
      });
    });

    it("should return false when no duplicate alert exists", async () => {
      const hospitalId = new mongoose.Types.ObjectId();
      const bloodType = "A+";
      
      Notification.findOne.mockResolvedValue(null);

      const result = await InventoryService.isDuplicateAlert(hospitalId, bloodType);
      
      expect(result).toBe(false);
    });

    it("should throw error when hospitalId is missing", async () => {
      await expect(
        InventoryService.isDuplicateAlert(null, "A+")
      ).rejects.toThrow("Hospital ID and blood type are required");
    });

    it("should throw error when bloodType is missing", async () => {
      const hospitalId = new mongoose.Types.ObjectId();
      
      await expect(
        InventoryService.isDuplicateAlert(hospitalId, null)
      ).rejects.toThrow("Hospital ID and blood type are required");
    });
  });

  describe("createLowStockAlert", () => {
    it("should create notification when no duplicate exists", async () => {
      const hospitalId = new mongoose.Types.ObjectId();
      const inventoryItem = {
        hospitalId,
        bloodType: "A+",
        availableBags: 2,
        lowStockThreshold: 5,
        save: jest.fn().mockResolvedValue()
      };

      const mockNotification = {
        save: jest.fn().mockResolvedValue()
      };

      Notification.findOne.mockResolvedValue(null); // No duplicate
      Notification.mockImplementation(() => mockNotification);

      const result = await InventoryService.createLowStockAlert(inventoryItem);

      expect(result).toBe(mockNotification);
      expect(mockNotification.save).toHaveBeenCalled();
      expect(inventoryItem.save).toHaveBeenCalled();
    });

    it("should return null when duplicate alert exists", async () => {
      const hospitalId = new mongoose.Types.ObjectId();
      const inventoryItem = {
        hospitalId,
        bloodType: "A+",
        availableBags: 2,
        lowStockThreshold: 5
      };

      Notification.findOne.mockResolvedValue({ _id: "existing" }); // Duplicate exists

      const result = await InventoryService.createLowStockAlert(inventoryItem);

      expect(result).toBeNull();
    });

    it("should throw error when inventoryItem is missing", async () => {
      await expect(
        InventoryService.createLowStockAlert(null)
      ).rejects.toThrow("Inventory item is required");
    });

    it("should throw error when hospitalId is missing", async () => {
      const inventoryItem = {
        bloodType: "A+",
        availableBags: 2,
        lowStockThreshold: 5
      };

      await expect(
        InventoryService.createLowStockAlert(inventoryItem)
      ).rejects.toThrow("Hospital ID is required");
    });
  });

  describe("clearLowStockAlert", () => {
    it("should clear alerts when inventory is above threshold", async () => {
      const hospitalId = new mongoose.Types.ObjectId();
      const inventoryItem = {
        hospitalId,
        bloodType: "A+",
        availableBags: 6,
        lowStockThreshold: 5,
        save: jest.fn().mockResolvedValue()
      };

      Notification.updateMany.mockResolvedValue({ modifiedCount: 2 });

      const result = await InventoryService.clearLowStockAlert(inventoryItem);

      expect(result).toBe(2);
      expect(Notification.updateMany).toHaveBeenCalledWith(
        {
          hospitalId,
          type: "inventory",
          "metadata.bloodType": "A+",
          isRead: false
        },
        {
          $set: { isRead: true }
        }
      );
      expect(inventoryItem.save).toHaveBeenCalled();
    });

    it("should return 0 when inventory is still below threshold", async () => {
      const inventoryItem = {
        availableBags: 3,
        lowStockThreshold: 5
      };

      const result = await InventoryService.clearLowStockAlert(inventoryItem);

      expect(result).toBe(0);
      expect(Notification.updateMany).not.toHaveBeenCalled();
    });

    it("should throw error when inventoryItem is missing", async () => {
      await expect(
        InventoryService.clearLowStockAlert(null)
      ).rejects.toThrow("Inventory item is required");
    });
  });

  describe("getSuggestedActions", () => {
    it("should return critical suggestions for very low stock", () => {
      const suggestions = InventoryService.getSuggestedActions("A+", 1, 5);

      expect(suggestions).toContain("URGENT: Send immediate donor alerts to all eligible donors");
      expect(suggestions).toContain("Contact blood banks for emergency transfer");
      expect(suggestions).toContain("Notify medical staff of critical shortage");
    });

    it("should return normal suggestions for moderate low stock", () => {
      const suggestions = InventoryService.getSuggestedActions("A+", 4, 5);

      expect(suggestions).toContain("Send donor alerts to eligible donors in your area");
      expect(suggestions).toContain("Schedule additional donation drives");
      expect(suggestions).not.toContain("URGENT: Send immediate donor alerts to all eligible donors");
    });

    it("should include O- specific suggestions for universal donor", () => {
      const suggestions = InventoryService.getSuggestedActions("O-", 2, 5);

      expect(suggestions).toContain("Priority: O- is universal donor - contact all O- donors immediately");
    });

    it("should include AB+ specific suggestions for universal plasma donor", () => {
      const suggestions = InventoryService.getSuggestedActions("AB+", 2, 5);

      expect(suggestions).toContain("Consider plasma collection from AB+ donors (universal plasma donor)");
    });

    it("should suggest emergency event for large deficit", () => {
      const suggestions = InventoryService.getSuggestedActions("A+", 1, 15);

      expect(suggestions).toContain("Consider organizing emergency donation event");
      expect(suggestions).toContain("Coordinate with nearby hospitals for inventory sharing");
    });

    it("should suggest specific quantity for small deficit", () => {
      const suggestions = InventoryService.getSuggestedActions("A+", 4, 6);

      expect(suggestions.some(s => s.includes("Request") && s.includes("additional donations"))).toBe(true);
    });

    it("should always include general recommendations", () => {
      const suggestions = InventoryService.getSuggestedActions("A+", 3, 5);

      expect(suggestions).toContain("Review and adjust low stock threshold if needed");
      expect(suggestions).toContain("Update inventory forecast based on recent usage patterns");
    });

    it("should throw error when currentBags is not a number", () => {
      expect(() => {
        InventoryService.getSuggestedActions("A+", "3", 5);
      }).toThrow("currentBags and threshold must be numbers");
    });

    it("should throw error when threshold is not a number", () => {
      expect(() => {
        InventoryService.getSuggestedActions("A+", 3, "5");
      }).toThrow("currentBags and threshold must be numbers");
    });
  });

  describe("processInventoryUpdate", () => {
    it("should create alert when inventory drops below threshold", async () => {
      const inventoryItem = {
        availableBags: 3,
        lowStockThreshold: 5,
        lastLowStockAlert: null
      };

      // Mock checkLowStock to return true
      jest.spyOn(InventoryService, 'checkLowStock').mockReturnValue(true);
      jest.spyOn(InventoryService, 'createLowStockAlert').mockResolvedValue({ _id: "new-alert" });

      const result = await InventoryService.processInventoryUpdate(inventoryItem);

      expect(result.isLowStock).toBe(true);
      expect(result.alertCreated).toBe(true);
      expect(result.alertsCleared).toBe(0);
      expect(InventoryService.createLowStockAlert).toHaveBeenCalledWith(inventoryItem);
    });

    it("should clear alerts when inventory rises above threshold", async () => {
      const inventoryItem = {
        availableBags: 6,
        lowStockThreshold: 5,
        lastLowStockAlert: new Date()
      };

      jest.spyOn(InventoryService, 'checkLowStock').mockReturnValue(false);
      jest.spyOn(InventoryService, 'clearLowStockAlert').mockResolvedValue(2);

      const result = await InventoryService.processInventoryUpdate(inventoryItem);

      expect(result.isLowStock).toBe(false);
      expect(result.alertCreated).toBe(false);
      expect(result.alertsCleared).toBe(2);
      expect(InventoryService.clearLowStockAlert).toHaveBeenCalledWith(inventoryItem);
    });

    it("should do nothing when status unchanged", async () => {
      const inventoryItem = {
        availableBags: 6,
        lowStockThreshold: 5,
        lastLowStockAlert: null
      };

      jest.spyOn(InventoryService, 'checkLowStock').mockReturnValue(false);
      jest.spyOn(InventoryService, 'createLowStockAlert');
      jest.spyOn(InventoryService, 'clearLowStockAlert');

      const result = await InventoryService.processInventoryUpdate(inventoryItem);

      expect(result.isLowStock).toBe(false);
      expect(result.alertCreated).toBe(false);
      expect(result.alertsCleared).toBe(0);
      expect(InventoryService.createLowStockAlert).not.toHaveBeenCalled();
      expect(InventoryService.clearLowStockAlert).not.toHaveBeenCalled();
    });
  });

  describe("getLowStockItems", () => {
    it("should return low stock items for hospital", async () => {
      const hospitalId = new mongoose.Types.ObjectId();
      const mockItems = [
        { bloodType: "A+", availableBags: 2, lowStockThreshold: 5 },
        { bloodType: "O-", availableBags: 1, lowStockThreshold: 3 }
      ];

      BloodInventory.find.mockReturnValue({
        sort: jest.fn().mockResolvedValue(mockItems)
      });

      const result = await InventoryService.getLowStockItems(hospitalId);

      expect(result).toEqual(mockItems);
      expect(BloodInventory.find).toHaveBeenCalledWith({
        hospitalId,
        $expr: { $lt: ["$availableBags", "$lowStockThreshold"] }
      });
    });

    it("should throw error when hospitalId is missing", async () => {
      await expect(
        InventoryService.getLowStockItems(null)
      ).rejects.toThrow("Hospital ID is required");
    });
  });

  describe("updateLowStockThreshold", () => {
    it("should update threshold and process inventory", async () => {
      const inventoryId = new mongoose.Types.ObjectId();
      const newThreshold = 8;
      const mockInventoryItem = {
        _id: inventoryId,
        bloodType: "A+",
        availableBags: 5,
        lowStockThreshold: newThreshold
      };

      BloodInventory.findByIdAndUpdate.mockResolvedValue(mockInventoryItem);
      jest.spyOn(InventoryService, 'processInventoryUpdate').mockResolvedValue({});

      const result = await InventoryService.updateLowStockThreshold(inventoryId, newThreshold);

      expect(result).toEqual(mockInventoryItem);
      expect(BloodInventory.findByIdAndUpdate).toHaveBeenCalledWith(
        inventoryId,
        { lowStockThreshold: newThreshold },
        { new: true }
      );
      expect(InventoryService.processInventoryUpdate).toHaveBeenCalledWith(mockInventoryItem);
    });

    it("should throw error when inventoryId is missing", async () => {
      await expect(
        InventoryService.updateLowStockThreshold(null, 5)
      ).rejects.toThrow("Inventory ID and numeric threshold are required");
    });

    it("should throw error when threshold is not a number", async () => {
      const inventoryId = new mongoose.Types.ObjectId();
      
      await expect(
        InventoryService.updateLowStockThreshold(inventoryId, "5")
      ).rejects.toThrow("Inventory ID and numeric threshold are required");
    });

    it("should throw error when threshold is negative", async () => {
      const inventoryId = new mongoose.Types.ObjectId();
      
      await expect(
        InventoryService.updateLowStockThreshold(inventoryId, -1)
      ).rejects.toThrow("Threshold must be non-negative");
    });

    it("should throw error when inventory item not found", async () => {
      const inventoryId = new mongoose.Types.ObjectId();
      
      BloodInventory.findByIdAndUpdate.mockResolvedValue(null);

      await expect(
        InventoryService.updateLowStockThreshold(inventoryId, 5)
      ).rejects.toThrow("Inventory item not found");
    });
  });
});