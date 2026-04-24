const rabbitMQ = require('../utils/rabbitMQ');
const Notification = require('../models/notification.model');
const NotificationService = require('../services/notification.service');
const logger = require('../utils/logger');

const processEmergencyAlert = async (content) => {
    const { users, hospitalName, bloodType, alertId } = content;

    try {
        logger.info(`🚨 [Worker] Processing Broadcast for ${users.length} users`);

        
        const chunkSize = 100; 
        for (let i = 0; i < users.length; i += chunkSize) {
            const chunk = users.slice(i, i + chunkSize);
            
          
            const notificationRecords = chunk.map(u => ({
                userId: u.id,
                objective: `🚨 EMERGENCY: ${hospitalName} urgently needs ${bloodType} blood!`,
                alertId: alertId,
            }));
            await Notification.insertMany(notificationRecords);

           
            const tokens = chunk.map(u => u.token).filter(t => t && t.trim() !== "");
            if (tokens.length > 0) {
                await NotificationService.sendMulticastPushNotification(
                    tokens,
                    "🚨 Emergency Blood Alert!",
                    `${hospitalName} urgently needs ${bloodType} blood.`,
                    { alertId: alertId.toString() }
                );
            }
        }
        
        logger.info(`✅ [Worker] Finished notifying ${users.length} users`);
    } catch (error) {
        logger.error(`❌ [Worker] Emergency Broadcast Error: ${error.message}`);
    }
};

const startEmergencyConsumer = async () => {
    try {
        if (!rabbitMQ.channel) await rabbitMQ.connect();
        
        
        await rabbitMQ.channel.prefetch(1); 
        
        await rabbitMQ.consume(rabbitMQ.queues.EMERGENCY_NOTIFICATIONS, async (content) => {
            await processEmergencyAlert(content);
        });
        
        console.log("🔴 [Worker] Emergency Alert Consumer is ready (Optimized Memory)");
    } catch (error) {
        logger.error('❌ Failed to start Emergency Consumer:', error);
    }
};
module.exports = startEmergencyConsumer;