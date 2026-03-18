const mongoose = require("mongoose");
const getNextSequence = require("../utils/autoIncrement");

const reportSchema = new mongoose.Schema(
  {
    reportId: { type: Number, unique: true },
    generatedAt: { type: Date, default: Date.now },
    content: { type: String },
    type: {
      type: String,
      enum: ["General", "Inventory", "Medical"],
      default: "General",
    },
    hospitalId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Hospital",
    },
  },
  { timestamps: true }
);

// Auto-increment reportId before saving
reportSchema.pre("save", async function () {
  if (this.isNew) {
    this.reportId = await getNextSequence("reportId");
  }
});

reportSchema.methods.summary = function () {
  // Logic to return report summary
  return this.content.substring(0, 100);
};

reportSchema.methods.export = function (format) {
  // Logic to export report in specific format
};

const Report = mongoose.model("Report", reportSchema);
module.exports = Report;
