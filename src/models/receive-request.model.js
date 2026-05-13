const mongoose = require("mongoose");
const getNextSequence = require("../utils/autoIncrement");

const receiveRequestSchema = new mongoose.Schema(
  {
    receiveId: { type: Number, unique: true },

    // Who submitted this request — either a User or a Hospital
    userId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
    },
    hospitalId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Hospital",
    },

    // Request details
    bloodType: { type: String, required: true },
    isUrgent: { type: Boolean, default: false }, // true = Emergency (broadcast to nearby), false = Scheduled

    // GeoJSON Point — required for geo-filtering (nearby alerts)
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
      address: { type: String }, // Human-readable address (e.g. from Google Maps reverse geocode)
    },

    receivedDate: { type: Date },

    // For hospital-submitted requests (on behalf of a patient)
    patientName: { type: String },
    patientPhone: { type: String },
    notes: { type: String },

    status: {
      type: String,
      enum: ["Pending", "Matched", "Approved", "Completed", "Cancelled"],
      default: "Pending",
    },

    // Hospital that reviewed/handled this request
    reviewedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Hospital",
    },

    // Fulfillment method used when approving
    fulfillmentMethod: {
      type: String,
      enum: ["inventory", "donor", "alert"],
    },

    // Donor assigned to this request (if matched from public board)
    donorId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
    },

    blockchainTxHash: { type: String },
    blockIndex: { type: Number },

    // Linked Donation Request if matched from a specific donor's request
    matchedDonationRequest: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "DonationRequest"
    },
  },
  { timestamps: true },
);

// Auto-increment receiveId before saving
receiveRequestSchema.pre("save", async function () {
  if (this.isNew) {
    this.receiveId = await getNextSequence("receiveId");
  }
});

// 2dsphere index — enables MongoDB $near and $geoWithin queries
receiveRequestSchema.index({ location: "2dsphere" });

receiveRequestSchema.methods.updateStatus = function (newStatus) {
  this.status = newStatus;
  return this.save();
};

receiveRequestSchema.methods.cancel = function () {
  this.status = "Cancelled";
  return this.save();
};

const ReceiveRequest = mongoose.model("ReceiveRequest", receiveRequestSchema);
module.exports = ReceiveRequest;
