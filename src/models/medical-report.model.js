const mongoose = require("mongoose");
const getNextSequence = require("../utils/autoIncrement");

const medicalReportSchema = new mongoose.Schema(
  {
    reportId: { type: Number, unique: true },

    userId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
    },

    reportType: {
      type: String,
      required: true,
      default: "General",
      // e.g. "Blood Test", "X-Ray", "MRI", "CBC", "General"
    },

    // Cloudinary upload fields
    fileUrl: { type: String, required: true }, // Cloudinary secure URL
    publicId: { type: String }, // Cloudinary public_id (for deletion)
    originalName: { type: String }, // original filename from client

    // Optional — set by hospital/admin
    hospitalId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Hospital",
    },
  },
  { timestamps: true },
);

// Auto-increment reportId before saving
medicalReportSchema.pre("save", async function () {
  if (this.isNew) {
    this.reportId = await getNextSequence("medicalReportId");
  }
});

const MedicalReport = mongoose.model("MedicalReport", medicalReportSchema);
module.exports = MedicalReport;
