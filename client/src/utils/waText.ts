// Old WhatsApp messages and alerts were saved with technical wording such as
// "[Unsupported message type: unsupported]" or "sent an unsupported". These show them in plain words.
const TYPE_WORDS: Record<string, string> = {
  image: "a photo", document: "a document", audio: "a voice message", voice: "a voice message",
  video: "a video", sticker: "a sticker", location: "a location", contacts: "a contact card",
  reaction: "a reaction", button: "a button reply", interactive: "a reply",
};
const CANT_SHOW = "a message WhatsApp can't show here";
const BUBBLE: Record<string, string> = {
  audio: "🎤 Voice message", voice: "🎤 Voice message", video: "🎥 Video", sticker: "Sticker",
  location: "📍 Location", contacts: "👤 Contact card", reaction: "Reaction",
};

// Text of a chat message or the chat list preview
export const friendlyWaMessage = (text?: string | null) => {
  if (!text) return text || "";
  const old = text.match(/^\[Unsupported message type: (\w+)\]$/);
  if (old) return BUBBLE[old[1]] || "Message WhatsApp can't show here";
  if (text === "[Message WhatsApp can't show here]") return "Message WhatsApp can't show here";
  return text;
};

// "💬 WhatsApp: Asha sent an unsupported" -> "... sent a message WhatsApp can't show here"
export const friendlyAlertText = (text?: string | null) =>
  (text || "").replace(/(WhatsApp: .* sent) an? (\w+)$/, (_m, start: string, type: string) => `${start} ${TYPE_WORDS[type] || CANT_SHOW}`);

// WhatsApp's own wording for its limit on marketing messages (error 131049) explains nothing
export const whyNotDelivered = (error: string) =>
  /healthy ecosystem/i.test(error)
    ? "WhatsApp limits how many marketing messages one person gets, and held this one back. Trying again today won't help."
    : error;

// Opens the message in the WhatsApp of the person who clicks, ready to send. Files can't be
// part of such a link, so the line with the PDF's name is left out.
export const ownWhatsAppLink = (phone: string, text: string) =>
  `https://wa.me/${phone.replace(/\D/g, "")}?text=${encodeURIComponent(text.replace(/^📄 .*\n+/u, ""))}`;
