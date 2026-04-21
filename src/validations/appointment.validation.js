const Joi = require('joi');

const scheduleAppointment = {
  body: Joi.object().keys({
    userId: Joi.string().custom((value, helpers) => {
      if (!value.match(/^[0-9a-fA-F]{24}$/)) {
        return helpers.message('"userId" must be a valid Mongo ID');
      }
      return value;
    }).required(),
    
    date: Joi.date().iso().greater('now').required(),
    notes: Joi.string().max(500).allow('', null),
    status: Joi.string().valid('Scheduled', 'Completed', 'Cancelled'),
    donationType: Joi.string().valid('blood', 'plasma').required(),
    volume: Joi.number().positive().optional(),
    blockchainTxHash: Joi.string().optional(),
    blockIndex: Joi.number().integer().min(0).optional()
  }),
};

const updateStatus = {
  body: Joi.object().keys({
    status: Joi.string().valid('Scheduled', 'Completed', 'Cancelled').required()
  }),
};

module.exports = {
  scheduleAppointment,
  updateStatus
};