const MedicalRecord = require("../models/medical-record.model");

/**
 * (Auto-calculation happens in the model)
 */
exports.updateMyRecord = async (req, res) => {
  try {
    const userId = req.user.id; 

    
    let record = await MedicalRecord.findOne({ userId });

    if (record) {
      
      Object.assign(record, req.body);
    } else {
      
      record = new MedicalRecord({
        userId,
        ...req.body,
      });
    }


    await record.save();

    
    res.status(200).json({
      status: "success",
      message: "Medical record updated and eligibility status calculated.",
      data: {
        blood: {
          eligible: record.bloodEligible,
          reason: record.bloodEligibilityReason,
          nextDate: record.nextBloodEligibleDate
        },
        plasma: {
          eligible: record.plasmaEligible,
          reason: record.plasmaEligibilityReason,
          allowedVolume: record.plasmaAllowedVolumeML
        },
        fullRecord: record
      }
    });
  } catch (error) {
    res.status(500).json({ status: "error", message: error.message });
  }
};


exports.getMyRecord = async (req, res) => {
  try {
    const record = await MedicalRecord.findOne({ userId: req.user.id });

    if (!record) {
      return res.status(404).json({ 
        status: "error", 
        message: "No medical record found. Please create one." 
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
    const record = await MedicalRecord.findOne({ userId }).populate("userId", "name email phone");

    if (!record) {
      return res.status(404).json({ message: "Medical record not found for this user." });
    }

    res.status(200).json({ status: "success", data: record });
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

    await record.save(); // سيعيد حساب الأهلية لتصبح false فوراً

    res.status(200).json({ message: "Deferral status updated successfully", data: record });
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};