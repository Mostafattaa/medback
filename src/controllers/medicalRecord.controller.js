const MedicalRecord = require("../models/medical-record.model");
const { decryptPhone } = require("../utils/encryption");
const rabbitMQ = require("../utils/rabbitMQ");
const NotificationService = require("../services/notification.service");
/**
 * (Auto-calculation happens in the model)
 */
exports.updateMyRecord = async (req, res) => {
  try {
    const userId = req.user._id;

    let record = await MedicalRecord.findOne({ userId });

    if (record) {
      Object.keys(req.body).forEach((key) => {
        if (req.body[key] === null || req.body[key] === "") {
          record[key] = undefined;
        } else if (req.body[key] !== undefined) {
          record[key] = req.body[key];
        }
      });
    } else {
      record = new MedicalRecord({
        userId,
        ...req.body,
      });
    }

    await record.save();

    if (record.permanentlyDeferred) {
        try {
            await rabbitMQ.sendToQueue(rabbitMQ.queues.NOTIFICATIONS, {
                userId: userId,
                title: "Medical Status Update ⚠️",
                message: "Your eligibility status has been updated based on recent medical info. Please check your profile.",
                type: "ELIGIBILITY_CRITICAL"
            });
        } catch (mqErr) {
            console.error("[medicalRecord] RabbitMQ notification skipped:", mqErr.message);
        }

        await NotificationService.sendEmail(
            req.user.email,
            "Important Medical Eligibility Update",
            "medical_deferral",
            { reason: record.permanentDeferralReason }
        );
    }

    
    res.status(200).json({
      status: "success",
      message: "Medical record updated and eligibility status calculated.",
      data: {
        blood: { eligible: record.bloodEligible, nextDate: record.nextBloodEligibleDate },
        plasma: { eligible: record.plasmaEligible, allowedVolume: record.plasmaAllowedVolumeML },
        fullRecord: record,
      },
    });
  } catch (error) {
    res.status(500).json({ status: "error", message: error.message });
  }
};
exports.getMyRecord = async (req, res) => {
  try {
    const record = await MedicalRecord.findOne({ userId: req.user._id });

    if (!record) {
      return res.status(200).json({
        status: "success",
        data: null,
        message: "No medical record found.",
      });
    }

    res.status(200).json({ status: "success", data: record });
  } catch (error) {
    res.status(500).json({ status: "error", message: error.message });
  }
};



exports.getRecordByUserId = async (req, res) => {
  try {
    const { userId } = req.params;
    const record = await MedicalRecord.findOne({ userId })
      .populate("userId", "name email phone");

    if (!record) {
      return res.status(404).json({ message: "Medical record not found." });
    }

    
    const obj = record.toObject();
    if (obj.userId?.phone) {
      try { obj.userId.phone = decryptPhone(obj.userId.phone); }
      catch { obj.userId.phone = "N/A"; }
    }

    res.status(200).json({ status: "success", data: obj });
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};


exports.updateDeferralStatus = async (req, res) => {
  try {
    const { userId } = req.params;
    const { permanentlyDeferred, permanentDeferralReason } = req.body;

    const record = await MedicalRecord.findOne({ userId });
    if (!record) return res.status(404).json({ message: "Record not found" });

    record.permanentlyDeferred = permanentlyDeferred;
    record.permanentDeferralReason = permanentDeferralReason;

    await record.save(); 

    res.status(200).json({ message: "Deferral status updated successfully", data: record });
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};