const mongoose = require("mongoose");

/**
 * EmailQueue — stores failed email deliveries for retry.
 */
const emailQueueSchema = new mongoose.Schema(
  {
    to: { type: String, required: true },
    subject: { type: String, required: true },
    templateName: { type: String },
    replacements: { type: mongoose.Schema.Types.Mixed },
    retryCount: { type: Number, default: 0 },
    maxRetries: { type: Number, default: 3 },
    nextRetry: { type: Date, default: () => new Date(Date.now() + 15 * 60 * 1000) },
    lastError: { type: String },
    status: {
      type: String,
      enum: ["pending", "processing", "failed", "sent"],
      default: "pending",
    },
  },
  { timestamps: true }
);

emailQueueSchema.index({ status: 1, nextRetry: 1 });
// Auto-expire sent/failed entries after 7 days
emailQueueSchema.index({ updatedAt: 1 }, { expireAfterSeconds: 7 * 24 * 60 * 60 });

const EmailQueue = mongoose.model("EmailQueue", emailQueueSchema);
module.exports = EmailQueue;
