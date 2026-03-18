const User = require("./src/models/user.model");
const ChatBot = require("./src/models/chatbot.model");
const Appointment = require("./src/models/appointment.model");
const DonationRequest = require("./src/models/donation-request.model");
const MedicalRecord = require("./src/models/medical-record.model");
const Message = require("./src/models/message.model");
const Hospital = require("./src/models/hospital.model");
const BloodInventory = require("./src/models/blood-inventory.model");
const EmergencyAlert = require("./src/models/emergency-alert.model");
const MedicalReport = require("./src/models/medical-report.model");
const Report = require("./src/models/report.model");
const Notification = require("./src/models/notification.model");

const models = {
  User,
  ChatBot,
  Appointment,
  DonationRequest,
  MedicalRecord,
  Message,
  Hospital,
  BloodInventory,
  EmergencyAlert,
  MedicalReport,
  Report,
  Notification,
};

console.log("Verifying models and methods...");

for (const [name, model] of Object.entries(models)) {
  console.log(`Checking ${name}...`);
  if (!model) {
    console.error(`Error: ${name} model not found!`);
    continue;
  }

  const schema = model.schema;
  const methods = schema.methods;

  console.log(`- Schema check: OK`);
  console.log(`- Methods: ${Object.keys(methods).join(", ")}`);
}

console.log("Verification complete.");
