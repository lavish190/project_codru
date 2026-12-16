import axios from "axios";

// Sends the login token with every request to our own API.
// Many older calls were written without an Authorization header; the server now
// checks login and role on those routes, so this keeps them working.
const API_BASE = (import.meta.env.VITE_API || "http://localhost:8080").replace(/\/$/, "");

const isApiUrl = (url: string) => url === API_BASE || url.startsWith(`${API_BASE}/`);
const getToken = () => localStorage.getItem("jwtoken");

let installed = false;

export const installApiAuth = () => {
  if (installed) return;
  installed = true;

  axios.interceptors.request.use((config) => {
    const token = getToken();
    const url = `${config.baseURL || ""}${config.url || ""}`;
    if (token && isApiUrl(url) && !config.headers?.Authorization) {
      config.headers.set?.("Authorization", `Bearer ${token}`);
    }
    return config;
  });

  const originalFetch = window.fetch.bind(window);
  window.fetch = (input: RequestInfo | URL, init?: RequestInit) => {
    const token = getToken();
    const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
    if (!token || !isApiUrl(url)) return originalFetch(input, init);

    const headers = new Headers(init?.headers ?? (input instanceof Request ? input.headers : undefined));
    if (!headers.has("Authorization")) headers.set("Authorization", `Bearer ${token}`);
    return originalFetch(input, { ...init, headers });
  };
};
