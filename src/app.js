require("./instrument.js");
require("dotenv").config();
const express = require("express");
const rabbitMQ = require('./utils/rabbitMQ');
const startEmailConsumer = require('./consumers/email.consumer');
const startNotificationConsumer = require('./consumers/notifications.consumer');
const startEmergencyConsumer = require('./consumers/emergency.consumer');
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

// API Base URL: https://medbackk.vercel.app
// Local: http://localhost:5000

const globalLimiter = rateLimit({
  max: 100,
  windowMs: 60 * 60 * 1000,
  message: "Too many requests from this IP, please try again in an hour!",
});
const authLimiter = rateLimit({
  max: 5,
  windowMs: 15 * 60 * 1000,
  message:
    "Too many password reset attempts, please try again after 15 minutes",
});

const app = express();

app.use(morgan('combined', { 
  stream: { write: (message) => logger.info(message.trim()) } 
}));



//Sanitization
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

// Middleware to ensure DB connection before handling requests
app.use(async (req, res, next) => {
  if (!isConnected) {
    try {
      await connectDB();
      isConnected = true;
      console.log("Database connected successfully");
    } catch (error) {
      console.error("Database connection failed:", error.message);
      // Continue anyway - some endpoints might not need DB
    }
  }
  next();
});

// CORS Configuration
// Production URL: https://medbackk.vercel.app
// Allowed origins include local development and production URLs
const corsOptions = {
  origin: function (origin, callback) {
    // Allow requests with no origin (mobile apps, Postman, etc.)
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

    if (
      allowedOrigins.indexOf(origin) !== -1 ||
      process.env.NODE_ENV === "development"
    ) {
      callback(null, true);
    } else {
      console.warn(`Blocked by CORS: ${origin}`);
      callback(null, false); // Return false instead of Error for stability
    }
  },
  credentials: true, // Allow cookies and authorization headers
  optionsSuccessStatus: 200,
  methods: ["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
  allowedHeaders: ["Content-Type", "Authorization", "X-Requested-With"],
  exposedHeaders: ["Content-Range", "X-Content-Range"],
  maxAge: 86400, // 24 hours
};

app.use(cors(corsOptions));

//limits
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
        imgSrc: [
          "'self'",
          "data:",
          "https://unpkg.com",
          "https://validator.swagger.io",
        ],
        connectSrc: [
          "'self'",
          "https://unpkg.com",
          "https://validator.swagger.io",
        ],
      },
    },
  }),
);

// Swagger docs — serve via CDN to avoid Vercel static asset routing issues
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
app.use("/api/blockchain", require("./routes/blockchain.routes"));
app.use("/api/admin", require("./routes/admin.routes"));

// Reschedule routes (public, token-based)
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

// Health check endpoint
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

// Job monitoring endpoint — last 10 executions per job
app.get("/api/admin/job-logs", async (req, res) => {
  const secret = req.headers["x-cron-secret"];
  if (secret !== process.env.CRON_SECRET) {
    return res.status(401).json({ message: "Unauthorized" });
  }
  try {
    const JobLog = require("./models/job-log.model");
    const logs = await JobLog.find()
      .sort({ startTime: -1 })
      .limit(50)
      .lean();
    res.json({ logs });
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
});

// Cron endpoint — reset plasmaDonationsThisYear every Jan 1
// Called by Vercel Cron (configure in vercel.json) or any external scheduler
app.post("/api/cron/reset-plasma-counter", async (req, res) => {
  // Simple secret check to prevent unauthorized calls
  const secret = req.headers["x-cron-secret"];
  if (secret !== process.env.CRON_SECRET) {
    return res.status(401).json({ message: "Unauthorized" });
  }
  try {
    const MedicalRecord = require("./models/medical-record.model");
    const result = await MedicalRecord.updateMany(
      { plasmaDonationsThisYear: { $gt: 0 } },
      { $set: { plasmaDonationsThisYear: 0 } },
    );
    console.log(
      `[CRON] Plasma counter reset for ${result.modifiedCount} records.`,
    );
    res.json({
      message: "Plasma donation counters reset.",
      updated: result.modifiedCount,
    });
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
});

// Cron endpoint — daily eligibility unlock process
// Called by Vercel Cron daily at 00:00 UTC
app.post("/api/cron/eligibility-unlock", async (req, res) => {
  // Simple secret check to prevent unauthorized calls
  const secret = req.headers["x-cron-secret"];
  if (secret !== process.env.CRON_SECRET) {
    return res.status(401).json({ message: "Unauthorized" });
  }
  try {
    const EligibilityService = require("./services/eligibility.service");
    const result = await EligibilityService.processEligibilityUnlocks();
    
    console.log(`[CRON] Eligibility unlock completed:`, result);
    
    res.json({
      message: "Eligibility unlock process completed.",
      summary: result
    });
  } catch (error) {
    console.error("[CRON] Eligibility unlock failed:", error);
    res.status(500).json({ 
      message: "Eligibility unlock process failed",
      error: error.message 
    });
  }
});

//alert
// (emergency alerts are handled under /api/hospital/send-alert)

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

  
    if (process.env.VERCEL !== "1") {
      await rabbitMQ.connect(); 
      await startEmailConsumer(); 
      startNotificationConsumer();
      await startEmergencyConsumer();
      console.log("✔ RabbitMQ and Consumers are ready");
    }

    
    app.listen(PORT, () => {
      console.log(`🚀 Server running on port ${PORT}`);
    });

  } catch (err) {
    console.error("❌ Setup failed during startup:", err.message);
    process.exit(1); 
  }
}
startServer();

    // Initialize cron jobs (non-Vercel environments only)
    const SchedulerService = require("./services/scheduler.service");
    SchedulerService.initializeJobs();

    // Improved Debug: Count all routes recursively
    const countRoutes = (stack, parentPath = "") => {
      let count = 0;
      stack.forEach((middleware) => {
        if (middleware.route) {
          count++; // Direct route
        } else if (middleware.name === "router" || middleware.handle?.stack) {
          // Nested router
          const newPath = middleware.regexp ? " (nested)" : "";
          count += countRoutes(middleware.handle.stack, parentPath + newPath);
        }
      });
<<<<<<< HEAD
    }
    console.log("Registered Routes:", routes.length);
  

=======
      return count;
    };

    const routeCount = app._router && app._router.stack ? countRoutes(app._router.stack) : 0;
    console.log(`Registered Routes: ${routeCount} active endpoints`);
  });
}
>>>>>>> a73932e1bf025ced656fd0ab426bf2d6f7db196c

// Export for Vercel
module.exports = app;
