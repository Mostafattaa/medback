const mongoose = require("mongoose");
require("dotenv").config();
const cleanupUnverifiedUsers = require("../utils/cleanupUnverified");

let cachedConnection = null;
let cleanupStarted = false; // ← عشان منشغلوش أكتر من مرة

const connectDB = async () => {
  if (cachedConnection && mongoose.connection.readyState === 1) {
    console.log('Using cached MongoDB connection');
    return cachedConnection;
  }

  try {
    const conn = await mongoose.connect(
      process.env.MONGODB_URI || "mongodb://localhost:27017/blood_donation",
      {
        maxPoolSize: 10,
        serverSelectionTimeoutMS: 5000,
        socketTimeoutMS: 45000,
      }
    );
    
    cachedConnection = conn;
    console.log(`MongoDB Connected: ${conn.connection.host}`);

    // ← شغلي الـ cleanup بعد ما الـ DB تتوصل مرة واحدة بس
    if (!cleanupStarted) {
      cleanupStarted = true;
      console.log("⏰ Cleanup interval registered");
      setInterval(cleanupUnverifiedUsers, 10 * 1000);
    }

    return conn;
  } catch (error) {
    console.error(`Error: ${error.message}`);
    if (process.env.VERCEL !== '1') {
      process.exit(1);
    }
    throw error;
  }
};

module.exports = connectDB;