const Joi = require('joi');

const validate = (schema) => (req, res, next) => {
  
  const validSchema = {};
  if (schema.body) validSchema.body = schema.body;
  if (schema.params) validSchema.params = schema.params;
  if (schema.query) validSchema.query = schema.query;

  const object = {};
  Object.keys(validSchema).forEach((key) => {
    if (req[key]) object[key] = req[key];
  });

  const { value, error } = Joi.compile(validSchema)
    .prefs({ errors: { label: 'key' }, abortEarly: false })
    .validate(object);

  if (error) {
    const errorMessage = error.details.map((details) => details.message).join(', ');
    return res.status(400).json({ message: errorMessage });
  }
  
  Object.assign(req, value);
  return next();
};

module.exports = validate;