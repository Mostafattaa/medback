const Joi = require('joi');

const createOrUpdateRecord = {
  body: Joi.object().keys({
   
    dateOfBirth: Joi.date().required().less('now'),
    gender: Joi.string().valid('Male', 'Female').required(),
    weight: Joi.number().required().min(30).max(300), // الوزن كجم
    height: Joi.number().min(50).max(250).allow(null), // الطول سم

    
    bloodType: Joi.string().valid('O-', 'O+', 'A-', 'A+', 'B-', 'B+', 'AB-', 'AB+', 'unknown').required(),

    
    hemoglobin: Joi.number().min(0).max(25).allow(null),
    proteinLevel: Joi.number().min(0).max(15).allow(null),
    bloodPressureSystolic: Joi.number().min(50).max(250).allow(null),
    bloodPressureDiastolic: Joi.number().min(30).max(150).allow(null),
    pulse: Joi.number().min(30).max(200).allow(null),
    temperature: Joi.number().min(35).max(43).allow(null),

    
    chronicDiseases: Joi.string().allow(null, ""),

    
    lastBloodDonationDate: Joi.date().less('now').allow(null),
    lastPlasmaDonationDate: Joi.date().less('now').allow(null),
    
   
  }),
};

const getRecord = {
  params: Joi.object().keys({
    userId: Joi.string().pattern(/^[0-9a-fA-F]{24}$/).required(),
  }),
};

module.exports = {
  createOrUpdateRecord,
  getRecord
};