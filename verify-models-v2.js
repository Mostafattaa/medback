const fs = require("fs");
const path = require("path");
const mongoose = require("mongoose");

const modelsPath = path.join(__dirname, "src", "models");
const files = fs.readdirSync(modelsPath);

console.log("--- Model Verification Report ---");

files.forEach((file) => {
  if (file.endsWith(".js")) {
    const modelName = file.split(".")[0];
    try {
      const model = require(`./src/models/${file}`);
      const schema = model.schema;
      const fields = Object.keys(schema.paths);
      const methods = Object.keys(schema.methods);

      console.log(`Model: ${modelName}`);
      console.log(`  Fields: ${fields.join(", ")}`);
      console.log(`  Methods: ${methods.join(", ")}`);
      console.log("--------------------------------");
    } catch (err) {
      console.log(`Error loading ${file}: ${err.message}`);
    }
  }
});

console.log("Verification Complete.");
process.exit(0);
