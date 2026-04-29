const amqp = require('amqplib');
const logger = require('./logger'); 

/**
 * RabbitMQ Singleton Class
 * Manages connection lifecycle, queue assertion, and resilient messaging.
 */
class RabbitMQ {
  constructor() {
    this.connection = null;
    this.channel = null;
    this.url = process.env.RABBITMQ_URL;
    this.queues = {
      NOTIFICATIONS: 'notification_queue',
      ELIGIBILITY: 'eligibility_queue',
      EMERGENCY_NOTIFICATIONS: 'emergency_notification_queue',
      INVENTORY: 'inventory_queue',
      APPOINTMENTS: 'appointment_queue',
      EMAILS: 'email_queue',
      DONATION_REQUESTS: 'donation_request_queue' // Added the missing queue
    };
    this.reconnectTimeout = 5000; // 5 seconds
  }

  /**
   * Establishes a connection to the RabbitMQ server.
   * Includes error handling for network interruptions (ENOTFOUND, ECONNRESET).
   */
  async connect() {
    try {
      // Prevent multiple connection attempts
      if (this.connection) return;

      logger.info('Attempting to connect to RabbitMQ...');
      
      this.connection = await amqp.connect(this.url);

      // Handle connection-level errors
      this.connection.on('error', (err) => {
        logger.error('RabbitMQ Connection Error:', err.message);
        this.connection = null;
        this.channel = null;
      });

      // Handle connection closures (e.g., server restarts or network drops)
      this.connection.on('close', () => {
        logger.warn(`RabbitMQ Connection Closed. Retrying in ${this.reconnectTimeout / 1000}s...`);
        this.connection = null;
        this.channel = null;
        return setTimeout(() => this.connect(), this.reconnectTimeout);
      });

      // Create communication channel
      this.channel = await this.connection.createChannel();

      // Ensure all queues exist and are durable
      for (const queue of Object.values(this.queues)) {
        await this.channel.assertQueue(queue, { durable: true });
      }

      logger.info('✔ RabbitMQ Connected Successfully');

    } catch (error) {
      logger.error('❌ Failed to connect to RabbitMQ:', error.message);
      
      // Resilient recovery: retry without crashing the Node.js process
      this.connection = null;
      this.channel = null;
      return setTimeout(() => this.connect(), this.reconnectTimeout);
    }
  }

  /**
   * Publishes data to a specific queue.
   * @param {string} queueName 
   * @param {Object} data 
   */
  async sendToQueue(queueName, data) {
    try {
      if (!this.channel) {
        logger.error(`Unable to send message: RabbitMQ channel is not initialized for ${queueName}`);
        return;
      }
      
      const message = Buffer.from(JSON.stringify(data));
      
      // persistent: true ensures the message survives server restarts
      this.channel.sendToQueue(queueName, message, { persistent: true });
      
      logger.info(`[MQ] Message published to: ${queueName}`);
    } catch (error) {
      logger.error(`[MQ] Error publishing to queue ${queueName}:`, error.message);
    }
  }

  /**
   * Subscribes to a queue and processes messages.
   * @param {string} queueName 
   * @param {Function} callback - Business logic to process the data
   */
  async consume(queueName, callback) {
    try {
      if (!this.channel) {
        // Attempt to connect if channel is missing
        await this.connect();
      }

      logger.info(`[MQ] Consumer started for: ${queueName}`);
      
      this.channel.consume(queueName, async (msg) => {
        if (msg !== null) {
          try {
            const content = JSON.parse(msg.content.toString());
            
            // Execute business logic
            await callback(content);
            
            // Acknowledge the message (removes it from the queue)
            this.channel.ack(msg); 
          } catch (error) {
            logger.error(`[MQ] Processing error in ${queueName}:`, error.message);
            
            // Negative Acknowledgment: Requeue the message for another attempt
            // nack(message, allUpTo, requeue)
            this.channel.nack(msg, false, true); 
          }
        }
      });
    } catch (error) {
      logger.error(`[MQ] Consumer initialization failed for ${queueName}:`, error.message);
    }
  }

  /**
   * Cleanly closes the RabbitMQ connection.
   */
  async disconnect() {
    try {
      if (this.connection) {
        await this.connection.close();
        logger.info('RabbitMQ connection closed gracefully.');
      }
    } catch (error) {
      logger.error('Error during RabbitMQ disconnection:', error.message);
    }
  }
}

// Export a singleton instance
module.exports = new RabbitMQ();