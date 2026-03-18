const cloudinary = require("cloudinary").v2;
const { CloudinaryStorage } = require("multer-storage-cloudinary");
const multer = require("multer");

// Configure Cloudinary — reads from .env
cloudinary.config({
  cloud_name: process.env.CLOUDINARY_CLOUD_NAME,
  api_key: process.env.CLOUDINARY_API_KEY,
  api_secret: process.env.CLOUDINARY_API_SECRET,
});

// ── Medical Reports storage (PDF / images — lab results, X-rays, etc.) ────────
const reportStorage = new CloudinaryStorage({
  cloudinary,
  params: {
    folder: "medbridge/medical-reports",
    allowed_formats: ["pdf", "png", "jpg", "jpeg"],
    resource_type: "auto", // supports both images and raw (PDF)
  },
});

// ── Profile Picture storage ───────────────────────────────────────────────────
const avatarStorage = new CloudinaryStorage({
  cloudinary,
  params: {
    folder: "medbridge/avatars",
    allowed_formats: ["png", "jpg", "jpeg", "webp"],
    transformation: [
      { width: 400, height: 400, crop: "fill", gravity: "face" },
    ],
  },
});

const uploadReport = multer({
  storage: reportStorage,
  limits: { fileSize: 10 * 1024 * 1024 }, // 10 MB
});

const uploadAvatar = multer({
  storage: avatarStorage,
  limits: { fileSize: 5 * 1024 * 1024 }, // 5 MB
});

module.exports = { cloudinary, uploadReport, uploadAvatar };
