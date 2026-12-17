// One place for the Meta Graph API version and the WhatsApp sender number (FU8).
// Graph API v27.0 was released 4 Nov 2026. When Meta retires it, change it here only.
const GRAPH_VERSION = "v27.0";
const GRAPH_BASE = `https://graph.facebook.com/${GRAPH_VERSION}`;

// The company's WhatsApp Business number id. Set PHONE_NUMBER_ID in the server env;
// the old built-in id is kept only so sends don't stop if the env is missing.
const LEGACY_PHONE_NUMBER_ID = "1049944734868137";
let warned = false;
const getPhoneNumberId = () => {
  if (process.env.PHONE_NUMBER_ID) return process.env.PHONE_NUMBER_ID;
  if (!warned) {
    console.warn("[WhatsApp] PHONE_NUMBER_ID is not set; using the built-in number id.");
    warned = true;
  }
  return LEGACY_PHONE_NUMBER_ID;
};

module.exports = { GRAPH_VERSION, GRAPH_BASE, getPhoneNumberId };
