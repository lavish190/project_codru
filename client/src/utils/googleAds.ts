// Google Ads conversions. The tag itself loads in index.html.
// Labels come from Google Ads > Goals > Conversions; an empty label sends nothing.
const ADS_ID = "AW-18518349665";

const ADS_LABELS = {
  discoveryCall: "ZLJrCJaVs9EdEOGunv5E",
} as const;

type ConversionKind = keyof typeof ADS_LABELS;

declare global {
  interface Window {
    gtag?: (...args: unknown[]) => void;
  }
}

// Sends the parent's email (and phone when it has a country code) for
// enhanced conversions; Google hashes them before they leave the browser.
export function trackAdsConversion(kind: ConversionKind, contact: { email?: string; phone?: string } = {}) {
  const label = ADS_LABELS[kind];
  if (!label || typeof window.gtag !== "function") return;

  const userData: Record<string, string> = {};
  if (contact.email) userData.email = contact.email.trim().toLowerCase();
  const phone = (contact.phone || "").replace(/[^\d+]/g, "");
  if (phone.startsWith("+")) userData.phone_number = phone;
  if (Object.keys(userData).length) window.gtag("set", "user_data", userData);

  window.gtag("event", "conversion", { send_to: `${ADS_ID}/${label}` });
}
