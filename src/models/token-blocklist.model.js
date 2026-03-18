const mongoose = require("mongoose");

const tokenBlocklistSchema = new mongoose.Schema(
  {
    token: {
      type: String,
      required: true,
      unique: true,
    },
    // Tokens will automatically be deleted from the database after 30 days
    // to keep the collection small, matching the JWT expiration time.
    createdAt: {
      type: Date,
      default: Date.now,
      expires: "30d",
    },
  },
  { timestamps: true },
);

const TokenBlocklist = mongoose.model("TokenBlocklist", tokenBlocklistSchema);
module.exports = TokenBlocklist;
