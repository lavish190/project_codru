// ==========================================
// PHONE HELPERS
// One canonical format for every lead source: digits only, with country code
// (e.g. "919876543210"), which is also what the WhatsApp webhook sends us.
// ==========================================

const DEFAULT_COUNTRY_CODE = "91";

const normalizePhone = (raw) => {
  if (!raw) return "";
  let digits = String(raw).replace(/\D/g, "");
  if (digits.startsWith("00")) digits = digits.slice(2);
  if (digits.length === 11 && digits.startsWith("0")) digits = digits.slice(1);
  if (digits.length === 10) digits = DEFAULT_COUNTRY_CODE + digits;
  return digits;
};

// All the spellings an existing record might have been saved with
// (older manual CRM leads were stored without the country code).
const phoneVariants = (raw) => {
  const normalized = normalizePhone(raw);
  if (!normalized) return [];
  const variants = new Set([normalized]);
  // Only Indian numbers were ever saved without their country code, so the bare
  // 10-digit form is matched only for +91. A UK or US number never matches an
  // Indian one that happens to end in the same 10 digits (FU5).
  if (normalized.length === 12 && normalized.startsWith(DEFAULT_COUNTRY_CODE)) variants.add(normalized.slice(-10));
  return [...variants];
};

module.exports = { normalizePhone, phoneVariants };
