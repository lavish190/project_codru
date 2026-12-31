/**
 * A phone number the way people write and dial it: "+919876543210". Leads are saved as digits
 * only, because WhatsApp uses them that way. A bare 10-digit number is taken as Indian, like on
 * the server (utils/phone.js), unless `india` says otherwise.
 */
export const showPhone = (raw?: string, india = true) => {
  const text = (raw || "").trim();
  let digits = text.replace(/\D/g, "").replace(/^00/, "");
  if (!digits || text.startsWith("+")) return text;
  if (digits.length === 11 && digits.startsWith("0")) digits = digits.slice(1);
  if (digits.length === 10) return india ? `+91${digits}` : text;
  return digits.length > 10 ? `+${digits}` : text;
};
