const Joi = require('joi');

const registerHospital = {
  body: Joi.object().keys({
    name: Joi.string().required().min(3).max(100),
    email: Joi.string().required().email(),
    password: Joi.string().required().min(6),
    address: Joi.string().required(),
    phone: Joi.string().required(),
    
    
    location: Joi.object({
      type: Joi.string().valid('Point').required(),
      coordinates: Joi.array().items(Joi.number()).length(2).required(), // [longitude, latitude]
    }).required(),

    hasBloodBank: Joi.string().valid('Yes', 'No'),
    fcmToken: Joi.string().allow(null, ''),
  }),
};

const loginHospital = {
  body: Joi.object().keys({
    email: Joi.string().required().email(),
    password: Joi.string().required(),
  }),
};

module.exports = {
  registerHospital,
  loginHospital
};