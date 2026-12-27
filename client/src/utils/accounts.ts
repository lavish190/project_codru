// Several people on one device (a family laptop, or our demo accounts).
// The person using the app now is kept where the whole app already reads it ("jwtoken",
// "Username"...). Everyone signed in on this device is also in the "accounts" list. Switching
// puts another account into those places and opens the app again, so nothing of the last
// person stays on the screen or in memory.
const API = import.meta.env.VITE_API;

export interface SavedAccount {
  id: string;
  username: string;
  name: string;
  photo: string;
  role: string;
  token: string; // "" = signed out from somewhere else, so it needs a new sign-in
  hasPin: boolean;
  checkedAt: number; // last time the server confirmed it
}

const LIST = "accounts";
const ACTIVE = ["jwtoken", "Username", "userId", "Photo", "Name"];
// Where someone was in the app and what they were writing: kept for each person.
// (Post drafts already have the person's id in their name.)
const PAGES = ["currentView", "activeTab", "settingsActiveTab", "marketing_blog_draft"];
const DAY = 24 * 60 * 60 * 1000;

const readToken = (token?: string | null): { _id?: string; username?: string; exp?: number } => {
  try {
    const part = String(token).split(".")[1].replace(/-/g, "+").replace(/_/g, "/");
    return JSON.parse(decodeURIComponent(escape(atob(part)))) || {};
  } catch {
    return {};
  }
};

export const tokenOwner = (token?: string | null) => readToken(token)._id || "";
export const activeId = () => tokenOwner(localStorage.getItem("jwtoken"));

export const savedAccounts = (): SavedAccount[] => {
  try {
    const list = JSON.parse(localStorage.getItem(LIST) || "[]");
    return Array.isArray(list) ? list.filter((a) => a?.id) : [];
  } catch {
    return [];
  }
};

export const ACCOUNTS_CHANGED = "cute:accounts-changed";
const save = (list: SavedAccount[]) => {
  localStorage.setItem(LIST, JSON.stringify(list));
  window.dispatchEvent(new Event(ACCOUNTS_CHANGED));
};
const change = (id: string, details: Partial<SavedAccount>) =>
  save(savedAccounts().map((a) => (a.id === id ? { ...a, ...details } : a)));
const forget = (id: string) => save(savedAccounts().filter((a) => a.id !== id));

/** The profile of the person using the app has loaded: keep them in the list */
export const rememberAccount = (user: any, token: string) => {
  const account: SavedAccount = {
    id: user._id, username: user.username, name: user.name || user.username, photo: user.photo || "",
    role: user.role || "", token, hasPin: !!user.hasPin, checkedAt: Date.now(),
  };
  const list = savedAccounts();
  save(list.some((a) => a.id === account.id) ? list.map((a) => (a.id === account.id ? account : a)) : [...list, account]);
};

export const setAccountPin = (hasPin: boolean) => change(activeId(), { hasPin });

const putPagesAway = (id: string) => {
  const pages: Record<string, string> = {};
  PAGES.forEach((key) => {
    const value = localStorage.getItem(key);
    if (value !== null) pages[key] = value;
    localStorage.removeItem(key);
  });
  localStorage.removeItem("pendingChatId");
  if (id) localStorage.setItem(`pages:${id}`, JSON.stringify(pages));
};

const bringPagesBack = (id: string) => {
  try {
    const pages = JSON.parse(localStorage.getItem(`pages:${id}`) || "{}");
    PAGES.forEach((key) => { if (typeof pages[key] === "string") localStorage.setItem(key, pages[key]); });
  } catch { /* they start on the first page */ }
  localStorage.removeItem(`pages:${id}`);
};

/**
 * Someone signed in here. Returns true when it is another person than the one who was using
 * the app: then open the next page with a full load (window.location), not navigate().
 */
export const startAccount = (token: string, details: { name?: string; photo?: string } = {}): boolean => {
  const next = readToken(token);
  const before = activeId();
  const another = !!before && before !== next._id;
  if (another) putPagesAway(before);
  localStorage.setItem("jwtoken", token);
  localStorage.setItem("Username", next.username || "");
  localStorage.setItem("userId", next._id || "");
  if (before !== next._id) {
    localStorage.setItem("Name", details.name || "");
    localStorage.setItem("Photo", details.photo || "");
    bringPagesBack(next._id || "");
  }
  return another;
};

const askServer = (path: string, token: string, body: object = {}) =>
  fetch(`${API}${path}`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
    body: JSON.stringify(body),
  });

export type OpenResult = "opened" | "pin" | "signedOut" | "failed";

/** Switches to a saved account and opens the app as that person, at `url` if given */
export const openAccount = async (id: string, { pin, url }: { pin?: string; url?: string } = {}): Promise<{ result: OpenResult; error?: string }> => {
  const account = savedAccounts().find((a) => a.id === id);
  if (!account?.token) return { result: "signedOut" };
  try {
    const res = await askServer("accounts/open", account.token, pin ? { pin } : {});
    const data = await res.json().catch(() => ({}));
    if (res.status === 401) {
      change(id, { token: "" });
      return { result: "signedOut" };
    }
    if (data.needsPin) {
      change(id, { hasPin: true });
      return { result: "pin", error: data.error };
    }
    if (!res.ok) return { result: "failed", error: data.error || "Could not open that account. Please try again." };

    const token = data.newToken || account.token;
    change(id, { token });
    startAccount(token, account);
    sessionStorage.clear();
    window.location.assign(url || "/dashboard");
    return { result: "opened" };
  } catch {
    return { result: "failed", error: "No internet. Please try again." };
  }
};

/** Signs out on this device: the server ends the sign-in, and the account leaves the list */
export const signOutAccount = async (id = activeId()) => {
  const isActive = id === activeId();
  const token = isActive ? localStorage.getItem("jwtoken") : savedAccounts().find((a) => a.id === id)?.token;
  if (isActive) {
    putPagesAway(id);
    ACTIVE.forEach((key) => localStorage.removeItem(key));
  }
  forget(id);
  if (!token) return;
  try {
    await fetch(`${API}signout`, { method: "POST", keepalive: true, headers: { Authorization: `Bearer ${token}` } });
  } catch { /* offline: this device has forgotten the sign-in anyway */ }
};

export const signOutAll = async () => {
  await Promise.all([...new Set([...savedAccounts().map((a) => a.id), activeId()])].filter(Boolean).map((id) => signOutAccount(id)));
};

/** "Sign out" in the menus. With other people signed in here, their list opens next. */
export const signOutHere = async (nextPage = "/") => {
  await signOutAccount();
  window.location.assign(savedAccounts().length ? "/signin" : nextPage);
};

/** The server says this sign-in has ended (signed out from another device, new password, too old) */
export const signedOutElsewhere = () => {
  const id = activeId();
  putPagesAway(id);
  change(id, { token: "" });
  ACTIVE.forEach((key) => localStorage.removeItem(key));
};

/** Once a day, keep the other people on this device signed in, and see if that's still so */
export const renewOtherAccounts = async () => {
  const me = activeId();
  for (const account of savedAccounts()) {
    if (account.id === me || !account.token) continue;
    const left = (readToken(account.token).exp || 0) * 1000 - Date.now();
    if (left > 7 * DAY && Date.now() - account.checkedAt < DAY) continue;
    try {
      const res = await askServer("accounts/renew", account.token);
      if (res.status === 401) { change(account.id, { token: "" }); continue; }
      if (!res.ok) continue;
      const data = await res.json();
      change(account.id, {
        token: data.newToken || account.token, hasPin: !!data.hasPin, checkedAt: Date.now(),
        name: data.name || account.name, photo: data.photo || "", role: data.role || account.role,
      });
    } catch { return; }
  }
};

/** A device notification for someone else on this device: open the app as them, on its page */
export const openForAccount = async (id: string, url: string) => {
  const { result } = await openAccount(id, { url });
  if (result === "opened") return;
  window.location.assign(`/signin?add=1&open=${encodeURIComponent(id)}&then=${encodeURIComponent(url)}`);
};

export const isSavedAccount = (id?: string | null) => !!id && savedAccounts().some((a) => a.id === id);

/** Only pages of our own app */
export const ownPage = (url?: string | null) => (url && /^\/(?![/\\])/.test(url) ? url : "");

/** A random name this browser keeps for itself, so signing in again here stays one device */
export const deviceId = () => {
  let id = localStorage.getItem("deviceId");
  if (!id) {
    const random = Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) => b.toString(16).padStart(2, "0")).join("");
    // An iPad tells websites that it is a Mac; only its touch screen gives it away
    const isIpad = /Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1;
    id = `${isIpad ? "ipad-" : ""}${random}`;
    localStorage.setItem("deviceId", id);
  }
  return id;
};
