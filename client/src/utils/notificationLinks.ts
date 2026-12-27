// ONE place that decides where a notification link goes.
// Used by the bell (Notification.tsx), the history list in Settings, the device (push)
// notifications in sw.js, and the Dashboard when it opens from a URL.
//
// HOW NOTIFICATION LINKS WORK
// The server saves a short `link` on each notification (see server/utils/notify.js).
//   - A dashboard view name, e.g. "schedule", "crm", "admissions-desk".
//     The Dashboard is one page (/dashboard) that shows one view at a time, so these
//     open /dashboard on that view (React state in the app, /dashboard?view=<name> from
//     a device notification). "/dashboard?view=<name>" and "dashboard/<name>" work too.
//   - "portal" or "portal:<connectionId>": opens the Expert Connect chat bubble.
//   - Anything else is a normal page path, e.g. "post/<id>", "profile/<username>",
//     "homeschool-application".
//
// ADDING A NEW DASHBOARD PAGE: add its view name (the `view` used in Dashboard.tsx's
// sidebar and `currentView === "..."`) and its tab title to DASHBOARD_VIEWS below.
// Nothing else needs to change for notifications to open it.

// view name -> tab title shown in the Dashboard header
export const DASHBOARD_VIEWS: Record<string, string> = {
  Overview: "Overview",
  schedule: "Schedule",
  profile: "Profile",
  settings: "Settings",
  integrations: "Integrations",
  "my-posts": "My Posts",
  "saved-posts": "Saved Posts",
  syllabus: "Syllabus Tracker",
  "my-courses": "My Courses",
  report: "Report",
  management: "Management", // teacher: my students
  "the-village": "The Village (Q&A)",
  "expert-connect": "Expert Connect",
  "child-progress": "Child's Progress", // parent with a linked child only
  "counselor-schedule": "My Schedule",
  "admissions-desk": "Admissions Desk",
  "create-blog": "Publish Blog",
  "manage-blogs": "Manage Blogs",
  crm: "Management", // admin: CRM
  "whatsapp-crm": "WhatsApp Support",
  "manage-users": "Manage Users",
  "admin-audit-log": "Security Audit Log",
  "manage-problems": "Problems We Solve",
  "bulk-emails": "Bulk Emails",
  "admin-internship": "Internship Management",
};

// Other names that mean the same dashboard view (old links, typos)
const VIEW_ALIASES: Record<string, string> = {
  overview: "Overview",
  dashboard: "Overview",
  "audit-log": "admin-audit-log",
  village: "the-village",
  bulkemails: "bulk-emails",
  whatsapp: "whatsapp-crm",
  "my-schedule": "counselor-schedule",
  "my-students": "management",
  "admin/messages": "crm", // website enquiries have no page of their own; they open the CRM
  admin: "manage-users",
  "admin/audit": "admin-audit-log",
  calendar: "schedule",
  "my-child": "child-progress",
  devices: "settings", // opens Settings on its Devices tab, see rememberSettingsTab
};

/** "devices" is a tab of Settings: Settings opens on the tab saved here */
export const rememberSettingsTab = (link?: string | null) => {
  if (String(link || "").replace(/^\/+|\/+$/g, "").toLowerCase() === "devices") localStorage.setItem("settingsActiveTab", "devices");
};

// Old page paths that moved
const PATH_ALIASES: Array<[RegExp, string]> = [
  [/^posts\//i, "post/"], // the post page is /post/<id>
  [/^admission-portal\b/i, "homeschool-application"],
  [/^admissions\b/i, "homeschool-application"],
];

const VIEW_BY_LOWER: Record<string, string> = Object.keys(DASHBOARD_VIEWS).reduce(
  (map, view) => ({ ...map, [view.toLowerCase()]: view }),
  {} as Record<string, string>
);

/** The dashboard view a name refers to, or null if it isn't one */
export const normalizeView = (name?: string | null): string | null => {
  if (!name) return null;
  const key = String(name).trim().replace(/^\/+|\/+$/g, "").toLowerCase();
  if (!key) return null;
  return VIEW_BY_LOWER[key] || VIEW_ALIASES[key] || null;
};

export const tabTitleFor = (view: string): string => DASHBOARD_VIEWS[view] || "Overview";

export type NotificationTarget =
  | { kind: "none" }
  | { kind: "dashboard"; view: string; tab?: string }
  | { kind: "portal"; connectionId: string | null }
  | { kind: "external"; url: string }
  | { kind: "path"; path: string };

/** Works out where a notification link should go */
export const resolveNotificationLink = (raw?: string | null): NotificationTarget => {
  let link = String(raw ?? "").trim();
  if (!link) return { kind: "none" };

  // Full links to another site open as they are; links to our own site use their path
  if (/^https?:\/\//i.test(link)) {
    try {
      const url = new URL(link);
      const here = typeof self !== "undefined" && self.location ? self.location.origin : "";
      if (url.origin !== here) return { kind: "external", url: link };
      link = `${url.pathname}${url.search}${url.hash}`;
    } catch {
      return { kind: "external", url: link };
    }
  }

  link = link.replace(/^\/+/, "");
  if (!link) return { kind: "path", path: "/" };

  // Expert Connect chat: "portal" or "portal:<connectionId>"
  if (/^portal(:|$)/i.test(link)) {
    const id = link.split(":")[1];
    return { kind: "portal", connectionId: id ? id.trim() : null };
  }

  const [pathPart, query = ""] = link.split("?");
  const params = new URLSearchParams(query);

  // "/dashboard", "/dashboard?view=schedule", "/dashboard/schedule"
  if (/^dashboard(\/|$)/i.test(pathPart)) {
    const view = normalizeView(params.get("view") || pathPart.split("/")[1]);
    return { kind: "dashboard", view: view || "Overview" };
  }

  // A bare view name, e.g. "schedule" or "admissions-desk"
  const view = normalizeView(pathPart);
  if (view && !query) return { kind: "dashboard", view, ...(/^devices\/*$/i.test(pathPart) ? { tab: "devices" } : {}) };

  let path = link;
  for (const [pattern, replacement] of PATH_ALIASES) path = path.replace(pattern, replacement);
  return { kind: "path", path: `/${path}` };
};

/** The URL to open for a link when the app isn't already open (device notifications) */
export const notificationUrl = (raw?: string | null): string => {
  const target = resolveNotificationLink(raw);
  switch (target.kind) {
    case "none": return "/";
    case "dashboard": return `/dashboard?view=${encodeURIComponent(target.tab || target.view)}`;
    case "portal": return `/dashboard?portal=${encodeURIComponent(target.connectionId || "open")}`;
    case "external": return target.url;
    default: return target.path;
  }
};

// The chat bubble loads lazily, so a request to open it is also kept until it's ready
export const openCommunicationPortal = (connectionId: string | null) => {
  (window as any).__cutePendingPortal = { connectionId };
  window.dispatchEvent(new CustomEvent("open-communication-portal", { detail: { connectionId } }));
};

type Navigate = (to: string, options?: { state?: any; replace?: boolean }) => void;

/** Opens a notification link inside the app (bell, Settings history, device notification) */
export const openNotificationLink = (raw: string | null | undefined, navigate: Navigate) => {
  const target = resolveNotificationLink(raw);
  switch (target.kind) {
    case "none": return;
    case "portal": openCommunicationPortal(target.connectionId); return;
    case "dashboard":
      rememberSettingsTab(target.tab);
      navigate("/dashboard", { state: { targetView: target.view } });
      return;
    case "external": window.open(target.url, "_blank", "noopener"); return;
    default: navigate(target.path);
  }
};

/** Marks a notification read on the server (used when it's opened from anywhere) */
export const markNotificationRead = (notifId?: string | null) => {
  if (!notifId) return Promise.resolve();
  const token = localStorage.getItem("jwtoken");
  if (!token) return Promise.resolve();
  return fetch(`${import.meta.env.VITE_API}notifications/mark-read`, {
    method: "PUT",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
    body: JSON.stringify({ notifId }),
  }).then(() => {
    window.dispatchEvent(new CustomEvent("notification-read", { detail: { notifId } }));
  }).catch(() => {});
};
