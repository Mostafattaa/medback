const mongoose = require("mongoose");
const User = require("./src/models/user.model");
const DonationRequest = require("./src/models/donation-request.model");
const Hospital = require("./src/models/hospital.model");
require("dotenv").config();

async function runTests() {
  try {
    await mongoose.connect(
      process.env.MONGODB_URI || "mongodb://localhost:27017/blood_donation_test"
    );
    console.log("Connected to test database");

    // Clean up
    await User.deleteMany({});
    await Hospital.deleteMany({});

    // Create a User
    const user = await User.create({
      userId: 1,
      firstName: "John",
      lastName: "Doe",
      email: "john@example.com",
      password: "password123",
      role: "User",
    });
    console.log("User created:", user.email);

    // Create a Hospital
    const hospital = await Hospital.create({
      hospitalId: 1,
      name: "City Hospital",
      address: "123 Main St",
      email: "city@hospital.com",
    });
    console.log("Hospital created:", hospital.name);

    // Create a Donation Request
    const request = await DonationRequest.create({
      requestId: 1,
      userId: user._id,
      date: new Date(),
      location: "City Hospital",
      bloodType: "O+",
    });
    console.log("Donation Request created status:", request.status);

    console.log("Verification Success!");
    process.exit(0);
  } catch (err) {
    console.error("Verification Failed:", err.message);
    process.exit(1);
  }
}

runTests();
