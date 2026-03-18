const MedicalRecord = require('../models/medical-record.model');

const checkDonationEligibility = async (req, res, next) => {
    try {
        const record = await MedicalRecord.findOne({ userId: req.user.id });

        if (!record) {
            return res.status(403).json({ 
                message: "Please complete your medical record before booking a donation." 
            });
        }

        if (!record.bloodEligible) {
            return res.status(403).json({ 
                message: "Sorry, you are not eligible for donation at this time.",
                reason: record.bloodEligibilityReason,
                nextAvailableDate: record.nextBloodEligibleDate
            });
        }

        next(); 
    } catch (error) {
        res.status(500).json({ message: error.message });
    }
};

module.exports = checkDonationEligibility;