const express = require("express");
const { registerSchema } = require("../validations/user.validation");
const { loginSchema } = require('../validations/user.validation');
const {
  forgotPasswordSchema,
  resetPasswordSchema,
} = require("../validations/user.validation");
const medicalRecordValidation = require("../validations/medicalRecord.validation");
const medicalRecordController = require("../controllers/medicalRecord.controller");
const {
  forgotPassword,
  resetPassword,
} = require("../controllers/user.controller");
const validate = require("../middleware/validate");

const router = express.Router();
const {
  // Auth
  login,
  logout,
  registerUser,
  verifyEmail,
  resendOtp,
  refreshToken,

  // Profile & Dashboard
  getProfile,
  updateProfile,
  getDashboardStats,

  // Donation Requests
  makeRequest,
  respondToDonationRequest,
  updateDonationRequest,

  // Receive Requests
  makeReceiveRequest,
  updateReceiveRequest,

  // My Requests (both types)
  getMyRequests,
  cancelRequest,

  // Donation History
  getDonationHistory,

  // Appointments
  bookAppointment,
  getAppointments,
  cancelAppointment,

  // Medical Record
  getEligibilityStatus,
  getCompatibility,

  // Notifications
  getNotifications,
  markNotificationRead,
  markAllNotificationsRead,

  // Uploads
  uploadMedicalReport,
  getMedicalReports,
  deleteMedicalReport,
  uploadAvatar,
  updateFcmToken,

  // Blood Board
  getBloodBoard,
  acceptBloodBoardRequest,
  getRequestById,

  // Password
  changePassword,
} = require("../controllers/user.controller");
const { protect, isUser } = require("../middleware/auth.middleware");
const {
  uploadReport,
  uploadAvatar: avatarUpload,
} = require("../middleware/upload.middleware");

// ─── Public ──────────────────────────────────────────────────────────────────
router.post("/login", validate(loginSchema), login);
//router.post("/register", registerUser);
router.post("/register", validate(registerSchema), registerUser);
router.post("/verify-email", verifyEmail);
router.post("/resend-otp", resendOtp);
router.post("/refresh-token", refreshToken);

//forget passwword
router.post("/forgot-password", validate(forgotPasswordSchema), forgotPassword);
router.post("/reset-password", validate(resetPasswordSchema), resetPassword);

// Public blood board — live receive requests (no auth required to view)
router.get("/blood-board", getBloodBoard);
router.post(
  "/blood-board/:id/accept",
  protect,
  isUser,
  acceptBloodBoardRequest,
);

// ─── Protected (authenticated user) ──────────────────────────────────────────
router.use(protect);

// Auth
router.post("/logout", logout);
router.patch("/change-password", changePassword);

// Profile
router.get("/me", getProfile);
router.put("/profile", updateProfile);
router.patch("/update-fcm-token", updateFcmToken);

// Dashboard summary
router.get("/dashboard", getDashboardStats);

// Donation Requests
router.post("/make-request", isUser, makeRequest);
router.patch(
  "/requests/donation/:id/respond",
  isUser,
  respondToDonationRequest,
);

// Receive Requests
router.post("/receive-request", isUser, makeReceiveRequest);
router.put("/receive-request/:id", isUser, updateReceiveRequest);

// Donation Request update
router.put("/donation-request/:id", isUser, updateDonationRequest);

// My Requests — view & cancel (both donation and receive)
router.get("/my-requests", getMyRequests); // ?type=donation|receive
router.get("/requests/:type/:id", getRequestById);
router.patch("/requests/:type/:id/cancel", cancelRequest); // :type = donation | receive

// Donation History
router.get("/donation-history", getDonationHistory);

// Appointments
router.post("/book-appointment", isUser, bookAppointment);
router.get("/appointments", getAppointments);
router.patch("/appointments/:id/cancel", cancelAppointment);

// Medical Record
router.post(
  "/medical-record",
  validate(medicalRecordValidation.createOrUpdateRecord),
  medicalRecordController.updateMyRecord,
);

router.get("/medical-record", medicalRecordController.getMyRecord);

router.put(
  "/medical-record",
  validate(medicalRecordValidation.createOrUpdateRecord),
  medicalRecordController.updateMyRecord,
);

// Eligibility & Compatibility (auto-calculated from medical record)
router.get("/eligibility", getEligibilityStatus);
router.get("/compatibility", getCompatibility);

// Notifications
router.get("/notifications", getNotifications);
router.patch("/notifications/read-all", markAllNotificationsRead); // must be before /:id/read
router.patch("/notifications/:id/read", markNotificationRead);

// Medical Reports (file upload via Cloudinary)
router.post(
  "/upload-report",
  uploadReport.single("report"),
  uploadMedicalReport,
);
router.get("/reports", getMedicalReports);
router.delete("/reports/:id", deleteMedicalReport);

// Profile Picture
router.post("/upload-avatar", avatarUpload.single("avatar"), uploadAvatar);

module.exports = router;
