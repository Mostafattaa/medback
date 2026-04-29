const rabbitMQ = require('../utils/rabbitMQ');
const BloodInventory = require('../models/blood-inventory.model');
const logger = require('../utils/logger');

/**
 * Professional Inventory Consumer
 * Handles blood bag stock updates and automated low-stock alerts.
 */
const processInventoryUpdate = async (content) => {
    const { hospitalId, bloodType, action, quantity = 1 } = content;

    try {
        if (!hospitalId || !bloodType || !action) {
            logger.error('❌ Inventory Worker: Missing required fields (hospitalId, bloodType, or action)');
            return;
        }

        // Determine increment/decrement value
        const adjustment = action.toUpperCase() === 'ADD' ? quantity : -quantity;

        logger.info(`📦 [Worker] Updating Inventory: ${action} ${quantity} units of ${bloodType} for Hospital: ${hospitalId}`);

        /**
         * 1. Atomic Update using findOneAndUpdate
         * Using $inc ensures data consistency even with concurrent updates.
         * upsert: true creates a record if it doesn't exist for this hospital/bloodType.
         */
        const inventory = await BloodInventory.findOneAndUpdate(
            { hospitalId, bloodType },
            { 
                $inc: { availableBags: adjustment },
                $set: { lastUpdate: Date.now() }
            },
            { new: true, upsert: true }
        );

        // Prevent negative stock (Safety Check)
        if (inventory.availableBags < 0) {
            inventory.availableBags = 0;
            await inventory.save();
            logger.warn(`⚠️ [Worker] Stock for ${bloodType} dropped below zero. Auto-corrected to 0.`);
        }

        /**
         * 2. Intelligent Low-Stock Alert Logic
         * Only alert if stock is low AND we haven't alerted in the last 24 hours (Deduplication).
         */
        const isLow = inventory.availableBags < inventory.lowStockThreshold;
        const oneDayAgo = new Date(Date.now() - 24 * 60 * 60 * 1000);
        const shouldAlert = isLow && (!inventory.lastLowStockAlert || inventory.lastLowStockAlert < oneDayAgo);

        if (shouldAlert) {
            logger.warn(`🚨 [Worker] Low stock detected for ${bloodType} at Hospital ${hospitalId}`);

            // Update alert timestamp to prevent notification spam
            inventory.lastLowStockAlert = Date.now();
            await inventory.save();

            // 3. Queue a notification for the Hospital Staff
            await rabbitMQ.sendToQueue(rabbitMQ.queues.NOTIFICATIONS, {
                hospitalId: hospitalId,
                title: "Critical Stock Alert! 🚨",
                message: `Your stock of ${bloodType} is low (${inventory.availableBags} bags remaining). Please request an emergency supply.`,
                type: "LOW_STOCK_ALERT",
                metadata: { bloodType, currentStock: inventory.availableBags }
            });
        }

        logger.info(`✅ [Worker] Inventory sync complete. Current ${bloodType} stock: ${inventory.availableBags}`);

    } catch (error) {
        logger.error(`❌ [Worker] Inventory Error: ${error.message}`);
        
        // Retry logic for transient failures
        const retryCount = (content.retryCount || 0) + 1;
        if (retryCount <= 3) {
            await rabbitMQ.sendToQueue(rabbitMQ.queues.INVENTORY, { ...content, retryCount });
        }
    }
};

/**
 * Initializes the Inventory Consumer
 */
const startInventoryConsumer = async () => {
    try {
        if (!rabbitMQ.channel) await rabbitMQ.connect();
        
        // Use prefetch to handle inventory updates sequentially (avoids race conditions)
        await rabbitMQ.channel.prefetch(1);
        
        await rabbitMQ.consume(rabbitMQ.queues.INVENTORY, async (content) => {
            await processInventoryUpdate(content);
        });
        
        console.log("🟢 [Worker] Inventory Management Worker is running (Monitoring Thresholds)");
    } catch (error) {
        logger.error('❌ Failed to start Inventory Consumer:', error);
    }
};

module.exports = startInventoryConsumer;