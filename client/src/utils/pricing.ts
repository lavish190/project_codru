// Must match server/config/pricing.js.
// The plan's baseYearlyFee is the price for BASE_FEE_HOURS_PER_DAY hours a day;
// a family's fee scales with the hours/day the counselor recommends.
export const BASE_FEE_HOURS_PER_DAY = 3;

export const parseHoursPerDay = (classDuration?: string | null): number => {
  const hours = parseFloat(String(classDuration ?? ""));
  return Number.isFinite(hours) && hours > 0 && hours <= 8 ? hours : BASE_FEE_HOURS_PER_DAY;
};

export const yearlyFeeForDuration = (baseYearlyFee: number, classDuration?: string | null): number =>
  Math.round((baseYearlyFee * parseHoursPerDay(classDuration)) / BASE_FEE_HOURS_PER_DAY);
