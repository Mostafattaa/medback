const rabbitMQ = require('../utils/rabbitMQ'); 
const emailService = require('../utils/email'); 
const logger = require('../utils/logger');

const processEmailMessage = async (content) => {
    const { to, subject, body, html, template, templateData, retryCount = 0 } = content;

    try {
        logger.info(`📧 Worker: Sending [${template || (html ? 'HTML' : 'Plain Text')}] email to: ${to}`);

        const sendEmailFn = emailService.sendEmail || emailService;

        if (typeof sendEmailFn !== 'function') {
            throw new Error('Could not find sendEmail function. Check your exports in email.service.js');
        }

        await sendEmailFn({
            email: to,
            subject: subject,
            template: template,
            data: templateData,
            message: body,
            html: html
        });

        logger.info(`✅ Email delivered successfully to: ${to}`);
    } catch (error) {
        logger.error(`❌ Worker Error for ${to}: ${error.message}`);
        
        if (retryCount < 3 && !error.message.includes('not a function') && !error.message.includes('not defined')) {
            logger.info(`🔄 Retrying... Attempt ${retryCount + 1}`);
            await rabbitMQ.sendToQueue(rabbitMQ.queues.EMAILS, { 
                ...content, 
                retryCount: retryCount + 1 
            });
        }
    }
};

const startEmailConsumer = async () => {
    try {
        if (!rabbitMQ.channel) await rabbitMQ.connect();
        await rabbitMQ.consume(rabbitMQ.queues.EMAILS, async (content) => {
            await processEmailMessage(content);
        });
        console.log("🟢 [Worker] Email Consumer is running smoothly!");
    } catch (error) {
        console.error('❌ Failed to start Email Consumer:', error);
    }
};

module.exports = startEmailConsumer;