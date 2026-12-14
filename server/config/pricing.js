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

module.exports = { DEFAULT_BASE_YEARLY_FEE, DEFAULT_MAX_SCHOLARSHIP, clampScholarship };
