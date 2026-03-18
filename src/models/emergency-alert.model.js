const mongoose = require("mongoose");
const getNextSequence = require("../utils/autoIncrement");

const emergencyAlertSchema = new mongoose.Schema(
  {
    alertId: { type: Number, unique: true },

    // Who triggered the alert — hospital or user
    hospitalId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Hospital",
    },
    userId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
    },

    bloodType: { type: String }, // Optional: target a specific blood type
    requiredBags: { type: Number, required: true },

    // GeoJSON Point — used to notify nearby users & hospitals within radius
    location: {
      type: {
        type: String,
        enum: ["Point"],
        required: true,
      },
      coordinates: {
        type: [Number], // [longitude, latitude]
        required: true,
      },
      address: { type: String }, // Human-readable label
    },

    radiusKm: { type: Number, default: 20 }, // Notify within this radius (km)

    status: {
      type: String,
      enum: ["Active", "Resolved"],
      default: "Active",
    },
  },
  { timestamps: true },
);

// Auto-increment alertId before saving
emergencyAlertSchema.pre("save", async function () {
  if (this.isNew) {
    this.alertId = await getNextSequence("alertId");
  }
});

// 2dsphere index — enables proximity-based notification queries
emergencyAlertSchema.index({ location: "2dsphere" });

emergencyAlertSchema.methods.createNotification = function (objective) {
  console.log(`Notification created for alert ${this._id}: ${objective}`);
};

emergencyAlertSchema.methods.resolve = function () {
  this.status = "Resolved";
  return this.save();
};

const EmergencyAlert = mongoose.model("EmergencyAlert", emergencyAlertSchema);
module.exports = EmergencyAlert;
