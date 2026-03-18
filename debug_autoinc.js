const mongoose = require("mongoose");
const Hospital = require("./src/models/hospital.model");
const fs = require("fs");
require("dotenv").config();

async function debug() {
  try {
    await mongoose.connect(process.env.MONGODB_URI);
    console.log("Connected");
    await Hospital.create({
      name: "Debug Hospital",
      address: "Debug Address",
      email: "debug@test.com",
    });
    console.log("Success");
  } catch (err) {
    fs.writeFileSync("debug_err.txt", err.stack || err.message);
    console.error("Failed");
  } finally {
    process.exit();
  }
}

debug();
