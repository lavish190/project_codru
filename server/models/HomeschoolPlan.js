const mongoose = require("mongoose");
const { DEFAULT_BASE_YEARLY_FEE, DEFAULT_MAX_SCHOLARSHIP } = require("../config/pricing");

const homeschoolPlanSchema = new mongoose.Schema({
  planName: { type: String, default: "Complete Homeschooling Program" },
  baseYearlyFee: { type: Number, required: true, default: DEFAULT_BASE_YEARLY_FEE },
  maxScholarshipAllowed: { type: Number, default: DEFAULT_MAX_SCHOLARSHIP },
  isActive: { type: Boolean, default: true }
}, { timestamps: true });

module.exports = mongoose.model("HomeschoolPlan", homeschoolPlanSchema);