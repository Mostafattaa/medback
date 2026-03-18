const mongoose = require("mongoose");
const getNextSequence = require("../utils/autoIncrement");

const chatBotSchema = new mongoose.Schema(
  {
    chatbotId: { type: Number, unique: true },
    analyzeResults: { type: String },
    results: { type: String },
    recommendations: { type: String },
  },
  { timestamps: true }
);

// Auto-increment chatbotId before saving
chatBotSchema.pre("save", async function () {
  if (this.isNew) {
    this.chatbotId = await getNextSequence("chatbotId");
  }
});

chatBotSchema.methods.receive = function (message) {
  // Logic to receive message
};

chatBotSchema.methods.analyze = function (message) {
  // Logic to analyze message
};

chatBotSchema.methods.recommend = function () {
  // Logic to provide recommendations
  return this.recommendations;
};

const ChatBot = mongoose.model("ChatBot", chatBotSchema);
module.exports = ChatBot;
