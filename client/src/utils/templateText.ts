// The {{1}}, {{2}}... blanks in a WhatsApp template's text

/** The company account is shared, so the sender's name is asked once and kept in this browser */
export const SENDER_KEY = "sendDetailsFrom";

// Same rule as the server (utils/leadDetails.js)
export const firstNameOf = (name?: string) => (name || "").trim().split(/\s+/)[0].replace(/[^\p{L}\p{M}'’.-]/gu, "").slice(0, 30);

/** What a blank is for, from the words before it: "Hi {{1}}", "this is {{2}}", "main {{2}}" */
export const blankKind = (body: string, n: number): "parent" | "sender" | null => {
  const before = body.split(`{{${n}}}`)[0];
  if (before === body) return null;
  if (/\b(hi|hello|hey|dear|namaste)[\s,]*$/i.test(before)) return "parent";
  return /\b(this is|i am|i'm|main)\s*$/i.test(before) ? "sender" : null;
};

export const fillBlanks = (body: string, values: string[]) =>
  body.replace(/\{\{(\d+)\}\}/g, (all, n) => values[n - 1]?.trim() || all);
