// The call booking form while the parent is away from the page: reading the code in their mail
// app (phones often reload the page after that) or signing in with Google.
const KEY = "pendingCallBooking";
const KEEP_MS = 30 * 60 * 1000;

export interface PendingBooking {
  form: { parentName: string; email: string; phone: string; childAge: string | number; currentSchooling: string; selectedDate: string };
  slot: string; // ISO time
  step: "code" | "password" | "google";
  whatsappOk: boolean;
}

export const keepBooking = (booking: PendingBooking) => {
  try { sessionStorage.setItem(KEY, JSON.stringify({ ...booking, at: Date.now() })); } catch { /* only lost on a reload */ }
};

export const forgetBooking = () => {
  try { sessionStorage.removeItem(KEY); } catch { /* nothing was kept */ }
};

export const keptBooking = (): PendingBooking | null => {
  try {
    const kept = JSON.parse(sessionStorage.getItem(KEY) || "null");
    return kept?.form && Date.now() - kept.at < KEEP_MS && new Date(kept.slot).getTime() > Date.now() ? kept : null;
  } catch {
    return null;
  }
};
