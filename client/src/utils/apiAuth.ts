import axios from "axios";

// Sends the login token with every request to our own API.
// Many older calls were written without an Authorization header; the server now
// checks login and role on those routes, so this keeps them working.
const API_BASE = (import.meta.env.VITE_API || "http://localhost:8080").replace(/\/$/, "");

const isApiUrl = (url: string) => url === API_BASE || url.startsWith(`${API_BASE}/`);
const getToken = () => localStorage.getItem("jwtoken");

// The browser's IANA time zone (e.g. "Asia/Kolkata", "America/New_York"). Sent on
// every API call so the server can turn typed dates/times into UTC and remember the
// zone for emails and reminders.
const getTimeZone = () => {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || "";
  } catch {
    return "";
  }
};

let installed = false;

export const installApiAuth = () => {
  if (installed) return;
  installed = true;

  axios.interceptors.request.use((config) => {
    const token = getToken();
    const url = `${config.baseURL || ""}${config.url || ""}`;
    if (!isApiUrl(url)) return config;
    if (token && !config.headers?.Authorization) {
      config.headers.set?.("Authorization", `Bearer ${token}`);
    }
    const tz = getTimeZone();
    if (tz && !config.headers?.["X-Timezone"]) config.headers.set?.("X-Timezone", tz);
    return config;
  });

  const originalFetch = window.fetch.bind(window);
  window.fetch = (input: RequestInfo | URL, init?: RequestInit) => {
    const token = getToken();
    const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
    if (!isApiUrl(url)) return originalFetch(input, init);

    const headers = new Headers(init?.headers ?? (input instanceof Request ? input.headers : undefined));
    if (token && !headers.has("Authorization")) headers.set("Authorization", `Bearer ${token}`);
    const tz = getTimeZone();
    if (tz && !headers.has("X-Timezone")) headers.set("X-Timezone", tz);
    return originalFetch(input, { ...init, headers });
  };
};
