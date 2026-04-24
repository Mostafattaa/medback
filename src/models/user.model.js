const mongoose = require("mongoose");
const bcrypt = require("bcryptjs");
const getNextSequence = require("../utils/autoIncrement");
const jwt = require("jsonwebtoken");

const userSchema = new mongoose.Schema(
  {
    userId: { type: Number, unique: true },
    firstName: { type: String, required: true },
    lastName: { type: String, required: true },
    email: { type: String, required: true, unique: true },
    password: { type: String, required: true },
    phone: { type: String, required: true },

    otp: { type: String },
    otpExpires: { type: Date },
    isVerified: {
      type: Boolean,
      default: false,
    },
    emailVerificationToken: { type: String },
    emailVerificationExpires: { type: Date },

    // ------------------------------------------

    // GeoJSON location —  enables $near queries for proximity matching & urgent broadcasts
    location: {
      type: {
        type: String,
        enum: ["Point"],
        default: "Point",
      },
      coordinates: {
        type: [Number],
        default: [0, 0],
      },
      address: { type: String, default: "" },
    },

    role: {
      type: String,
      enum: ["User", "Admin"],
      default: "User",
    },
    age: { type: Number },
    gender: { type: String },
    isAvailable: { type: Boolean, default: true }, // donor availability toggle
    profilePicture: { type: String }, // URL (set by upload endpoint)
    profilePicturePublicId: { type: String }, // Cloudinary public_id for deletion
    isBanned: { type: Boolean, default: false }, // Admin soft-ban
    fcmToken: { type: String }, // Firebase Cloud Messaging token for push notifications
    refreshToken: { type: String }, // Refresh token for token refresh mechanism
    lastDonationDate: { type: Date }, // Timestamp of the very last donation (blood or plasma)
    
    // Notification preferences for controlling which types of notifications user receives
    notificationPreferences: {
      email: { type: Boolean, default: true },
      push: { type: Boolean, default: true },
      urgentAlerts: { type: Boolean, default: true }
    }
  },
  { timestamps: true },
);

// 2dsphere index — enables MongoDB $near / $geoWithin proximity queries
userSchema.index({ location: "2dsphere" }, { sparse: true });

// Hash password and auto-increment userId before saving
userSchema.pre("save", async function () {
  const user = this;

  // Auto-increment userId
  if (user.isNew) {
    user.userId = await getNextSequence("userId");
  }

  // Hash password
  if (user.isModified("password")) {
    const salt = await bcrypt.genSalt(10);
    user.password = await bcrypt.hash(user.password, salt);
  }
});

// Match user entered password to hashed password in database
userSchema.methods.matchPassword = async function (enteredPassword) {
  return await bcrypt.compare(enteredPassword, this.password);
};

// Generate short-lived access token (15 minutes)
userSchema.methods.generateToken = function () {
  return jwt.sign({ id: this._id, role: this.role }, process.env.JWT_SECRET, {
    expiresIn: "15m",
  });
};

// Generate long-lived refresh token (30 days)
userSchema.methods.generateRefreshToken = function () {
  return jwt.sign({ id: this._id, type: "refresh" }, process.env.JWT_SECRET, {
    expiresIn: "30d",
  });
};

// Diagram Methods
userSchema.methods.login = function (email, password) {
  // Logic for login
};

userSchema.methods.logout = function () {
  // Logic for logout
};

userSchema.methods.updateProfile = function (name, email, phone, location) {
  // Logic to update profile
};

userSchema.methods.makeRequest = function (bloodType, date, location) {
  // Logic to make a donation request
};

userSchema.methods.bookAppointment = function (date, notes) {
  // Logic to book an appointment
};

userSchema.methods.cancelAppointment = function (appointmentId) {
  // Logic to cancel an appointment
};

userSchema.methods.receiveNotification = function (notification) {
  // Logic to receive a notification
};

const User = mongoose.model("User", userSchema);
module.exports = User;
