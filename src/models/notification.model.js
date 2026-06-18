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

    // NEW FIELDS for priority automation features
    type: {
      type: String,
      enum: ["reminder", "eligibility", "urgent", "inventory", "general", "reschedule_request", "reschedule_pending", "reschedule_accepted", "reschedule_proposed", "reschedule_approved"],
      default: "general"
    },
    metadata: { type: mongoose.Schema.Types.Mixed } // Flexible data storage
  },
  { timestamps: true },
);

// Index for deduplication check
notificationSchema.index({ userId: 1, objective: 1, requestId: 1, createdAt: 1 });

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
