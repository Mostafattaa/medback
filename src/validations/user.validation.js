const Joi = require('joi');

const registerSchema = Joi.object({
    firstName: Joi.string()
        .trim()
        .min(2)
        .max(30)
        .required()
        .messages({
            'string.base': 'First name must be a string',
            'string.empty': 'First name cannot be empty',
            'string.min': 'First name must be at least 2 characters long',
            'string.max': 'First name must not exceed 30 characters',
            'any.required': 'First name is required'
        }),

    lastName: Joi.string()
        .trim()
        .min(2)
        .max(30)
        .required()
        .messages({
            'string.base': 'Last name must be a string',
            'string.empty': 'Last name cannot be empty',
            'string.min': 'Last name must be at least 2 characters long',
            'string.max': 'Last name must not exceed 30 characters',
            'any.required': 'Last name is required'
        }),

    email: Joi.string()
        .email({ minDomainSegments: 2, tlds: { allow: ['com', 'net', 'org', 'edu'] } })
        .lowercase()
        .required()
        .messages({
            'string.base': 'Email must be a string',
            'string.empty': 'Email cannot be empty',
            'string.email': 'Please enter a valid email address',
            'any.required': 'Email is required'
        }),

    password: Joi.string()
        .min(8)
        .max(30)
        .pattern(new RegExp('^(?=.*[a-z])(?=.*[A-Z])(?=.*[0-9])(?=.*[!@#\\$%\\^&\\*])'))
        .required()
        .messages({
            'string.base': 'Password must be a string',
            'string.empty': 'Password cannot be empty',
            'string.min': 'Password must be at least 8 characters long',
            'string.max': 'Password must not exceed 30 characters',
            'string.pattern.base': 'Password must contain at least one uppercase letter, one lowercase letter, one number, and one special character (!@#$%^&*)',
            'any.required': 'Password is required'
        }),

    phone: Joi.string()
        .pattern(/^01[0125][0-9]{8}$/)
        .required()
        .messages({
            'string.base': 'Phone number must be a string',
            'string.empty': 'Phone number cannot be empty',
            'string.pattern.base': 'Invalid phone number. It must start with 01 and contain 11 digits',
            'any.required': 'Phone number is required'
        }),

    role: Joi.string()
        .valid('User', 'Admin')
        .default('User')
        .messages({
            'any.only': 'Role must be one of [User, Admin]'
        }),

    location: Joi.object({
        type: Joi.string().valid('Point').required(),
        coordinates: Joi.array().items(Joi.number()).length(2).required(),
        address: Joi.string().allow('')
    }).required()
});

const loginSchema = Joi.object({
    email: Joi.string()
        .email({ minDomainSegments: 2, tlds: { allow: ['com', 'net', 'org', 'edu'] } })
        .lowercase()
        .trim()
        .max(50) 
        .required()
        .messages({
            'string.base': 'Email must be a string',
            'string.empty': 'Email cannot be empty',
            'string.email': 'Please enter a valid email address',
            'string.max': 'Email is too long',
            'any.required': 'Email is required'
        }),

    password: Joi.string()
        .trim()
        .max(30)
        .replace(/[$/]/, '') 
        .required()
        .messages({
            'string.base': 'Password must be a string',
            'string.empty': 'Password cannot be empty',
            'string.max': 'Password is too long',
            'any.required': 'Password is required'
        })
});

const forgotPasswordSchema = Joi.object({
    email: Joi.string().email().required()
});

const resetPasswordSchema = Joi.object({
    email: Joi.string().email().required(),
    otp: Joi.string().length(6).required(),
    newPassword: Joi.string()
        .min(8)
        .pattern(new RegExp('^(?=.*[a-z])(?=.*[A-Z])(?=.*[0-9])(?=.*[!@#\\$%\\^&\\*])'))
        .required()
});

module.exports = { 
    registerSchema, 
    loginSchema,
    forgotPasswordSchema, 
    resetPasswordSchema 
};