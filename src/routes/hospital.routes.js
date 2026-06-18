const express = require("express");
const router = express.Router();
const hospitalValidation = require('../validations/hospital.validation'); 
const appointmentValidation = require('../validations/appointment.validation');

const validate = require('../middleware/validate');
const medicalRecordController = require('../controllers/medicalRecord.controller');
const {
  // Auth
  registerHospital,
  loginHospital,
  logoutHospital,
  refreshHospitalToken,

  // Profile
  getHospitalProfile,
  updateHospitalProfile,

  // Requests
  getRequests,
  getRequestById,
  reviewRequest,
  getFulfillmentOptions,

  // Matching
  getMatchedDonors,
  assignDonor,
  setUserAvailability,
  getEligibleRequestsForDonor,
  assignDonorToReceiveRequest,

  // Appointments
  scheduleAppointment,
  completeAppointment,
  rescheduleAppointment,
  cancelAppointment,
  getHospitalAppointments,

  // Donation history
  getDonationHistory,

  // Inventory
  addInventory,
  getInventory,
  updateInventory,
  triggerInventoryAlert,

  // Notifications
  getHospitalNotifications,
  markHospitalNotifRead,

  // Alerts & Reports
  sendAlert,
  generateInventoryReport,

  // Dashboard
  getDashboardStats,
  
  // Hospital receive request
  submitReceiveRequestForPatient,

  // New Donation-to-Patient matching
  getEligiblePatientsForDonation,

  // Password
  changePasswordHospital,

  // Reschedule Review
  getPendingReschedules,
  acceptReschedule,
  proposeReschedule,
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

router.post('/refresh-token', refreshHospitalToken);

// ─── Protected (Hospital only) ───────────────────────────────────────────────
router.use(protect);
router.use(isHospital);

// Auth
router.post("/logout", logoutHospital);
router.patch("/change-password", changePasswordHospital);

// Profile
router.get("/me", getHospitalProfile);
router.put("/profile", updateHospitalProfile);

// Dashboard
router.get("/dashboard-stats", getDashboardStats);

// Requests — list & detail
router.get("/requests", getRequests);
router.get("/requests/:type/:id", getRequestById);
router.get("/requests/receive/:id/fulfillment-options", getFulfillmentOptions);
router.get("/donation/:id/eligible-patients", getEligiblePatientsForDonation);

// Requests — review (approve / deny)
router.patch("/review-request/:type/:id", reviewRequest);

// Matching
router.get("/matched-donors", getMatchedDonors);
router.get("/donor/:donorId/eligible-requests", getEligibleRequestsForDonor);
router.post("/assign-donor-to-request", assignDonorToReceiveRequest);
router.patch("/requests/:type/:id/assign-donor", assignDonor);
router.patch("/users/:userId/availability", setUserAvailability);

// Appointments
router.get("/appointments", getHospitalAppointments);
router.post(
  '/schedule',
  validate(appointmentValidation.scheduleAppointment), 
  scheduleAppointment
);
router.patch("/appointments/:id/complete", completeAppointment);
router.patch("/appointments/:id/reschedule", rescheduleAppointment);
router.patch("/appointments/:id/cancel", cancelAppointment);

// Reschedule Review
router.get("/reschedule-requests", getPendingReschedules);
router.post("/reschedule-requests/:appointmentId/accept", acceptReschedule);
router.post("/reschedule-requests/:appointmentId/propose", proposeReschedule);

// Donation history
router.get("/donations/history", getDonationHistory);

// Hospital receive request (on behalf of patient)
router.post("/receive-request", submitReceiveRequestForPatient);

// Blood Inventory
router.post("/inventory", addInventory);
router.get("/inventory", getInventory);
router.patch("/inventory/:id", updateInventory);
router.post("/inventory/:id/alert", triggerInventoryAlert);

// Reports & Alerts
router.get("/inventory-report", generateInventoryReport);

router.post("/send-alert", sendAlert);

// Notifications
router.get("/notifications", getHospitalNotifications);
router.patch("/notifications/read-all", async (req, res) => {
  try {
    const Notification = require("../models/notification.model");
    await Notification.updateMany(
      { hospitalId: req.hospital._id, isRead: false },
      { isRead: true }
    );
    res.json({ message: "All notifications marked as read" });
  } catch (error) {
    res.status(400).json({ message: error.message });
  }
});
router.patch("/notifications/:id/read", markHospitalNotifRead);

// Medical Records (view donor record, update deferral)
router.get("/medical-record/:userId", medicalRecordController.getRecordByUserId);
router.patch("/medical-record/:userId/deferral", medicalRecordController.updateDeferralStatus);

module.exports = router;
