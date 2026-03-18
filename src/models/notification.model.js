const mongoose = require("mongoose");
const getNextSequence = require("../utils/autoIncrement");

const notificationSchema = new mongoose.Schema(
  {
    notificationId: { type: Number, unique: true },

    // Target recipient — either a user OR a hospital (one must be set)
    userId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
    },
    hospitalId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Hospital",
    },

    objective: { type: String, required: true },
    isRead: { type: Boolean, default: false },

    // Optional references for context
    appointmentId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Appointment",
    },
    alertId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "EmergencyAlert",
    },
    requestId: { type: mongoose.Schema.Types.ObjectId }, // generic ref (donation or receive)
  },
  { timestamps: true },
);

// Auto-increment notificationId before saving
notificationSchema.pre("save", async function () {
  if (this.isNew) {
    this.notificationId = await getNextSequence("notificationId");
  }
});

notificationSchema.methods.markRead = function () {
  this.isRead = true;
  return this.save();
};

const Notification = mongoose.model("Notification", notificationSchema);
module.exports = Notification;
