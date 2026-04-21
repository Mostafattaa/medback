/**
 * Integration tests: Low Inventory Alert Flow
 * Requirements: 5.1-5.11
 */
const mongoose = require("mongoose");
const InventoryService = require("../../inventory.service");
const BloodInventory = require("../../../models/blood-inventory.model");
const Notification = require("../../../models/notification.model");

jest.mock("../../../models/blood-inventory.model");
jest.mock("../../../models/notification.model");

describe("Low Inventory Alert Flow", () => {
  const hospitalId = new mongoose.Types.ObjectId();

  const makeItem = (availableBags, lowStockThreshold = 5, overrides = {}) => ({
    _id: new mongoose.Types.ObjectId(),
    hospitalId,
    bloodType: "A+",
    availableBags,
    lowStockThreshold,
    lastLowStockAlert: null,
    save: jest.fn().mockResolvedValue({}),
    ...overrides,
  });

  beforeEach(() => {
    jest.clearAllMocks();
    // isDuplicateAlert calls Notification.findOne() directly (no .lean())
    Notification.findOne.mockResolvedValue(null);
    Notification.updateMany.mockResolvedValue({ modifiedCount: 1 });
    const mockSave = jest.fn().mockResolvedValue({});
    Notification.mockImplementation(() => ({ save: mockSave }));
  });

  describe("checkLowStock", () => {
    it("returns true when availableBags < lowStockThreshold", () => {
      expect(InventoryService.checkLowStock(makeItem(3, 5))).toBe(true);
      expect(InventoryService.checkLowStock(makeItem(0, 5))).toBe(true);
    });

    it("returns false when availableBags >= lowStockThreshold", () => {
      expect(InventoryService.checkLowStock(makeItem(5, 5))).toBe(false);
      expect(InventoryService.checkLowStock(makeItem(10, 5))).toBe(false);
    });

    it("throws for null input", () => {
      expect(() => InventoryService.checkLowStock(null)).toThrow();
    });
  });

  describe("createLowStockAlert", () => {
    it("creates notification when below threshold and no duplicate", async () => {
      const mockSave = jest.fn().mockResolvedValue({});
      Notification.mockImplementation(() => ({ save: mockSave, _id: "new-alert" }));
      const item = makeItem(2, 5);
      const result = await InventoryService.createLowStockAlert(item);

      expect(result).not.toBeNull();
      expect(mockSave).toHaveBeenCalled();
      expect(item.save).toHaveBeenCalled();
    });

    it("skips creation when duplicate alert exists within 24h", async () => {
      Notification.findOne.mockResolvedValue({ _id: "existing" }); // simulate duplicate
      const item = makeItem(2, 5);

      const result = await InventoryService.createLowStockAlert(item);
      expect(result).toBeNull();
    });

    it("returns null when duplicate exists (threshold check is caller's responsibility)", async () => {
      Notification.findOne.mockResolvedValue({ _id: "existing" }); // simulate duplicate
      const item = makeItem(10, 5);
      const result = await InventoryService.createLowStockAlert(item);
      expect(result).toBeNull();
    });
  });

  describe("clearLowStockAlert", () => {
    it("clears alerts when restocked above threshold", async () => {
      const item = makeItem(8, 5);
      const count = await InventoryService.clearLowStockAlert(item);

      expect(count).toBeGreaterThanOrEqual(0);
      expect(Notification.updateMany).toHaveBeenCalled();
      expect(item.save).toHaveBeenCalled();
    });

    it("does not clear when still below threshold", async () => {
      const item = makeItem(2, 5);
      const count = await InventoryService.clearLowStockAlert(item);

      expect(count).toBe(0);
      expect(Notification.updateMany).not.toHaveBeenCalled();
    });
  });

  describe("processInventoryUpdate", () => {
    it("creates alert when dropping below threshold", async () => {
      const item = makeItem(2, 5);
      jest.spyOn(InventoryService, "createLowStockAlert").mockResolvedValue({ _id: "alert" });
      jest.spyOn(InventoryService, "clearLowStockAlert").mockResolvedValue(0);

      const result = await InventoryService.processInventoryUpdate(item);

      expect(result.isLowStock).toBe(true);
      expect(result.alertCreated).toBe(true);
    });

    it("clears alert when restocked above threshold", async () => {
      const item = makeItem(8, 5, { lastLowStockAlert: new Date() });
      jest.spyOn(InventoryService, "createLowStockAlert").mockResolvedValue(null);
      jest.spyOn(InventoryService, "clearLowStockAlert").mockResolvedValue(1);

      const result = await InventoryService.processInventoryUpdate(item);

      expect(result.isLowStock).toBe(false);
    });
  });

  describe("getSuggestedActions", () => {
    it("returns non-empty array of string suggestions", () => {
      const suggestions = InventoryService.getSuggestedActions("A+", 2, 5);
      expect(Array.isArray(suggestions)).toBe(true);
      expect(suggestions.length).toBeGreaterThan(0);
      suggestions.forEach((s) => expect(typeof s).toBe("string"));
    });

    it("includes URGENT for critical levels", () => {
      const suggestions = InventoryService.getSuggestedActions("A+", 0, 10);
      expect(suggestions.some((s) => s.includes("URGENT"))).toBe(true);
    });

    it("mentions universal donor for O- blood type", () => {
      const suggestions = InventoryService.getSuggestedActions("O-", 1, 5);
      expect(suggestions.some((s) => s.toLowerCase().includes("universal") || s.includes("O-"))).toBe(true);
    });
  });
});
