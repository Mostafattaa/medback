const Redis = require("ioredis");
require("dotenv").config();

const redis = new Redis(process.env.REDIS_URL, {
  
  connectTimeout: 10000, 
  retryStrategy(times) {
  
    const delay = Math.min(times * 50, 2000);
    return delay;
  },
  reconnectOnError(err) {
    const targetError = "READONLY";
    if (err.message.includes(targetError)) {
      return true; 
    }
    return false;
  }
});

redis.on("connect", () => {
    console.log("✅ Redis Cloud: Connected!");
});


redis.on("error", (err) => {
    if (err.code === 'ENOTFOUND') {
        console.error("❌ Redis Error: Hostname not found. Check your internet or Redis URL.");
    } else {
        console.error("❌ Redis Error:", err.message);
    }
});

module.exports = redis;