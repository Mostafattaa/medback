const mongoose = require("mongoose");
const getNextSequence = require("../utils/autoIncrement");

const messageSchema = new mongoose.Schema(
  {
    messageId: { type: Number, unique: true },
    questions: { type: String },
    symptoms: { type: String },
    mode: { type: String, enum: ["text", "scan"], default: "text" },
    imageUrl: { type: String },
    scanType: { type: String, enum: ["Brain MRI", "COVID CT", "Brain Tumor", "COVID"] },
    analysisResult: {
      label: { type: String },
      confidence: { type: Number },
      reportAr: { type: String },
    },
    date: { type: Date, default: Date.now },
    userId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
    },
    botId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "ChatBot",
    },
  },
  { timestamps: true }
);

// Auto-increment messageId before saving
messageSchema.pre("save", async function () {
  if (this.isNew) {
    this.messageId = await getNextSequence("messageId");
  }
});

messageSchema.methods.addQuestions = function (questions) {
  this.questions = questions;
  return this.save();
};

messageSchema.methods.addSymptoms = function (symptoms) {
  this.symptoms = symptoms;
  return this.save();
};

const Message = mongoose.model("Message", messageSchema);
module.exports = Message;
