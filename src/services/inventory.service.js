const BloodInventory = require("../models/blood-inventory.model");
const Notification = require("../models/notification.model");
const NotificationService = require("./notification.service");

/**
 * InventoryService - Handles blood inventory monitoring and low stock alerts
 * 
 * Provides automated threshold-based monitoring with intelligent alerting,
 * deduplication logic, and actionable recommendations for hospital staff.
 */
class InventoryService {
  /**
   * Check if inventory item is below low stock threshold
   * @param {Object} inventoryItem - BloodInventory document
   * @returns {boolean} True if below threshold
   */
  static checkLowStock(inventoryItem) {
    if (!inventoryItem) {
      throw new Error("Inventory item is required");
    }

    const { availableBags, lowStockThreshold } = inventoryItem;
    
    if (typeof availableBags !== 'number' || typeof lowStockThreshold !== 'number') {
      throw new Error("availableBags and lowStockThreshold must be numbers");
    }

    return availableBags < lowStockThreshold;
  }

  /**
   * Create low stock alert notification for hospital
   * @param {Object} inventoryItem - BloodInventory document with populated hospitalId
   * @returns {Object} Created notification or null if duplicate
   */
  static async createLowStockAlert(inventoryItem) {
    try {
      if (!inventoryItem) {
        throw new Error("Inventory item is required");
      }

      if (!inventoryItem.hospitalId) {
        throw new Error("Hospital ID is required");
      }

      const { hospitalId, bloodType, availableBags, lowStockThreshold } = inventoryItem;

      // Check for duplicate alerts within 24-hour window
      const isDuplicate = await this.isDuplicateAlert(hospitalId, bloodType);
      if (isDuplicate) {
        console.log(`[InventoryService] Skipping duplicate low stock alert for ${bloodType} at hospital ${hospitalId}`);
        return null;
      }

      // Create in-app notification for hospital
      const objective = `Low inventory alert: ${bloodType} stock is below threshold (${availableBags}/${lowStockThreshold} bags)`;
      
      const notification = new Notification({
        hospitalId,
        objective,
        type: "inventory",
        metadata: {
          bloodType,
          currentBags: availableBags,
          threshold: lowStockThreshold,
          suggestedActions: this.getSuggestedActions(bloodType, availableBags, lowStockThreshold)
        }
      });

      await notification.save();

      // Update lastLowStockAlert timestamp
      inventoryItem.lastLowStockAlert = new Date();
      await inventoryItem.save();

      console.log(`[InventoryService] Created low stock alert for ${bloodType} at hospital ${hospitalId}`);
      return notification;

    } catch (error) {
      console.error(`[InventoryService] Error creating low stock alert:`, error);
      throw error;
    }
  }

  /**
   * Check for duplicate alerts within 24-hour window
   * @param {ObjectId} hospitalId - Hospital ID
   * @param {string} bloodType - Blood type
   * @returns {boolean} True if duplicate exists
   */
  static async isDuplicateAlert(hospitalId, bloodType) {
    try {
      if (!hospitalId || !bloodType) {
        throw new Error("Hospital ID and blood type are required");
      }

      const twentyFourHoursAgo = new Date(Date.now() - 24 * 60 * 60 * 1000);
      
      const existingAlert = await Notification.findOne({
        hospitalId,
        type: "inventory",
        "metadata.bloodType": bloodType,
        createdAt: { $gte: twentyFourHoursAgo }
      });

      return !!existingAlert;

    } catch (error) {
      console.error(`[InventoryService] Error checking duplicate alert:`, error);
      throw error;
    }
  }

  /**
   * Clear low stock alert when inventory is restocked above threshold
   * @param {Object} inventoryItem - BloodInventory document
   * @returns {number} Number of alerts cleared
   */
  static async clearLowStockAlert(inventoryItem) {
    try {
      if (!inventoryItem) {
        throw new Error("Inventory item is required");
      }

      const { hospitalId, bloodType, availableBags, lowStockThreshold } = inventoryItem;

      // Only clear if inventory is now above threshold
      if (availableBags < lowStockThreshold) {
        return 0;
      }

      // Find and mark unread inventory alerts as read
      const result = await Notification.updateMany(
        {
          hospitalId,
          type: "inventory",
          "metadata.bloodType": bloodType,
          isRead: false
        },
        {
          $set: { isRead: true }
        }
      );

      // Clear lastLowStockAlert timestamp
      inventoryItem.lastLowStockAlert = null;
      await inventoryItem.save();

      if (result.modifiedCount > 0) {
        console.log(`[InventoryService] Cleared ${result.modifiedCount} low stock alerts for ${bloodType} at hospital ${hospitalId}`);
      }

      return result.modifiedCount;

    } catch (error) {
      console.error(`[InventoryService] Error clearing low stock alert:`, error);
      throw error;
    }
  }

  /**
   * Generate suggested actions for low stock situation
   * @param {string} bloodType - Blood type
   * @param {number} currentBags - Current available bags
   * @param {number} threshold - Low stock threshold
   * @returns {Array} Array of suggested action strings
   */
  static getSuggestedActions(bloodType, currentBags, threshold) {
    if (typeof currentBags !== 'number' || typeof threshold !== 'number') {
      throw new Error("currentBags and threshold must be numbers");
    }

    const suggestions = [];
    const deficit = threshold - currentBags;
    const criticalLevel = currentBags <= Math.floor(threshold * 0.5); // 50% of threshold

    // Priority level suggestions
    if (criticalLevel) {
      suggestions.push("URGENT: Send immediate donor alerts to all eligible donors");
      suggestions.push("Contact blood banks for emergency transfer");
      suggestions.push("Notify medical staff of critical shortage");
    } else {
      suggestions.push("Send donor alerts to eligible donors in your area");
      suggestions.push("Schedule additional donation drives");
    }

    // Blood type specific suggestions
    if (bloodType === "O-") {
      suggestions.push("Priority: O- is universal donor - contact all O- donors immediately");
    } else if (bloodType === "AB+") {
      suggestions.push("Consider plasma collection from AB+ donors (universal plasma donor)");
    }

    // Quantity-based suggestions
    if (deficit > 10) {
      suggestions.push("Consider organizing emergency donation event");
      suggestions.push("Coordinate with nearby hospitals for inventory sharing");
    } else {
      suggestions.push(`Request ${Math.ceil(deficit * 1.5)} additional donations to restore safe levels`);
    }

    // General recommendations
    suggestions.push("Review and adjust low stock threshold if needed");
    suggestions.push("Update inventory forecast based on recent usage patterns");

    return suggestions;
  }

  /**
   * Process inventory update and trigger alerts if needed
   * @param {Object} inventoryItem - BloodInventory document
   * @returns {Object} Processing results
   */
  static async processInventoryUpdate(inventoryItem) {
    try {
      const wasLowStock = inventoryItem.lastLowStockAlert !== null;
      const isNowLowStock = this.checkLowStock(inventoryItem);

      let alertCreated = null;
      let alertsCleared = 0;

      if (isNowLowStock && !wasLowStock) {
        // Inventory dropped below threshold - create alert
        alertCreated = await this.createLowStockAlert(inventoryItem);
      } else if (!isNowLowStock && wasLowStock) {
        // Inventory restored above threshold - clear alerts
        alertsCleared = await this.clearLowStockAlert(inventoryItem);
      }

      return {
        isLowStock: isNowLowStock,
        alertCreated: !!alertCreated,
        alertsCleared,
        currentLevel: inventoryItem.availableBags,
        threshold: inventoryItem.lowStockThreshold
      };

    } catch (error) {
      console.error(`[InventoryService] Error processing inventory update:`, error);
      throw error;
    }
  }

  /**
   * Get all low stock items for a hospital
   * @param {ObjectId} hospitalId - Hospital ID
   * @returns {Array} Array of low stock inventory items
   */
  static async getLowStockItems(hospitalId) {
    try {
      if (!hospitalId) {
        throw new Error("Hospital ID is required");
      }

      const lowStockItems = await BloodInventory.find({
        hospitalId,
        $expr: { $lt: ["$availableBags", "$lowStockThreshold"] }
      }).sort({ bloodType: 1 });

      return lowStockItems;

    } catch (error) {
      console.error(`[InventoryService] Error getting low stock items:`, error);
      throw error;
    }
  }

  /**
   * Update low stock threshold for inventory item
   * @param {ObjectId} inventoryId - Inventory item ID
   * @param {number} newThreshold - New threshold value
   * @returns {Object} Updated inventory item
   */
  static async updateLowStockThreshold(inventoryId, newThreshold) {
    try {
      if (!inventoryId || typeof newThreshold !== 'number') {
        throw new Error("Inventory ID and numeric threshold are required");
      }

      if (newThreshold < 0) {
        throw new Error("Threshold must be non-negative");
      }

      const inventoryItem = await BloodInventory.findByIdAndUpdate(
        inventoryId,
        { lowStockThreshold: newThreshold },
        { new: true }
      );

      if (!inventoryItem) {
        throw new Error("Inventory item not found");
      }

      // Process the update to check if alerts need to be created/cleared
      await this.processInventoryUpdate(inventoryItem);

      console.log(`[InventoryService] Updated threshold for ${inventoryItem.bloodType} to ${newThreshold}`);
      return inventoryItem;

    } catch (error) {
      console.error(`[InventoryService] Error updating threshold:`, error);
      throw error;
    }
  }
}

module.exports = InventoryService;