// Single source of truth for program pricing defaults.
// The live price comes from the active HomeschoolPlan document; these are only
// used when no plan exists yet (first run) or a field is missing.
// Must match the Complete Homeschooling Plan PDF and the website.
const DEFAULT_BASE_YEARLY_FEE = 704411;
const DEFAULT_MAX_SCHOLARSHIP = 48;

// Clamp a scholarship % to [0, max]. Non-numbers become 0.
const clampScholarship = (value, max = DEFAULT_MAX_SCHOLARSHIP) => {
  const num = Number(value);
  if (!Number.isFinite(num) || num < 0) return 0;
  return Math.min(num, max);
};

// baseYearlyFee is the price for BASE_FEE_HOURS_PER_DAY hours a day (₹900/hr 1:1).
// A family's fee scales with the hours/day the counselor recommends ("2 Hours/Day" etc.).
// Must match client/src/utils/pricing.ts.
const BASE_FEE_HOURS_PER_DAY = 3;

const parseHoursPerDay = (classDuration) => {
  const hours = parseFloat(String(classDuration ?? ""));
  return Number.isFinite(hours) && hours > 0 && hours <= 8 ? hours : BASE_FEE_HOURS_PER_DAY;
};

const yearlyFeeForDuration = (baseYearlyFee, classDuration) =>
  Math.round((baseYearlyFee * parseHoursPerDay(classDuration)) / BASE_FEE_HOURS_PER_DAY);

module.exports = {
  DEFAULT_BASE_YEARLY_FEE,
  DEFAULT_MAX_SCHOLARSHIP,
  BASE_FEE_HOURS_PER_DAY,
  clampScholarship,
  parseHoursPerDay,
  yearlyFeeForDuration,
};
