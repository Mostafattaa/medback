const rabbitMQ = require('../utils/rabbitMQ');
const Appointment = require('../models/appointment.model');
const logger = require('../utils/logger');
const NotificationService = require('../services/notification.service');

/**
 * Professional Appointment Consumer
 * Handles the lifecycle of an appointment (Completion, Cancellation, or Reminders).
 */
const processAppointmentUpdate = async (content) => {
    const { appointmentId, action, metadata } = content;

    try {
        if (!appointmentId || !action) {
            logger.error('❌ Appointment Worker: Missing appointmentId or action');
            return;
        }

        logger.info(`📅 [Worker] Processing ${action} for Appointment ID: ${appointmentId}`);

        // Find the appointment and populate user/hospital details if needed
        const appointment = await Appointment.findById(appointmentId).populate('userId scheduledBy');
        if (!appointment) {
            logger.error(`❌ [Worker] Appointment not found: ${appointmentId}`);
            return;
        }

        switch (action.toUpperCase()) {
            case 'COMPLETED':
                await handleCompletion(appointment, metadata);
                break;

            case 'CANCELLED':
                await handleCancellation(appointment, metadata?.reason);
                break;

            case 'REMINDER_SENT':
                await handleReminderStatus(appointment, metadata?.type);
                break;

            default:
                logger.warn(`⚠️ [Worker] Unknown action: ${action}`);
        }

    } catch (error) {
        logger.error(`❌ [Worker] Appointment Error: ${error.message}`);
        // Retry logic for transient failures
        const retryCount = (content.retryCount || 0) + 1;
        if (retryCount <= 3) {
            await rabbitMQ.sendToQueue(rabbitMQ.queues.APPOINTMENTS, { ...content, retryCount });
        }
    }
};

/**
 * Logic when an appointment is successfully completed
 * Triggers multiple downstream workers
 */
async function handleCompletion(appointment, metadata) {
    // 1. Mark as completed in DB
    await appointment.markCompleted();

    // 2. Trigger Inventory Worker: Add a bag (ONLY if blood type is known)
    const MedicalRecord = require('../models/medical-record.model');
    const record = await MedicalRecord.findOne({ userId: appointment.userId._id });
    
    if (record && record.bloodType !== "unknown") {
        await rabbitMQ.sendToQueue(rabbitMQ.queues.INVENTORY, {
            hospitalId: appointment.scheduledBy._id,
            bloodType: record.bloodType,
            action: 'ADD',
            quantity: 1
        });
        logger.info(`📦 [Worker] Queued inventory ADD for known blood type: ${record.bloodType}`);
    } else {
        logger.info(`⚠️ [Worker] Skipping automatic inventory update for "unknown" blood type. Hospital must update manually.`);
    }

    // 3. Trigger Eligibility Worker: Re-calculate next donation date
    await rabbitMQ.sendToQueue(rabbitMQ.queues.ELIGIBILITY, {
        userId: appointment.userId._id,
        medicalRecord: {
            lastDonationDate: new Date(),
            donationType: appointment.donationType,
            volume: appointment.volume
        }
    });

    // 4. Send Thank You certificate directly
    await NotificationService.sendEmail(
        appointment.userId.email,
        "Thank you for your donation! 🩸",
        "donation_success",
        { userName: appointment.userId.name }
    );

    logger.info(`✅ [Worker] Appointment ${appointment._id} completed and all downstream tasks queued.`);
}

/**
 * Logic when an appointment is cancelled
 */
async function handleCancellation(appointment, reason) {
    await appointment.cancel();
    
    // Notify user about the cancellation
    await rabbitMQ.sendToQueue(rabbitMQ.queues.NOTIFICATIONS, {
        userId: appointment.userId._id,
        title: "Appointment Cancelled",
        message: `Your appointment at ${appointment.scheduledBy.name} was cancelled. Reason: ${reason || 'N/A'}`
    });
}

/**
 * Update the reminder status to avoid double notifications
 */
async function handleReminderStatus(appointment, type) {
    if (type === '24H') appointment.remindersSent.twentyFourHour = true;
    if (type === '2H') appointment.remindersSent.twoHour = true;
    await appointment.save();
}

/**
 * Initialization function
 */
const startAppointmentConsumer = async () => {
    try {
        if (!rabbitMQ.channel) await rabbitMQ.connect();
        
        await rabbitMQ.consume(rabbitMQ.queues.APPOINTMENTS, async (content) => {
            await processAppointmentUpdate(content);
        });
        
        console.log("🟢 [Worker] Appointment Lifecycle Worker is active");
    } catch (error) {
        logger.error('❌ Failed to start Appointment Consumer:', error);
    }
};

module.exports = startAppointmentConsumer;