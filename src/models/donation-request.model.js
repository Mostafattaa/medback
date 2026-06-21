const mongoose = require("mongoose");
const getNextSequence = require("../utils/autoIncrement");

const donationRequestSchema = new mongoose.Schema(
  {
    requestId: { type: Number, unique: true },

    userId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
    },

    date: { type: Date, required: true },
    bloodType: { type: String, required: true },
    donationType: { type: String,
        enum: ["Blood", "Plasma"],
        default: "Blood",
        lowercase: true,
     }, 
    isUrgent: { type: Boolean, default: false },

    // GeoJSON location — consistent with ReceiveRequest & EmergencyAlert
    location: {
      type: { type: String, enum: ["Point"] },
      coordinates: { type: [Number] }, // [longitude, latitude]
      address: { type: String },
    },

    status: {
      type: String,
      enum: [
        "Pending",
        "Matched",
        "Approved",
        "Completed",
        "Cancelled",
        "Rejected",
      ],
      default: "Pending",
    },

    hospitalId: {                         
  type: mongoose.Schema.Types.ObjectId,
  ref: "Hospital",
   },

    // Hospital that reviewed this request
    reviewedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Hospital",
    },

    // Donor assigned by hospital after matching
    donorId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
    },

    blockchainTxHash: { type: String },
    blockIndex: { type: Number },

    // Linked Receive Request if matched to a specific patient
    matchedReceiveRequest: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "ReceiveRequest"
    },
  },
  { timestamps: true },
);

donationRequestSchema.index({ location: "2dsphere" }, { sparse: true });

// Auto-increment requestId before saving
donationRequestSchema.pre("save", async function () {
  if (this.isNew) {
    this.requestId = await getNextSequence("requestId");
  }
});

donationRequestSchema.methods.accept = function () {
  this.status = "Approved";
  return this.save();
};
donationRequestSchema.methods.reject = function () {
  this.status = "Rejected";
  return this.save();
};
donationRequestSchema.methods.cancel = function () {
  this.status = "Cancelled";
  return this.save();
};
donationRequestSchema.methods.complete = function () {
  this.status = "Completed";
  return this.save();
};

const DonationRequest = mongoose.model(
  "DonationRequest",
  donationRequestSchema,
);
module.exports = DonationRequest;
