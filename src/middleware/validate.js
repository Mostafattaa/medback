const Joi = require('joi');

/**
 * Validation middleware — supports two schema shapes:
 *   1. Raw Joi schema (e.g. registerSchema) — validates req.body directly
 *   2. Object with body/params/query keys (e.g. { body: Joi.object(), params: ... })
 */
const validate = (schema) => (req, res, next) => {
  // Detect raw Joi schema vs keyed schema object
  const isRawSchema = schema && typeof schema.validate === 'function';

  if (isRawSchema) {
    const { error, value } = schema.validate(req.body, {
      errors: { label: 'key' },
      abortEarly: false,
    });
    if (error) {
      const message = error.details.map((d) => d.message).join(', ');
      return res.status(400).json({ message });
    }
    req.body = value;
    return next();
  }

  // Keyed schema: { body, params, query }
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
    const message = error.details.map((d) => d.message).join(', ');
    return res.status(400).json({ message });
  }

  Object.assign(req, value);
  return next();
};

module.exports = validate;
