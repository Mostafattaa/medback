require("./instrument.js");
require("dotenv").config();
const express = require("express");
const rabbitMQ = require('./utils/rabbitMQ');
const startNotificationConsumer = require('./consumers/notifications.consumer');
const startEmergencyConsumer = require('./consumers/emergency.consumer');
const startEligibilityConsumer = require('./consumers/eligibility.consumer');
const startInventoryConsumer = require('./consumers/inventory.consumer');
const startAppointmentConsumer = require('./consumers/appointment.consumer');
const morgan = require("morgan");
const logger = require("./utils/logger");
const Sentry = require("@sentry/node");
const cors = require("cors");
const connectDB = require("./config/db");
const globalErrorHandler = require("./middleware/errorMiddleware");
const helmet = require("helmet");
const AppError = require("./utils/app.error");
const rateLimit = require("express-rate-limit");
const swaggerSpec = require("./config/swagger");
const { blockchainInstance } = require("./blockchain/blockchain");

// API Base URL: https://medbackk.vercel.app
// Local: http://localhost:5000

const globalLimiter = rateLimit({
  max: 5000,
  windowMs: 60 * 60 * 1000,
  message: "Too many requests from this IP, please try again in an hour!",
});
const authLimiter = rateLimit({
  max: 5,
  windowMs: 15 * 60 * 1000,
  message: "Too many password reset attempts, please try again after 15 minutes",
});

const app = express();

// Trust proxy is required if you are behind a proxy like Vercel to get the real client IP.
// Otherwise, all requests will seem to come from the same proxy IP, hitting the rate limit quickly.
app.set("trust proxy", 1);

// ─────────────────────────────────────────────────────────────────────────────
// CORS — MUST be the very first middleware.
// If anything (DB connect, sanitization, etc.) runs before this and throws or
// returns early, the response goes out with NO CORS headers at all.
// ─────────────────────────────────────────────────────────────────────────────
const corsOptions = {
  origin: function (origin, callback) {
    if (!origin) return callback(null, true);
    const allowedOrigins = process.env.ALLOWED_ORIGINS
      ? process.env.ALLOWED_ORIGINS.split(",").map((o) => o.trim())
      : [
          "http://localhost:3000",
          "http://localhost:3001",
          "http://localhost:5173",
          "https://medbackk.vercel.app",
          "https://medbridgee.vercel.app",
        ];
    if (allowedOrigins.indexOf(origin) !== -1 || process.env.NODE_ENV === "development") {
      callback(null, true);
    } else {
      console.warn(`Blocked by CORS: ${origin}`);
      callback(null, false);
    }
  },
  credentials: true,
  optionsSuccessStatus: 200,
  methods: ["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
  allowedHeaders: ["Content-Type", "Authorization", "X-Requested-With"],
  exposedHeaders: ["Content-Range", "X-Content-Range"],
  maxAge: 86400,
};

app.use(cors(corsOptions));
// Explicit preflight handler (Express 5 requires a regex, not "*")
app.options(/.*/, cors(corsOptions));

app.use(morgan('combined', { 
  stream: { write: (message) => logger.info(message.trim()) } 
}));

// Sanitization
app.use((req, res, next) => {
  const sanitize = (obj) => {
    if (obj instanceof Object) {
      for (var key in obj) {
        if (/^\$/.test(key)) {
          delete obj[key];
        } else {
          sanitize(obj[key]);
        }
      }
    }
    return obj;
  };
  req.body = sanitize(req.body);
  req.params = sanitize(req.params);
  next();
});

// Database connection state (lazy initialization)
let isConnected = false;

app.use(async (req, res, next) => {
  if (!isConnected) {
    try {
      await connectDB();
      isConnected = true;
      console.log("Database connected successfully");
    } catch (error) {
      console.error("Database connection failed in middleware:", error.message);
      return res.status(500).json({ status: 'error', message: 'Database connection failed' });
    }
  }
  next();
});

// limits
app.use("/api", globalLimiter);
app.use("/api/user/forgot-password", authLimiter);
app.use("/api/user/reset-password", authLimiter);

// Middleware
app.use(express.json());
app.use(
  helmet({
    contentSecurityPolicy: {
      directives: {
        defaultSrc: ["'self'"],
        scriptSrc: ["'self'", "'unsafe-inline'", "https://unpkg.com"],
        styleSrc: ["'self'", "'unsafe-inline'", "https://unpkg.com"],
        imgSrc: ["'self'", "data:", "https://unpkg.com", "https://validator.swagger.io"],
        connectSrc: ["'self'", "https://unpkg.com", "https://validator.swagger.io"],
      },
    },
  }),
);

// Swagger docs
app.get(["/api-docs", "/api-docs/"], (req, res) => {
  const specJson = JSON.stringify(swaggerSpec);
  const html = `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8"/>
  <title>MedBridge API Docs</title>
  <link rel="stylesheet" href="https://unpkg.com/swagger-ui-dist@5/swagger-ui.css"/>
  <style>
    body { background: #1a1a1a; }
    .swagger-ui { filter: invert(88%) hue-rotate(180deg); }
    .swagger-ui .microlight, .swagger-ui img { filter: invert(100%) hue-rotate(180deg); }
  </style>
</head>
<body>
  <div id="swagger-ui"></div>
  <script src="https://unpkg.com/swagger-ui-dist@5/swagger-ui-bundle.js"></script>
  <script>
    window.onload = () => {
      SwaggerUIBundle({
        spec: ${specJson},
        dom_id: "#swagger-ui",
        presets: [SwaggerUIBundle.presets.apis, SwaggerUIBundle.SwaggerUIStandalonePreset],
        plugins: [SwaggerUIBundle.plugins.DownloadUrl],
        layout: "BaseLayout",
        deepLinking: true,
        defaultModelsExpandDepth: 1,
        defaultModelExpandDepth: 1,
      });
    };
  </script>
</body>
</html>`;
  res.setHeader("Content-Type", "text/html");
  res.send(html);
});
app.get("/api-docs.json", (req, res) => res.json(swaggerSpec));

// Routes
app.use("/api/user", require("./routes/user.routes"));
app.use("/api/hospital", require("./routes/hospital.routes"));
app.use("/api/chatbot", require("./routes/chatbot.routes"));
app.use("/api/ai-chat", require("./routes/ai-chat.routes"));
app.use("/api/blockchain", require("./routes/blockchain.routes"));
app.use("/api/admin", require("./routes/admin.routes"));

// Reschedule routes
const rescheduleController = require("./controllers/reschedule.controller");
app.get("/api/reschedule/:token", rescheduleController.getRescheduleDetails);
app.post("/api/reschedule/:token", rescheduleController.rescheduleAppointment);

app.get("/", (req, res) => {
  res.json({
    message: "MedBridge API is running...",
    version: "1.0.0",
    baseUrl: process.env.API_BASE_URL,
  });
});

// Health check
app.get("/health", (req, res) => {
  res.json({
    status: "ok",
    timestamp: new Date().toISOString(),
    uptime: process.uptime(),
    environment: process.env.NODE_ENV || "development",
    config: {
      EMAIL_SERVICE: !!(process.env.EMAIL_USER && process.env.EMAIL_PASS),
      DB_CONNECTED: isConnected,
    },
  });
});

// Job monitoring
app.get("/api/admin/job-logs", async (req, res) => {
  const secret = req.headers["x-cron-secret"];
  if (secret !== process.env.CRON_SECRET) return res.status(401).json({ message: "Unauthorized" });
  try {
    const JobLog = require("./models/job-log.model");
    const logs = await JobLog.find().sort({ startTime: -1 }).limit(50).lean();
    res.json({ logs });
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
});

// Helper: verify cron auth — accepts both Vercel's Bearer token and x-cron-secret header
function verifyCronAuth(req) {
  const cronSecret = process.env.CRON_SECRET;
  if (!cronSecret) return false;
  // Vercel Cron Jobs send: Authorization: Bearer <CRON_SECRET>
  const authHeader = req.headers["authorization"];
  if (authHeader && authHeader === `Bearer ${cronSecret}`) return true;
  // Manual / external schedulers send: x-cron-secret: <CRON_SECRET>
  if (req.headers["x-cron-secret"] === cronSecret) return true;
  return false;
}

// Cron - Reset Plasma
app.post("/api/cron/reset-plasma-counter", async (req, res) => {
  if (!verifyCronAuth(req)) return res.status(401).json({ message: "Unauthorized" });
  try {
    const MedicalRecord = require("./models/medical-record.model");
    const result = await MedicalRecord.updateMany({ plasmaDonationsThisYear: { $gt: 0 } }, { $set: { plasmaDonationsThisYear: 0 } });
    res.json({ message: "Plasma donation counters reset.", updated: result.modifiedCount });
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
});

// Cron - Eligibility
app.post("/api/cron/eligibility-unlock", async (req, res) => {
  if (!verifyCronAuth(req)) return res.status(401).json({ message: "Unauthorized" });
  try {
    const EligibilityService = require("./services/eligibility.service");
    const result = await EligibilityService.processEligibilityUnlocks();
    res.json({ message: "Eligibility unlock process completed.", summary: result });
  } catch (error) {
    res.status(500).json({ message: "Eligibility unlock process failed", error: error.message });
  }
});

// Cron - Daily Appointment Reminders (Vercel Cron + external schedulers)
app.post("/api/cron/appointment-reminders", async (req, res) => {
  if (!verifyCronAuth(req)) return res.status(401).json({ message: "Unauthorized" });
  try {
    const ReminderService = require("./services/reminder.service");
    const appointments = await ReminderService.findDailyReminders();
    for (const appointment of appointments) {
      await ReminderService.sendDailyReminder(appointment);
    }
    res.json({
      message: "Daily appointment reminders sent.",
      count: appointments.length
    });
  } catch (error) {
    res.status(500).json({ message: "Daily reminder job failed", error: error.message });
  }
});

app.use((req, res, next) => {
  next(new AppError(`Can't find ${req.originalUrl} on this server!`, 404));
});

Sentry.setupExpressErrorHandler(app);
app.use(globalErrorHandler);

const PORT = process.env.PORT || 5000;

async function startServer() {
  try {
    await connectDB();
    isConnected = true;
    console.log("✔ Database connected");

    await blockchainInstance.initialize();

    if (process.env.VERCEL !== "1") {
      try {
        await rabbitMQ.connect();
        startNotificationConsumer();
        await startEmergencyConsumer();
        await startInventoryConsumer();
        await startAppointmentConsumer();
        await startEligibilityConsumer();
        console.log("✔ RabbitMQ and Consumers are ready");
      } catch (mqErr) {
        console.warn("⚠ RabbitMQ unavailable, consumers skipped:", mqErr.message);
      }
    }

    app.listen(PORT, () => {
      console.log(`🚀 Server running on port ${PORT}`);

      // Run Scheduler and Route Count after server starts
      const SchedulerService = require("./services/scheduler.service");
      SchedulerService.initializeJobs();

      const countRoutes = (stack, parentPath = "") => {
        let count = 0;
        stack.forEach((middleware) => {
          if (middleware.route) count++;
          else if (middleware.name === "router" || middleware.handle?.stack) {
            count += countRoutes(middleware.handle.stack);
          }
        });
        return count;
      };
      const routeCount = app._router && app._router.stack ? countRoutes(app._router.stack) : 0;
      console.log(`Registered Routes: ${routeCount} active endpoints`);
    });

  } catch (err) {
    console.error("❌ Setup failed during startup:", err.message);
    // Only exit if Database fails, otherwise keep trying
    if (err.message.includes("Database")) process.exit(1);
  }
}

// ─────────────────────────────────────────────────────────────────────────────
// CRITICAL: Vercel serverless functions import this file via `require` and
// handle the Express `app` directly — they never call app.listen() themselves,
// and there is no long-running process or "port" to bind to.
//
// Previously, startServer() (which calls app.listen(), connectDB(), and
// blockchainInstance.initialize() outside of any request) ran unconditionally
// on every `require()` of this file — including every time Vercel imports it
// for a cold start. If app.listen() throws in that environment, OR if
// connectDB() / blockchainInstance.initialize() fail or are slow, the entire
// serverless function invocation crashes before a single request is handled —
// which is exactly what FUNCTION_INVOCATION_FAILED looks like.
//
// Locally (npm run start / npm run start:dev) process.env.VERCEL is not set,
// so startServer() still runs normally and app.listen() still works as before.
// ─────────────────────────────────────────────────────────────────────────────
if (process.env.VERCEL !== "1") {
  startServer();
}

module.exports = app;