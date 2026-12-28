// Meta Pixel (Facebook and Instagram ads). The id is in Meta Events Manager; an empty id loads nothing.
// Only the public call booking page loads it, never the pages where children learn, so it is not in index.html.
const PIXEL_ID = "1799342537803783";
const LIVE_HOST = "app.curiousteamlearning.com";

type Fbq = {
  (...args: unknown[]): void;
  callMethod?: (...args: unknown[]) => void;
  queue: unknown[][];
  push: Fbq;
  loaded: boolean;
  version: string;
  disablePushState: boolean;
};

declare global {
  interface Window {
    fbq?: Fbq;
    _fbq?: Fbq;
  }
}

// Counts a visit to the booking page, loading the Pixel the first time.
export function trackMetaPageView() {
  if (!PIXEL_ID || window.location.hostname !== LIVE_HOST) return;

  if (!window.fbq) {
    const fbq = ((...args: unknown[]) => {
      if (fbq.callMethod) fbq.callMethod(...args);
      else fbq.queue.push(args);
    }) as Fbq;
    fbq.queue = [];
    fbq.push = fbq;
    fbq.loaded = true;
    fbq.version = "2.0";
    // Without this the Pixel also reports every page the person opens next in the app.
    fbq.disablePushState = true;
    window.fbq = fbq;
    window._fbq = fbq;

    const script = document.createElement("script");
    script.async = true;
    script.src = "https://connect.facebook.net/en_US/fbevents.js";
    document.head.appendChild(script);

    // autoConfig off: Meta doesn't collect button clicks or form fields by itself.
    fbq("set", "autoConfig", false, PIXEL_ID);
    fbq("init", PIXEL_ID);
  }
  window.fbq("track", "PageView");
}

// Counts a booked discovery call. No contact details are sent.
export function trackMetaBooking() {
  window.fbq?.("track", "Schedule");
}
