const Sentry = require("@sentry/node");
const logger = require("../utils/logger");


module.exports = async (err, req, res, next) => {
  err.statusCode = err.statusCode || 500;
  err.status = err.status || 'error';

  
  logger.error(
    `${err.statusCode} - ${err.message} - ${req.originalUrl} - ${req.method} - ${req.ip}`
  );


  Sentry.captureException(err);
  
  
  await Sentry.flush(2000); 

  const isDev = process.env.NODE_ENV === 'development';

  // --- Handling Mongoose Errors ---
  if (err.name === 'CastError') {
    err.statusCode = 400;
    err.status = 'fail';
    err.message = `Invalid ${err.path}: ${err.value}`;
  }

  if (err.code === 11000) {
    const field = Object.keys(err.keyValue || {})[0] || 'field';
    err.statusCode = 400;
    err.status = 'fail';
    err.message = `Duplicate value for ${field}. Please use a different value.`;
  }

  if (err.name === 'ValidationError') {
    const messages = Object.values(err.errors).map((e) => e.message);
    err.statusCode = 400;
    err.status = 'fail';
    err.message = messages.join(', ');
  }

  // --- Handling JWT Errors ---
  if (err.name === 'JsonWebTokenError') {
    err.statusCode = 401;
    err.status = 'fail';
    err.message = 'Invalid token. Please log in again.';
  }
  
  if (err.name === 'TokenExpiredError') {
    err.statusCode = 401;
    err.status = 'fail';
    err.message = 'Your token has expired. Please log in again.';
  }

 
  res.status(err.statusCode).json({
    status: err.status,
    message: err.message,
    ...(isDev && { stack: err.stack }),
  });
};