const Counter = require("../models/counter.model");

const getNextSequence = async (id) => {
  const counter = await Counter.findOneAndUpdate(
    { id },
    { $inc: { seq: 1 } },
    { new: true, upsert: true }
  );
  return counter.seq;
};

module.exports = getNextSequence;
