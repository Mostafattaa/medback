const mongoose = require("mongoose");
const getNextSequence = require("../utils/autoIncrement");

const appointmentSchema = new mongoose.Schema(
  {
    appointmentId: { type: Number, unique: true },
    userId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
    },
    date: { type: Date, required: true },
    notes: { type: String },
    status: {
      type: String,
      enum: ["Scheduled", "Completed", "Cancelled"],
      default: "Scheduled",
    },
    scheduledBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Hospital",
    },
  },
  { timestamps: true }
);

// Auto-increment appointmentId before saving
appointmentSchema.pre("save", async function () {
  if (this.isNew) {
    this.appointmentId = await getNextSequence("appointmentId");
  }
});

appointmentSchema.methods.markCompleted = function () {
  this.status = "Completed";
  return this.save();
};

appointmentSchema.methods.cancel = function () {
  this.status = "Cancelled";
  return this.save();
};

appointmentSchema.methods.reschedule = function (newDate) {
  this.date = newDate;
  return this.save();
};

const Appointment = mongoose.model("Appointment", appointmentSchema);
module.exports = Appointment;
