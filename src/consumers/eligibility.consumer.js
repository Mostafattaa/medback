const rabbitMQ = require('../utils/rabbitMQ');
const eligibilityRules = require('../utils/eligibility');
const User = require('../models/user.model');
const logger = require('../utils/logger');

/**
 * Processes donor eligibility updates based on medical records.
 * This is triggered after a donation is completed or medical data is updated.
 * * @param {Object} content - The message payload from RabbitMQ
 * @param {string} content.userId - The unique identifier of the donor
 * @param {Object} content.medicalRecord - The medical data used for calculation
 */
const processEligibilityUpdate = async (content) => {
    const { userId, medicalRecord } = content;

    try {
        // Validate incoming message data
        if (!userId || !medicalRecord) {
            logger.error('❌ Eligibility Worker: Missing required userId or medicalRecord');
            return;
        }

        logger.info(`🔍 [Worker] Calculating donor eligibility for User: ${userId}`);

        // 1. Execute medical rules engine
        // Returns: { blood: {eligible, reason, nextEligibleDate}, plasma: {...} }
        const eligibilityResult = eligibilityRules.checkFullEligibility(medicalRecord);

        // 2. Prepare data for database update
        const updateData = {
            isEligible: eligibilityResult.blood.eligible,
            eligibilityReason: eligibilityResult.blood.reason,
            nextEligibleDate: eligibilityResult.blood.nextEligibleDate,
            plasmaEligible: eligibilityResult.plasma.eligible,
            allowedPlasmaVolume: eligibilityResult.plasma.allowedVolumeML
        };

        // Update User document with the latest eligibility status
        await User.findByIdAndUpdate(userId, updateData);

        logger.info(`✅ [Worker] Eligibility status updated for User: ${userId}. Eligible: ${updateData.isEligible}`);

        // 3. Optional: Trigger a notification if the donor is now deferred (Ineligible)
        if (!updateData.isEligible && updateData.nextEligibleDate) {
            await rabbitMQ.sendToQueue(rabbitMQ.queues.NOTIFICATIONS, {
                userId: userId,
                title: "Donation Status Updated 🩸",
                message: `Thank you for your recent donation. You will be eligible to donate again on: ${new Date(updateData.nextEligibleDate).toDateString()}`,
                type: "ELIGIBILITY_UPDATE"
            });
        }

    } catch (error) {
        logger.error(`❌ [Worker] Eligibility Processing Error for ${userId}: ${error.message}`);
        
        // Retry Mechanism: Re-queue the message up to 3 times in case of transient failures (e.g., DB downtime)
        const retryCount = (content.retryCount || 0) + 1;
        if (retryCount <= 3) {
            logger.info(`🔄 [Worker] Retrying eligibility calculation for ${userId} (Attempt ${retryCount}/3)`);
            await rabbitMQ.sendToQueue(rabbitMQ.queues.ELIGIBILITY, { 
                ...content, 
                retryCount 
            });
        } else {
            logger.error(`💀 [Worker] Max retries reached for User: ${userId}. Moving to Dead Letter logic.`);
        }
    }
};

/**
 * Initializes the Eligibility Consumer.
 * Establishes connection to RabbitMQ and starts listening to the ELIGIBILITY queue.
 */
const startEligibilityConsumer = async () => {
    try {
        // Ensure RabbitMQ channel is active
        if (!rabbitMQ.channel) {
            await rabbitMQ.connect();
        }
        
        // Start consuming messages
        await rabbitMQ.consume(rabbitMQ.queues.ELIGIBILITY, async (content) => {
            await processEligibilityUpdate(content);
        });
        
        console.log("🟢 [Worker] Eligibility Consumer is running and monitoring medical rules");
    } catch (error) {
        logger.error('❌ [Worker] Failed to start Eligibility Consumer:', error);
    }
};

module.exports = startEligibilityConsumer;