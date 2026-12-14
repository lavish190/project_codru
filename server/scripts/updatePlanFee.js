// One-off: move the active plan to the PDF price (₹7,04,411/yr) without
// changing what families already in Stage 3 were quoted.
//
// Usage (from server/):
//   node scripts/updatePlanFee.js            -> dry run, prints what would change
//   node scripts/updatePlanFee.js --apply    -> makes the changes
require("dotenv").config();
const mongoose = require("mongoose");
require("../db/conn");

const HomeschoolPlan = require("../models/HomeschoolPlan");
const Admission = require("../models/Admission");
const { DEFAULT_BASE_YEARLY_FEE } = require("../config/pricing");

const APPLY = process.argv.includes("--apply");

const run = async () => {
  if (mongoose.connection.readyState !== 1) {
    await new Promise((resolve) => mongoose.connection.once("open", resolve));
  }

  const plan = await HomeschoolPlan.findOne({ isActive: true });
  if (!plan) {
    console.log("No active plan found. The app will create one at the new price on first use.");
    return;
  }
  const oldFee = plan.baseYearlyFee;
  console.log(`Active plan "${plan.planName}": ₹${oldFee} -> ₹${DEFAULT_BASE_YEARLY_FEE}`);

  // Families who already saw a quote but haven't paid keep their old price.
  const quotedFilter = {
    admissionStage: 3,
    "stage3_Recommendation.feePaid": { $ne: true },
    "stage3_Recommendation.quotedYearlyFee": { $exists: false },
  };
  const toLock = await Admission.countDocuments(quotedFilter);
  console.log(`Unpaid Stage 3 admissions to lock at ₹${oldFee}: ${toLock}`);

  if (!APPLY) {
    console.log("Dry run only. Re-run with --apply to make these changes.");
    return;
  }

  const locked = await Admission.updateMany(quotedFilter, {
    $set: { "stage3_Recommendation.quotedYearlyFee": oldFee },
  });
  plan.baseYearlyFee = DEFAULT_BASE_YEARLY_FEE;
  await plan.save();
  console.log(`Done. Locked ${locked.modifiedCount} admissions; plan is now ₹${plan.baseYearlyFee}.`);
};

run()
  .catch((err) => {
    console.error("Update failed:", err);
    process.exitCode = 1;
  })
  .finally(() => mongoose.connection.close());
