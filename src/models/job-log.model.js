const mongoose = require("mongoose");

/**
 * JobLog — tracks background job executions for monitoring and debugging.
 */
const jobLogSchema = new mongoose.Schema(
  {
    jobName: { type: String, required: true, index: true },
    status: {
      type: String,
      enum: ["running", "success", "failed"],
      required: true,
    },
    startTime: { type: Date, required: true },
    endTime: { type: Date },
    durationMs: { type: Number },
    recordsProcessed: { type: Number, default: 0 },
    error: { type: String },
    metadata: { type: mongoose.Schema.Types.Mixed },
  },
  { timestamps: true }
);

// Index for dashboard queries — latest logs per job
jobLogSchema.index({ jobName: 1, startTime: -1 });

// Auto-expire logs after 30 days
jobLogSchema.index({ createdAt: 1 }, { expireAfterSeconds: 30 * 24 * 60 * 60 });

const JobLog = mongoose.model("JobLog", jobLogSchema);
module.exports = JobLog;
