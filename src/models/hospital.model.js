const mongoose = require("mongoose");
const bcrypt = require("bcryptjs");
const getNextSequence = require("../utils/autoIncrement");

const hospitalSchema = new mongoose.Schema(
  {
    hospitalId: { type: Number, unique: true },
    name: { type: String, required: true },
    address: { type: String, required: true }, // Human-readable address

    // GeoJSON Point — enables $near / $geoWithin queries for proximity matching
    location: {
      type: {
        type: String,
        enum: ["Point"],
        required: true,
      },
      coordinates: {
        type: [Number], // [longitude, latitude]  — matches Google Maps lng/lat order
        required: true,
      },
    },

    email: { type: String, required: true, unique: true },
    password: { type: String, required: true },
    phone: { type: String },
    staffRole: { type: String, default: "Hospital Staff" },
    hasBloodBank: { type: String, enum: ["Yes", "No"], default: "No" },

    // Admin moderation
    isVerified: { type: Boolean, default: false }, // Admin must verify before hospital can operate
    fcmToken: { type: String }, // Firebase Cloud Messaging token for push notifications
    refreshToken: { type: String }, // Refresh token for token refresh mechanism
  },
  { timestamps: true },
);

// Auto-increment hospitalId and hash password before saving
hospitalSchema.pre("save", async function () {
  const hospital = this;

  if (hospital.isNew) {
    hospital.hospitalId = await getNextSequence("hospitalId");
  }

  if (hospital.isModified("password")) {
    const salt = await bcrypt.genSalt(10);
    hospital.password = await bcrypt.hash(hospital.password, salt);
  }
});

// 2dsphere index — enables MongoDB geospatial queries
hospitalSchema.index({ location: "2dsphere" });

const jwt = require("jsonwebtoken");

hospitalSchema.methods.matchPassword = async function (enteredPassword) {
  return await bcrypt.compare(enteredPassword, this.password);
};

// Generate short-lived access token (15 minutes)
hospitalSchema.methods.generateToken = function () {
  return jwt.sign({ id: this._id, role: "Hospital" }, process.env.JWT_SECRET, {
    expiresIn: "15m",
  });
};

// Generate long-lived refresh token (30 days)
hospitalSchema.methods.generateRefreshToken = function () {
  return jwt.sign({ id: this._id, type: "refresh" }, process.env.JWT_SECRET, {
    expiresIn: "30d",
  });
};

hospitalSchema.methods.sendAlert = function (requiredBags, location) {
  // Logic to create an EmergencyAlert
};

hospitalSchema.methods.generateInventoryReport = function () {
  // Logic to generate a Report (Inventory type)
};

hospitalSchema.methods.reviewRequest = function (request) {
  console.log(`Reviewing request: ${request._id}`);
};

hospitalSchema.methods.scheduleAppointment = function (user, date, notes) {
  console.log(`Scheduling appointment for user ${user._id} on ${date}`);
};


const Hospital = mongoose.model("Hospital", hospitalSchema);
module.exports = Hospital;
