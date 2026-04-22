const swaggerJsdoc = require("swagger-jsdoc");
const path = require("path");
const fs = require("fs");
const YAML = require("js-yaml");

// Read all YAML docs explicitly (glob doesn't work reliably on Vercel)
const docsDir = path.resolve(__dirname, "../docs");
const allPaths = {};
const allComponents = { schemas: {} };

let yamlFiles = [];
try {
  if (fs.existsSync(docsDir)) {
    yamlFiles = fs.readdirSync(docsDir).filter((f) => f.endsWith(".yaml"));
  }
} catch (err) {
  console.warn("Swagger docs directory not found or inaccessible:", docsDir);
}

yamlFiles.forEach((file) => {
  try {
    const content = YAML.load(
      fs.readFileSync(path.join(docsDir, file), "utf8"),
    );
    if (content.paths) Object.assign(allPaths, content.paths);
    if (content.components?.schemas)
      Object.assign(allComponents.schemas, content.components.schemas);
  } catch (err) {
    console.warn(`Failed to load swagger file: ${file}`, err.message);
  }
});

const options = {
  definition: {
    openapi: "3.0.0",
    info: {
      title: "MedBridge API",
      version: "1.0.0",
      description:
        "Blood Donation Management System — REST API documentation for Users, Hospitals, Admin, Blockchain, and Chatbot.",
    },
    servers: [
      {
        url: "https://medbackk.vercel.app",
        description: "Production",
      },
      {
        url: "http://localhost:5000",
        description: "Local development",
      },
    ],
    paths: allPaths,
    components: {
      securitySchemes: {
        bearerAuth: {
          type: "http",
          scheme: "bearer",
          bearerFormat: "JWT",
        },
      },
      schemas: {
        // ── Auth ──────────────────────────────────────────────────────────
        RegisterUserRequest: {
          type: "object",
          required: ["firstName", "lastName", "email", "password", "phone"],
          properties: {
            firstName: { type: "string", example: "John" },
            lastName: { type: "string", example: "Doe" },
            email: {
              type: "string",
              format: "email",
              example: "john@example.com",
            },
            password: {
              type: "string",
              format: "password",
              example: "Secret123!",
            },
            phone: { type: "string", example: "01012345678" },
            role: { type: "string", enum: ["User", "Admin"], default: "User" },
            location: {
              type: "object",
              required: ["type", "coordinates"],
              properties: {
                type: { type: "string", enum: ["Point"] },
                coordinates: {
                  type: "array",
                  items: { type: "number" },
                  example: [31.24, 30.06],
                },
                address: { type: "string" },
              },
            },
          },
        },
        LoginRequest: {
          type: "object",
          required: ["email", "password"],
          properties: {
            email: {
              type: "string",
              format: "email",
              example: "john@example.com",
            },
            password: {
              type: "string",
              format: "password",
              example: "Secret123!",
            },
          },
        },
        AuthResponse: {
          type: "object",
          properties: {
            _id: { type: "string" },
            firstName: { type: "string" },
            lastName: { type: "string" },
            email: { type: "string" },
            role: { type: "string" },
            accessToken: {
              type: "string",
              description: "Short-lived access token (15 minutes)",
            },
            refreshToken: {
              type: "string",
              description: "Long-lived refresh token (30 days)",
            },
          },
        },
        RefreshTokenRequest: {
          type: "object",
          required: ["refreshToken"],
          properties: {
            refreshToken: {
              type: "string",
              description: "Valid refresh token obtained from login",
            },
          },
        },
        RefreshTokenResponse: {
          type: "object",
          properties: {
            accessToken: {
              type: "string",
              description: "New short-lived access token (15 minutes)",
            },
          },
        },
        // ── Hospital ──────────────────────────────────────────────────────
        RegisterHospitalRequest: {
          type: "object",
          required: [
            "name",
            "email",
            "password",
            "address",
            "phone",
            "location",
          ],
          properties: {
            name: { type: "string", example: "City General Hospital" },
            email: {
              type: "string",
              format: "email",
              example: "hospital@example.com",
            },
            password: { type: "string", format: "password" },
            address: { type: "string", example: "123 Main St" },
            phone: { type: "string", example: "01012345678" },
            hasBloodBank: {
              type: "string",
              enum: ["Yes", "No"],
              default: "No",
            },
            staffRole: { type: "string", example: "Blood Bank Manager" },
            location: {
              type: "object",
              required: ["type", "coordinates"],
              properties: {
                type: { type: "string", enum: ["Point"] },
                coordinates: {
                  type: "array",
                  items: { type: "number" },
                  example: [31.24, 30.06],
                },
              },
            },
            fcmToken: { type: "string" },
          },
        },
        // ── Donation Request ──────────────────────────────────────────────
        DonationRequestBody: {
          type: "object",
          required: ["bloodType", "date"],
          properties: {
            bloodType: {
              type: "string",
              enum: ["A+", "A-", "B+", "B-", "AB+", "AB-", "O+", "O-"],
              example: "O+",
            },
            date: {
              type: "string",
              format: "date-time",
              example: "2026-04-15T10:00:00Z",
            },
            isUrgent: { type: "boolean", default: false },
            location: {
              type: "object",
              properties: {
                type: { type: "string", default: "Point" },
                coordinates: {
                  type: "array",
                  items: { type: "number" },
                  example: [31.24, 30.06],
                },
                address: { type: "string", example: "Cairo, Egypt" },
              },
            },
          },
        },
        // ── Receive Request ───────────────────────────────────────────────
        ReceiveRequestBody: {
          type: "object",
          required: ["bloodType", "receivedDate", "location"],
          properties: {
            bloodType: {
              type: "string",
              enum: ["A+", "A-", "B+", "B-", "AB+", "AB-", "O+", "O-"],
              example: "A+",
            },
            receivedDate: {
              type: "string",
              format: "date-time",
              example: "2026-04-15T10:00:00Z",
            },
            isUrgent: { type: "boolean", default: false },
            location: {
              type: "object",
              required: ["type", "coordinates"],
              properties: {
                type: { type: "string", default: "Point" },
                coordinates: {
                  type: "array",
                  items: { type: "number" },
                  example: [31.24, 30.06],
                },
                address: { type: "string" },
              },
            },
          },
        },
        // ── Medical Record ────────────────────────────────────────────────
        MedicalRecordBody: {
          type: "object",
          required: ["dateOfBirth", "gender", "weight", "bloodType"],
          properties: {
            dateOfBirth: {
              type: "string",
              format: "date",
              example: "1995-06-15",
            },
            gender: { type: "string", enum: ["Male", "Female"] },
            weight: { type: "number", example: 70, description: "kg" },
            height: { type: "number", example: 175, description: "cm" },
            bloodType: {
              type: "string",
              enum: ["O-", "O+", "A-", "A+", "B-", "B+", "AB-", "AB+"],
            },
            hemoglobin: { type: "number", example: 14.5, description: "g/dL" },
            proteinLevel: {
              type: "number",
              example: 7.2,
              description: "g/dL — required for plasma eligibility",
            },
            bloodPressureSystolic: {
              type: "number",
              example: 120,
              description: "mmHg",
            },
            bloodPressureDiastolic: {
              type: "number",
              example: 80,
              description: "mmHg",
            },
            pulse: { type: "number", example: 72, description: "bpm" },
            temperature: { type: "number", example: 36.8, description: "°C" },
            chronicDiseases: {
              type: "string",
              example: "None",
              description: "Free text",
            },
            lastBloodDonationDate: {
              type: "string",
              format: "date",
              nullable: true,
            },
            lastPlasmaDonationDate: {
              type: "string",
              format: "date",
              nullable: true,
            },
          },
        },
        // ── Appointment ───────────────────────────────────────────────────
        BookAppointmentBody: {
          type: "object",
          required: ["date", "donationType"],
          properties: {
            date: {
              type: "string",
              format: "date-time",
              example: "2026-04-20T09:00:00Z",
            },
            donationType: {
              type: "string",
              enum: ["blood", "plasma"],
              example: "blood",
              description: "Type of donation for this appointment"
            },
            volume: {
              type: "number",
              example: 450,
              description: "Volume in ml (defaults: 450 for blood, 600 for plasma)"
            },
            notes: { type: "string", example: "Morning slot preferred" },
            hospitalId: {
              type: "string",
              description:
                "Optional — links appointment to a specific hospital",
            },
            blockchainTxHash: {
              type: "string",
              description: "Blockchain transaction hash (set after completion)"
            },
            blockIndex: {
              type: "number",
              description: "Blockchain block index (set after completion)"
            }
          },
        },
        // ── Inventory ─────────────────────────────────────────────────────
        InventoryBody: {
          type: "object",
          required: ["bloodType", "availableBags", "requiredBags"],
          properties: {
            bloodType: {
              type: "string",
              enum: ["A+", "A-", "B+", "B-", "AB+", "AB-", "O+", "O-"],
            },
            availableBags: { type: "number", example: 10 },
            requiredBags: { type: "number", example: 20 },
          },
        },
        // ── Emergency Alert ───────────────────────────────────────────────
        EmergencyAlertBody: {
          type: "object",
          required: ["bloodType", "requiredBags"],
          properties: {
            bloodType: {
              type: "string",
              enum: ["A+", "A-", "B+", "B-", "AB+", "AB-", "O+", "O-"],
            },
            requiredBags: { type: "number", example: 5 },
            radiusKm: { type: "number", default: 20 },
            location: {
              type: "object",
              properties: {
                type: { type: "string", default: "Point" },
                coordinates: {
                  type: "array",
                  items: { type: "number" },
                  example: [31.24, 30.06],
                },
                address: { type: "string" },
              },
            },
          },
        },
        // ── Chatbot ───────────────────────────────────────────────────────
        ChatbotRequest: {
          type: "object",
          properties: {
            questions: {
              type: "string",
              example: "Am I eligible to donate blood?",
            },
            symptoms: {
              type: "string",
              example: "Feeling dizzy after donation",
            },
          },
        },
        // ── Generic ───────────────────────────────────────────────────────
        MessageResponse: {
          type: "object",
          properties: {
            message: { type: "string" },
          },
        },
        ErrorResponse: {
          type: "object",
          properties: {
            message: { type: "string" },
          },
        },
      },
    },
    tags: [
      {
        name: "Auth (User)",
        description: "User registration, login, logout, password reset",
      },
      { name: "User Profile", description: "Profile management and FCM token" },
      { name: "User Dashboard", description: "Dashboard statistics" },
      {
        name: "Donation Requests",
        description: "Create and manage donation requests",
      },
      {
        name: "Receive Requests",
        description: "Create and manage receive requests",
      },
      { name: "Appointments (User)", description: "User appointment booking" },
      {
        name: "Medical Record",
        description: "Medical record CRUD and eligibility",
      },
      { name: "Notifications (User)", description: "User notifications" },
      {
        name: "File Uploads",
        description: "Medical reports and avatar uploads",
      },
      {
        name: "Auth (Hospital)",
        description: "Hospital registration and login",
      },
      { name: "Hospital Profile", description: "Hospital profile management" },
      { name: "Hospital Dashboard", description: "Hospital statistics" },
      {
        name: "Hospital Requests",
        description: "View and review donation/receive requests",
      },
      { name: "Donor Matching", description: "Find and assign matched donors" },
      {
        name: "Appointments (Hospital)",
        description: "Hospital appointment management",
      },
      { name: "Blood Inventory", description: "Blood inventory management" },
      { name: "Emergency Alerts", description: "Send emergency blood alerts" },
      {
        name: "Notifications (Hospital)",
        description: "Hospital notifications",
      },
      { name: "Donation History", description: "Completed donation history" },
      { name: "Admin", description: "Admin-only management endpoints" },
      { name: "Blockchain", description: "Blockchain chain inspection" },
      { name: "Chatbot", description: "AI clinical assistant" },
    ],
  },
};

module.exports = options.definition;
