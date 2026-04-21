const mongoose = require("mongoose");
const getNextSequence = require("../utils/autoIncrement");

const bloodInventorySchema = new mongoose.Schema(
  {
    inventoryId: { type: Number, unique: true },
    hospitalId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Hospital",
      required: true,
    },
    bloodType: { type: String, required: true },
    availableBags: { type: Number, default: 0 },
    requiredBags: { type: Number, default: 0 },
    lastUpdate: { type: Date, default: Date.now },
    
    // NEW FIELDS for low inventory alerts
    lowStockThreshold: { type: Number, default: 5 },
    lastLowStockAlert: { type: Date }, // For deduplication
  },
  { timestamps: true }
);

// Auto-increment inventoryId before saving
bloodInventorySchema.pre("save", async function () {
  if (this.isNew) {
    this.inventoryId = await getNextSequence("inventoryId");
  }
});

// Virtual field for low stock status
bloodInventorySchema.virtual('isLowStock').get(function() {
  return this.availableBags < this.lowStockThreshold;
});

// Compound index for query optimization
bloodInventorySchema.index({ hospitalId: 1, isLowStock: 1 });

bloodInventorySchema.methods.updateAvail = function (available, required) {
  this.availableBags = available;
  this.requiredBags = required;
  this.lastUpdate = Date.now();
  return this.save();
};

bloodInventorySchema.methods.checkLevels = function () {
  // Logic to check if levels are low
};

const BloodInventory = mongoose.model("BloodInventory", bloodInventorySchema);
module.exports = BloodInventory;
