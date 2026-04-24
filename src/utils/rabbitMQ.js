const amqp = require('amqplib');
const logger = require('./logger'); 

class RabbitMQ {
  constructor() {
    this.connection = null;
    this.channel = null;
    this.url = process.env.RABBITMQ_URL;
    this.queues = {
      NOTIFICATIONS: 'notification_queue',
      //ELIGIBILITY: 'eligibility_queue',
      EMERGENCY_NOTIFICATIONS: 'emergency_notification_queue',
      EMAILS: 'email_queue'
    };
  }

  
  async connect() {
    try {
      this.connection = await amqp.connect(this.url);
      this.channel = await this.connection.createChannel();


      for (const queue of Object.values(this.queues)) {
        await this.channel.assertQueue(queue, { durable: true });
      }

      logger.info('✔ RabbitMQ Connected Successfully');

    
      this.connection.on('error', (err) => {
        logger.error('RabbitMQ Connection Error', err);
        this.reconnect();
      });

    } catch (error) {
      logger.error('❌ Failed to connect to RabbitMQ', error);
      setTimeout(() => this.reconnect(), 5000); 
    }
  }

  
  async sendToQueue(queueName, data) {
    try {
      if (!this.channel) await this.connect();
      
      const message = Buffer.from(JSON.stringify(data));
      this.channel.sendToQueue(queueName, message, { persistent: true });
      
      logger.info(`Message sent to queue: ${queueName}`);
    } catch (error) {
      logger.error(`Error sending to queue ${queueName}:`, error);
    }
  }

 
  async consume(queueName, callback) {
    try {
      if (!this.channel) await this.connect();

      logger.info(`Started consuming from queue: ${queueName}`);
      
      this.channel.consume(queueName, async (msg) => {
        if (msg !== null) {
          const content = JSON.parse(msg.content.toString());
          try {
            await callback(content);
            this.channel.ack(msg); 
          } catch (error) {
            logger.error(`Error processing message from ${queueName}:`, error);
          
            this.channel.nack(msg, false, true); 
          }
        }
      });
    } catch (error) {
      logger.error(`Error starting consumer for ${queueName}:`, error);
    }
  }

  async reconnect() {
    logger.info('Attempting to reconnect to RabbitMQ...');
    await this.connect();
  }
}

module.exports = new RabbitMQ();