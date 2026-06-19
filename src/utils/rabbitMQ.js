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
    // NOTE: do NOT read process.env.RABBITMQ_URL here. The constructor
    // runs once, at `require('./rabbitMQ')` time (module.exports = new
    // RabbitMQ() at the bottom of this file). If your .env loader
    // (dotenv/dotenvx) runs AFTER this file is first required anywhere
    // in the app, process.env.RABBITMQ_URL would still be undefined at
    // this point and this.url would be permanently stuck as undefined -
    // even though the env var becomes available moments later. We read
    // it fresh inside connect() instead, every time we attempt a
    // connection.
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

    // FIX #1: single in-flight connection promise.
    // Every caller (multiple consumers calling connect()/consume() at the
    // same time) awaits the SAME promise instead of each kicking off its
    // own amqp.connect() call. This removes the race condition where
    // `if (this.connection) return` was checked before the first
    // connection attempt had finished (this.connection was still null).
    this._connectingPromise = null;
  }

  /**
   * Establishes a connection to the RabbitMQ server.
   * Includes error handling for network interruptions (ENOTFOUND, ECONNRESET).
   *
   * Returns a promise that resolves once the connection + channel are
   * fully ready, or rejects if this attempt failed (callers that need to
   * know about failure - like consume() - can await/catch this instead of
   * being told "you're connected" when you're not).
   */
  async connect() {
    // Already connected: nothing to do.
    if (this.connection && this.channel) {
      return;
    }

    // FIX #1: if a connection attempt is already in progress, reuse it
    // instead of starting a second amqp.connect() in parallel.
    if (this._connectingPromise) {
      return this._connectingPromise;
    }

    this._connectingPromise = this._doConnect();

    try {
      await this._connectingPromise;
    } finally {
      // Whether it succeeded or failed, clear the slot so a future
      // connect() call (e.g. the next manual retry) can start fresh.
      this._connectingPromise = null;
    }
  }

  /**
   * Internal helper that performs the actual connection attempt.
   * Kept separate from connect() so connect() can manage the
   * _connectingPromise bookkeeping cleanly.
   */
  async _doConnect() {
    try {
      // Read the env var fresh, right when we actually try to connect -
      // not once at startup. This guarantees we always see the latest
      // value, regardless of .env loading order.
      this.url = process.env.RABBITMQ_URL;

      if (!this.url) {
        // This is almost always the real reason "Failed to connect to
        // RabbitMQ:" prints with an empty message: there's no URL to
        // even attempt a connection with, so amqplib throws something
        // unhelpful (or your env loader simply hasn't run yet).
        throw new Error(
          'RABBITMQ_URL is missing or empty in process.env. Check that your .env file is loaded BEFORE this module is required, and that RABBITMQ_URL is actually set in it.'
        );
      }

      logger.info(`Attempting to connect to RabbitMQ at ${this._maskUrl(this.url)}...`);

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
        setTimeout(() => {
          this.connect().catch((err) => {
            logger.error('RabbitMQ scheduled reconnect failed:', err.message);
          });
        }, this.reconnectTimeout);
      });

      // Create communication channel
      this.channel = await this.connection.createChannel();

      // Ensure all queues exist and are durable
      for (const queue of Object.values(this.queues)) {
        await this.channel.assertQueue(queue, { durable: true });
      }

      logger.info('✔ RabbitMQ Connected Successfully');

    } catch (error) {
      // FIX: always print a meaningful message, even if error.message is
      // empty/undefined (some low-level network errors from amqplib don't
      // populate .message reliably) - fall back to the error's name/code
      // or stringify the whole error so this log line is never blank.
      const reason =
        (error && error.message) ||
        (error && error.code) ||
        (error && error.toString && error.toString()) ||
        'Unknown error (no message/code on the thrown error object)';
      logger.error('❌ Failed to connect to RabbitMQ:', reason);

      this.connection = null;
      this.channel = null;

      // Schedule a retry in the background...
      setTimeout(() => {
        this.connect().catch((err) => {
          logger.error('RabbitMQ scheduled reconnect failed:', err.message);
        });
      }, this.reconnectTimeout);

      // FIX #2: ...but still reject THIS attempt's promise so any caller
      // awaiting connect() right now (e.g. consume()) knows it failed and
      // does not move on as if a channel exists.
      throw error;
    }
  }

  /**
   * Helper: prints the RabbitMQ URL with the password redacted, so we can
   * safely log it for debugging (e.g. amqp://user:****@host:5672) without
   * leaking credentials.
   */
  _maskUrl(url) {
    try {
      return url.replace(/(amqps?:\/\/[^:]+:)([^@]+)(@)/, '$1****$3');
    } catch {
      return '[unparsable URL]';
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
        // FIX #3: await the SHARED connection promise (via connect()) and
        // let a failure here propagate to the outer catch instead of
        // falling through to this.channel.consume() while channel is
        // still null. This is what was throwing
        // "Cannot read properties of null (reading 'prefetch')" /
        // "(reading 'consume')" in the logs.
        await this.connect();
      }

      if (!this.channel) {
        // Defensive guard: connect() resolved but somehow we still have
        // no channel (shouldn't happen, but never trust it blindly).
        throw new Error('RabbitMQ channel is not available after connect()');
      }

      // FIX #3 (cont.): only log "Consumer started" once we actually know
      // the channel is ready, instead of always logging it regardless of
      // whether the connection succeeded.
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

      // FIX #4: if the connection isn't ready yet, retry starting this
      // consumer after the same reconnect window instead of giving up
      // forever (previously a failed consume() never tried again, it just
      // logged the error once and the consumer was dead permanently).
      setTimeout(() => {
        this.consume(queueName, callback);
      }, this.reconnectTimeout);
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