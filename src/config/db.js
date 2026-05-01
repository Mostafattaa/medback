const mongoose = require("mongoose");
require("dotenv").config();
const cleanupUnverifiedUsers = require("../utils/cleanupUnverified");

let cachedConnection = null;
let cachedPromise = null;
let cleanupStarted = false; // ← عشان منشغلوش أكتر من مرة

const connectDB = async () => {
  if (cachedConnection && mongoose.connection.readyState === 1) {
    console.log("Using cached MongoDB connection");
    return cachedConnection;
  }

  if (!cachedPromise) {
    console.log("Creating new MongoDB connection promise...");
    cachedPromise = mongoose.connect(
      process.env.MONGODB_URI || "mongodb://localhost:27017/blood_donation",
      {
        maxPoolSize: 10,
        serverSelectionTimeoutMS: 5000,
        socketTimeoutMS: 45000,
      }
    ).then((conn) => {
      cachedConnection = conn;
      console.log(`MongoDB Connected: ${conn.connection.host}`);
      
      // ← شغلي الـ cleanup بعد ما الـ DB تتوصل مرة واحدة بس (معطّل في Vercel)
      if (!cleanupStarted && process.env.VERCEL !== "1") {
        cleanupStarted = true;
        console.log("⏰ Cleanup interval registered");
        setInterval(cleanupUnverifiedUsers, 1 * 60 * 60 * 1000); // Once per hour
      }
      
      return conn;
    }).catch(error => {
      cachedPromise = null; // Reset promise on failure so we can try again
      console.error(`Database connection failed: ${error.message}`);
      throw error;
    });
  }

  return cachedPromise;
};

module.exports = connectDB;
