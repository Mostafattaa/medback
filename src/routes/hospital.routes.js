const express = require("express");
const router = express.Router();
const hospitalValidation = require('../validations/hospital.validation'); 
const appointmentValidation = require('../validations/appointment.validation');

const validate = require('../middleware/validate');
const {
  // Auth
  registerHospital,
  loginHospital,

  // Profile
  getHospitalProfile,
  updateHospitalProfile,

  // Requests
  getRequests,
  getRequestById,
  reviewRequest,

  // Matching
  getMatchedDonors,
  assignDonor,
  setUserAvailability,

  // Appointments
  scheduleAppointment,
  completeAppointment,
  rescheduleAppointment,

  // Donation history
  getDonationHistory,

  // Inventory
  addInventory,
  getInventory,
  updateInventory,

  // Notifications
  getHospitalNotifications,
  markHospitalNotifRead,

  // Alerts & Reports
  sendAlert,
  generateInventoryReport,

  // Dashboard
  getDashboardStats,
} = require("../controllers/hospital.controller");


const { protect, isHospital } = require("../middleware/auth.middleware");

// ─── Public ──────────────────────────────────────────────────────────────────
router.post(
  '/register',
  validate(hospitalValidation.registerHospital), 
  registerHospital 
);


router.post(
  "/login", 
  validate(hospitalValidation.loginHospital), 
  loginHospital
);

// ─── Protected (Hospital only) ───────────────────────────────────────────────
router.use(protect);
router.use(isHospital);

// Profile
router.get("/me", getHospitalProfile);
router.put("/profile", updateHospitalProfile);

// Dashboard
router.get("/dashboard-stats", getDashboardStats);

// Requests — list & detail
router.get("/requests", getRequests);
router.get("/requests/:type/:id", getRequestById);

// Requests — review (approve / deny)
router.patch("/review-request/:type/:id", reviewRequest);

// Matching
router.get("/matched-donors", getMatchedDonors);
router.patch("/requests/:type/:id/assign-donor", assignDonor);
router.patch("/users/:userId/availability", setUserAvailability);

// Appointments
router.post(
  '/schedule',
  validate(appointmentValidation.scheduleAppointment), 
  scheduleAppointment
);
router.patch("/appointments/:id/complete", completeAppointment);
router.patch("/appointments/:id/reschedule", rescheduleAppointment);

// Donation history
router.get("/donations/history", getDonationHistory);

// Blood Inventory
router.post("/inventory", addInventory);
router.get("/inventory", getInventory);
router.patch("/inventory/:id", updateInventory);

// Reports & Alerts
router.get("/inventory-report", generateInventoryReport);

const NotificationService = require("../services/notification.service"); 
router.post("/send-alert", sendAlert);

exports.sendAlert = async (req, res) => {
  try {
  
    const alert = await EmergencyAlert.create(req.body);

    console.log("--- [STEP 1] Alert saved in Database! ---");

    
    const dummyToken = "dummy_token_for_testing"; 
    
    console.log("--- [STEP 2] Attempting to send Push Notification... ---");
    
    await NotificationService.sendPushNotification(
      dummyToken,
      "🚨 Alert",
      ` needed blood ${alert.bloodType} in ${alert.location.address}`
    );

    // 3. الرد على Postman
    res.status(201).json({
      status: "success",
      message: "Alert created and notification triggered!",
      data: alert
    });

  } catch (error) {
    console.error("Error in sendAlert:", error);
    res.status(400).json({
      status: "fail",
      message: error.message
    });
  }
};

// Notifications
router.get("/notifications", getHospitalNotifications);
router.patch("/notifications/:id/read", markHospitalNotifRead);

module.exports = router;
