const mongoose = require("mongoose");
const User = require("./src/models/user.model");
const Hospital = require("./src/models/hospital.model");
const Appointment = require("./src/models/appointment.model");
const BloodInventory = require("./src/models/blood-inventory.model");
const ChatBot = require("./src/models/chatbot.model");
const DonationRequest = require("./src/models/donation-request.model");
const EmergencyAlert = require("./src/models/emergency-alert.model");
const MedicalRecord = require("./src/models/medical-record.model");
const MedicalReport = require("./src/models/medical-report.model");
const Message = require("./src/models/message.model");
const Notification = require("./src/models/notification.model");
const ReceiveRequest = require("./src/models/receive-request.model");
const Report = require("./src/models/report.model");
const Counter = require("./src/models/counter.model");

require("dotenv").config();

const seedData = async () => {
  try {
    const uri =
      process.env.MONGODB_URI || "mongodb://localhost:27017/blood_donation";

    // ─── PRODUCTION GUARD ─────────────────────────────────────────────────
    // Prevent accidental seed on production database
    if (process.env.NODE_ENV === "production" || process.env.VERCEL === "1") {
      console.error("❌ SEED BLOCKED: Cannot run seed.js in production environment!");
      console.error("   Set NODE_ENV=development or remove VERCEL=1 to run seed.");
      process.exit(1);
    }
    // Also guard against production MongoDB URIs (Atlas clusters)
    if (uri && uri.includes("mongodb+srv") && !process.env.ALLOW_PROD_SEED) {
      console.error("❌ SEED BLOCKED: Detected a MongoDB Atlas URI (cloud database).");
      console.error("   If you really want to seed a remote DB, set ALLOW_PROD_SEED=true");
      process.exit(1);
    }
    // ──────────────────────────────────────────────────────────────────────

    await mongoose.connect(uri);
    console.log("Connected to MongoDB for seeding...");

    // 0. Clear existing data and counters
    console.log("Clearing existing data...");
    await Promise.all([
      User.deleteMany({}),
      Hospital.deleteMany({}),
      Appointment.deleteMany({}),
      BloodInventory.deleteMany({}),
      ChatBot.deleteMany({}),
      DonationRequest.deleteMany({}),
      EmergencyAlert.deleteMany({}),
      MedicalRecord.deleteMany({}),
      MedicalReport.deleteMany({}),
      Message.deleteMany({}),
      Notification.deleteMany({}),
      ReceiveRequest.deleteMany({}),
      Report.deleteMany({}),
      Counter.deleteMany({}),
    ]);
    console.log("Cleared existing data and counters");

    // 1. Create Sample Hospitals
    console.log("Seeding Hospitals...");
    const hospitalData = [
      {
        name: "Dar Al-Foaud Hospital",
        address: "26th of July Corridor, First 6th of October, Giza Governorate 12568",
        email: "info@darelfoaud.com",
        password: "password123",
        phone: "01111111111",
        staffRole: "Medical Director",
        hasBloodBank: "Yes",
        isVerified: true,
        fcmToken: "dummy_hospital_fcm_token_1",
        location: {
          type: "Point",
          coordinates: [30.9575, 29.9922],
        },
      },
      {
        name: "Al-Salam International Hospital",
        address: "Corniche El Nile, Maadi, Cairo",
        email: "info@alsalam.com",
        password: "password123",
        phone: "01122222222",
        staffRole: "Admissions Head",
        hasBloodBank: "Yes",
        isVerified: true,
        fcmToken: "dummy_hospital_fcm_token_2",
        location: {
          type: "Point",
          coordinates: [31.2588, 29.9678],
        },
      },
    ];
    const hospitals = [];
    for (const data of hospitalData) {
      const h = await Hospital.create(data);
      hospitals.push(h);
    }
    console.log("Sample Hospitals seeded");

    // 2. Create Sample Users (all isVerified: true so they can log in)
    console.log("Seeding Users...");
    const userData = [
      {
        firstName: "Admin",
        lastName: "User",
        email: "admin@gmail.com",
        password: "123@Admin",
        role: "Admin",
        phone: "01000000001",
        age: 30,
        gender: "Male",
        isBanned: false,
        isVerified: true,
        profilePicture: "https://res.cloudinary.com/dummy/admin.jpg",
        location: {
          type: "Point",
          coordinates: [31.2357, 30.0444],
        },
      },
      {
        firstName: "Mostafa",
        lastName: "Atta",
        email: "mostafa@gmail.com",
        password: "password123",
        role: "User",
        phone: "01555555555",
        age: 22,
        gender: "Male",
        isAvailable: true,
        isBanned: false,
        isVerified: true,
        fcmToken: "dummy_fcm_token_mostafa",
        profilePicture: "https://res.cloudinary.com/dummy/mostafa.jpg",
        location: {
          type: "Point",
          coordinates: [30.958, 29.993],
        },
      },
      {
        firstName: "Ahmed",
        lastName: "Zaki",
        email: "ahmed@gmail.com",
        password: "password123",
        role: "User",
        phone: "01000000000",
        age: 25,
        gender: "Male",
        isAvailable: true,
        isBanned: false,
        isVerified: true,
        fcmToken: "dummy_fcm_token_ahmed",
        profilePicture: "https://res.cloudinary.com/dummy/ahmed.jpg",
        location: {
          type: "Point",
          coordinates: [31.259, 29.968],
        },
      },
    ];
    const users = [];
    for (const data of userData) {
      const u = await User.create(data);
      users.push(u);
    }
    console.log("Sample Users seeded");

    // 3. Create Sample ChatBots
    console.log("Seeding ChatBots...");
    const chatbotData = [
      {
        analyzeResults: "Initial health assessment based on user input",
        results: "Low risk factor identified for general health",
        recommendations: "Ensure 3 liters of water intake daily and maintain consistent sleep patterns.",
      },
      {
        analyzeResults: "Post-donation recovery screening",
        results: "Vitals within normal range, slight iron deficiency likely",
        recommendations: "Focus on iron-rich foods like spinach and red meat for the next 48 hours.",
      },
    ];
    const chatbots = [];
    for (const data of chatbotData) {
      const c = await ChatBot.create(data);
      chatbots.push(c);
    }
    console.log("Sample ChatBots seeded");

    // 4. Create Sample Blood Inventories
    console.log("Seeding BloodInventories...");
    const inventoryData = [
      {
        hospitalId: hospitals[0]._id,
        bloodType: "A+",
        availableBags: 10,
        requiredBags: 20,
        lastUpdate: new Date(),
      },
      {
        hospitalId: hospitals[1]._id,
        bloodType: "O-",
        availableBags: 5,
        requiredBags: 15,
        lastUpdate: new Date(),
      },
    ];
    for (const data of inventoryData) {
      await BloodInventory.create(data);
    }
    console.log("Sample BloodInventories seeded");

    // 5. Create Sample Donation Requests
    console.log("Seeding DonationRequests...");
    const donationRequestData = [
      {
        userId: users[1]._id,
        date: new Date(),
        location: { type: "Point", coordinates: [30.9575, 29.9922] },
        bloodType: "A+",
        status: "Pending",
        reviewedBy: hospitals[0]._id,
        blockchainTxHash: "0xdummyhash123",
        blockIndex: 12345,
      },
      {
        userId: users[2]._id,
        date: new Date(),
        location: { type: "Point", coordinates: [31.2588, 29.9678] },
        bloodType: "O-",
        status: "Approved",
        reviewedBy: hospitals[1]._id,
        blockchainTxHash: "0xdummyhash456",
        blockIndex: 12346,
      },
    ];
    for (const data of donationRequestData) {
      await DonationRequest.create(data);
    }
    console.log("Sample DonationRequests seeded");

    // 6. Create Sample Appointments
    console.log("Seeding Appointments...");
    const appointmentData = [
      {
        userId: users[1]._id,
        date: new Date(Date.now() + 86400000),
        notes: "Full medical screening before initial donation.",
        status: "Scheduled",
        scheduledBy: hospitals[0]._id,
        donationType: "blood"
      },
      {
        userId: users[2]._id,
        date: new Date(Date.now() + 172800000),
        notes: "Routine plasma donation. Patient has donated before.",
        status: "Scheduled",
        scheduledBy: hospitals[1]._id,
        donationType: "plasma"
      },
    ];
    const appointments = [];
    for (const data of appointmentData) {
      const a = await Appointment.create(data);
      appointments.push(a);
    }
    console.log("Sample Appointments seeded");

    // 7. Create Sample Receive Requests
    console.log("Seeding ReceiveRequests...");
    const receiveRequestData = [
      {
        userId: users[1]._id,
        bloodType: "A+",
        isUrgent: true,
        receivedDate: new Date("2026-03-10"),
        status: "Pending",
        blockchainTxHash: "0xdummyhash789",
        blockIndex: 12347,
        location: {
          type: "Point",
          coordinates: [30.9575, 29.9922],
          address: "Dar Al-Fouad, 6th October",
        },
      },
      {
        hospitalId: hospitals[1]._id,
        bloodType: "O-",
        isUrgent: true,
        receivedDate: new Date("2026-03-05"),
        status: "Matched",
        blockchainTxHash: "0xdummyhash012",
        blockIndex: 12348,
        location: {
          type: "Point",
          coordinates: [31.2588, 29.9678],
          address: "Al-Salam Hospital, Maadi",
        },
      },
    ];
    for (const data of receiveRequestData) {
      await ReceiveRequest.create(data);
    }
    console.log("Sample ReceiveRequests seeded");

    // 8. Create Sample Emergency Alerts
    console.log("Seeding EmergencyAlerts...");
    const alertData = [
      {
        hospitalId: hospitals[0]._id,
        bloodType: "A+",
        requiredBags: 10,
        radiusKm: 20,
        status: "Active",
        location: {
          type: "Point",
          coordinates: [30.9575, 29.9922],
          address: "Dar Al-Fouad, 6th October",
        },
      },
      {
        hospitalId: hospitals[1]._id,
        bloodType: "O-",
        requiredBags: 5,
        radiusKm: 20,
        status: "Active",
        location: {
          type: "Point",
          coordinates: [31.2588, 29.9678],
          address: "Al-Salam Hospital, Maadi",
        },
      },
    ];
    const alerts = [];
    for (const data of alertData) {
      const a = await EmergencyAlert.create(data);
      alerts.push(a);
    }
    console.log("Sample EmergencyAlerts seeded");

    // 9. Create Sample Medical Records
    console.log("Seeding MedicalRecords...");
    const medicalRecordData = [
      {
        userId: users[1]._id,
        dateOfBirth: new Date("2004-01-01"),
        gender: "Male",
        weight: 75,
        height: 180,
        bloodType: "A+",
        hemoglobin: 14.5,
        proteinLevel: 7.2,
        bloodPressureSystolic: 120,
        bloodPressureDiastolic: 80,
        pulse: 70,
        temperature: 36.6,
        chronicDiseases: "None",
        lastBloodDonationDate: new Date("2025-10-01"),
        plasmaDonationsThisYear: 0,
        permanentlyDeferred: false,
      },
      {
        userId: users[2]._id,
        dateOfBirth: new Date("2001-01-01"),
        gender: "Male",
        weight: 80,
        height: 175,
        bloodType: "O-",
        hemoglobin: 15.0,
        proteinLevel: 7.5,
        bloodPressureSystolic: 118,
        bloodPressureDiastolic: 78,
        pulse: 72,
        temperature: 36.5,
        chronicDiseases: "None",
        lastBloodDonationDate: new Date("2025-09-15"),
        plasmaDonationsThisYear: 0,
        permanentlyDeferred: false,
      },
    ];
    for (const data of medicalRecordData) {
      const r = new MedicalRecord(data);
      await r.save(); // use save() so pre-save eligibility hook fires
    }
    console.log("Sample MedicalRecords seeded");

    // 10. Create Sample Messages
    console.log("Seeding Messages...");
    const messageData = [
      {
        userId: users[1]._id,
        botId: chatbots[0]._id,
        questions: "What are the requirements for donating blood in Egypt?",
        symptoms: "Mild headache occasionally after long work hours",
      },
      {
        userId: users[2]._id,
        botId: chatbots[1]._id,
        questions: "Is it safe to donate if I had a cold last week?",
        symptoms: "Slight fatigue but no fever remaining",
      },
    ];
    const messages = [];
    for (const data of messageData) {
      const m = await Message.create(data);
      messages.push(m);
    }
    console.log("Sample Messages seeded");

    // 11. Create Sample Medical Reports
    console.log("Seeding MedicalReports...");
    const medicalReportData = [
      {
        userId: users[1]._id,
        reportType: "Comprehensive Blood Analysis",
        hospitalId: hospitals[0]._id,
        fileUrl: "https://res.cloudinary.com/dummy/blood_analysis.pdf",
        publicId: "medbridge/medical-reports/dummy1",
        originalName: "blood_analysis.pdf",
      },
      {
        userId: users[2]._id,
        reportType: "Annual Health Checkup Summary",
        hospitalId: hospitals[1]._id,
        fileUrl: "https://res.cloudinary.com/dummy/health_check.jpg",
        publicId: "medbridge/medical-reports/dummy2",
        originalName: "health_check.jpg",
      },
    ];
    for (const data of medicalReportData) {
      await MedicalReport.create(data);
    }
    console.log("Sample MedicalReports seeded");

    // 12. Create Sample Reports
    console.log("Seeding Reports...");
    const reportData = [
      {
        type: "General",
        content: "Detailed blood donation statistics for the Q4 2025 period showing increased participation.",
        hospitalId: hospitals[0]._id,
      },
      {
        type: "Inventory",
        content: "Weekly inventory audit showing high demand for O- negative blood types.",
        hospitalId: hospitals[1]._id,
      },
    ];
    for (const data of reportData) {
      await Report.create(data);
    }
    console.log("Sample Reports seeded");

    // 13. Create Sample Notifications
    console.log("Seeding Notifications...");
    const notificationData = [
      {
        userId: users[1]._id,
        objective: "Reminder: Your appointment at Dar Al-Foaud is tomorrow.",
        appointmentId: appointments[0]._id,
        alertId: alerts[0]._id,
        isRead: false,
      },
      {
        userId: users[2]._id,
        objective: "Urgent: Emergency blood shortage reported at Al-Salam Hospital.",
        appointmentId: appointments[1]._id,
        alertId: alerts[1]._id,
        isRead: true,
      },
    ];
    for (const data of notificationData) {
      await Notification.create(data);
    }
    console.log("Sample Notifications seeded");

    console.log("\n✅ Seeding complete!");
    console.log("─────────────────────────────────────────");
    console.log("Admin login:    admin@gmail.com   / 123@Admin");
    console.log("User login:     mostafa@gmail.com / password123");
    console.log("User login:     ahmed@gmail.com   / password123");
    console.log("Hospital login: info@darelfoaud.com / password123");
    console.log("Hospital login: info@alsalam.com    / password123");
    console.log("─────────────────────────────────────────");
    process.exit(0);
  } catch (error) {
    console.error("Error during seeding process:");
    console.error("Message:", error.message);
    if (error.errors) {
      console.error("Validation Errors:");
      Object.keys(error.errors).forEach((key) => {
        console.error(` - ${key}: ${error.errors[key].message}`);
      });
    }
    console.error("Stack:", error.stack);
    process.exit(1);
  }
};

seedData();
