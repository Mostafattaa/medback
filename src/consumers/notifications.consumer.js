const rabbitMQ = require('../utils/rabbitMQ');
const notificationService = require('../services/notification.service');
const logger = require('../utils/logger');


const processNotification = async (content) => {
    
    const { 
        userId, 
        title, 
        message, 
        data = {}, 
        type = 'GENERAL', 
        priority = 'high',
        retryCount = 0 
    } = content;

    try {
       
        if (!userId || !title || !message) {
            logger.warn(`⚠️ Worker: Skipping notification due to missing essential data for User: ${userId}`);
            return;
        }

        logger.info(`🔔 [Worker] Processing "${type}" Notification for User: ${userId} (Attempt: ${retryCount + 1})`);

        
        const sendNotificationFn = notificationService.sendNotification || notificationService;

        if (typeof sendNotificationFn !== 'function') {
            throw new Error('Notification service function not found');
        }

       
        await sendNotificationFn({
            userId,
            title,
            message,
            data, 
            type,
            priority
        });

        logger.info(`✅ [Worker] Notification successfully delivered to User: ${userId}`);

    } catch (error) {
        logger.error(`❌ [Worker] Notification Error: ${error.message}`);

        
        const isClientError = error.message.includes('not found') || error.message.includes('missing');
        
        if (!isClientError && retryCount < 3) {
            const nextRetry = retryCount + 1;
            const delay = nextRetry * 2000; 

            logger.info(`🔄 [Worker] Retrying in ${delay}ms... (Attempt ${nextRetry}/3)`);

            setTimeout(async () => {
                await rabbitMQ.sendToQueue(rabbitMQ.queues.NOTIFICATIONS, { 
                    ...content, 
                    retryCount: nextRetry 
                });
            }, delay);
        } else {
            logger.error(`🚫 [Worker] Max retries reached or Fatal Error for User: ${userId}. Notification dropped.`);
        }
    }
};


const startNotificationConsumer = async () => {
    try {
        
        if (!rabbitMQ.channel) {
            await rabbitMQ.connect();
        }

      
        await rabbitMQ.consume(rabbitMQ.queues.NOTIFICATIONS, async (content) => {
            await processNotification(content);
        });

        console.log("🟢 [Worker] Notification Consumer is active and monitoring 'notification_queue'");
    } catch (error) {
        logger.error('❌ Failed to start Notification Consumer:', error);
      
        setTimeout(startNotificationConsumer, 5000);
    }
};

module.exports = startNotificationConsumer;