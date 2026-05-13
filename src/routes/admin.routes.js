const express = require("express");
const router = express.Router();
const {
  getAllUsers,
  deleteUser,
  toggleUserBan,
  getAllHospitals,
  deleteHospital,
  verifyHospital,
  rejectHospital,
  getAllDonationRequests,
  getAllReceiveRequests,
  updateDonationRequest,
  getAllAlerts,
  getAllAppointments,
  getDashboardStats,
} = require("../controllers/admin.controller");
const { changePassword } = require("../controllers/user.controller");
const { protect, isAdmin } = require("../middleware/auth.middleware");

// All admin routes require authentication + Admin role
router.use(protect);
router.use(isAdmin);

// Profile & Account
router.patch("/change-password", changePassword);

// Users
router.get("/users", getAllUsers);
router.delete("/users/:id", deleteUser);
router.patch("/users/:id/ban", toggleUserBan);

// Hospitals
router.get("/hospitals", getAllHospitals);
router.delete("/hospitals/:id", deleteHospital);
router.patch("/hospitals/:id/verify", verifyHospital);
router.patch("/hospitals/:id/reject", rejectHospital);

// Requests
router.get("/donation-requests", getAllDonationRequests);
router.patch("/donation-requests/:id", updateDonationRequest);
router.get("/receive-requests", getAllReceiveRequests);

// Emergencies & Reports
router.get("/alerts", getAllAlerts);
router.get("/appointments", getAllAppointments);

// Dashboard
router.get("/stats", getDashboardStats);

module.exports = router;
