// Links opened inside Instagram, Facebook and similar apps get a small built-in browser.
// Google refuses to sign people in there, so the Google button is left out.
export const isInAppBrowser = () =>
  /FBAN|FBAV|FB_IAB|Instagram|LinkedInApp|Snapchat|Twitter|\bLine\/|; wv\)/i.test(navigator.userAgent);
