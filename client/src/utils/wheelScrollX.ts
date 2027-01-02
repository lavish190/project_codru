// Lets a normal mouse wheel scroll areas that only move sideways, such as the CRM
// pipeline, the team task boards and the student Report path. A mouse wheel only
// turns up and down, so without this a mouse user has to find the scrollbar or hold
// Shift to see the columns on the right.
//
// Use it as a ref:  <div ref={wheelScrollX} className="overflow-x-auto ...">
//
// - Over a list inside the area that scrolls up and down by itself (a pipeline
//   column with many leads), the wheel keeps scrolling that list. When the list is at
//   its top, a new turn upwards brings the area back towards its first column.
// - Trackpad side swipes, Shift + wheel and pinch-to-zoom are left to the browser.
// - At either end the wheel is let go, so the page around the area scrolls as usual.
// - Touch screens don't send wheel events, so swiping is untouched.

const LINE_PX = 40; // one wheel "line" (Firefox sends lines, not pixels)
const SMOOTH_MS = 320; // how long one smooth wheel step takes to settle

const NEW_TURN_MS = 250; // a pause this long starts a new turn of the wheel

const reduceMotion = () => window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false;

const scrollsUpAndDown = (el: Element): boolean => {
  if (!(el instanceof HTMLElement) || el.scrollHeight <= el.clientHeight + 1) return false;
  const overflowY = getComputedStyle(el).overflowY;
  return overflowY === "auto" || overflowY === "scroll";
};

/** Starts wheel-to-sideways scrolling on an element. Returns a function that stops it. */
export const attachWheelScrollX = (el: HTMLElement): (() => void) => {
  // Where the last smooth step is heading, so quick wheel turns add up instead of
  // restarting from wherever the animation happens to be.
  let target = 0;
  let settlesAt = 0;
  let listMovedAt = 0; // the last time a list inside the area used the wheel

  const onWheel = (e: WheelEvent) => {
    if (e.defaultPrevented || e.ctrlKey || e.shiftKey) return;
    const dy = e.deltaY;
    if (!dy || Math.abs(e.deltaX) >= Math.abs(dy)) return;

    for (let node = e.target as Element | null; node && node !== el; node = node.parentElement) {
      if (!scrollsUpAndDown(node)) continue;
      const stillTurning = performance.now() - listMovedAt < NEW_TURN_MS;
      if (dy > 0 || node.scrollTop > 0 || stillTurning) {
        listMovedAt = performance.now();
        return;
      }
    }

    const max = el.scrollWidth - el.clientWidth;
    if (max < 1) return;

    const step = e.deltaMode === 1 ? dy * LINE_PX : e.deltaMode === 2 ? dy * el.clientWidth : dy;
    const now = performance.now();
    const from = now < settlesAt ? target : el.scrollLeft;
    const next = Math.max(0, Math.min(max, from + step));
    if (Math.abs(next - from) < 1 && Math.abs(next - el.scrollLeft) < 1) return; // at the end

    e.preventDefault();
    // Mouse wheels move in big notches, so glide (unless the person asked their device
    // for less motion); trackpads already send small, smooth steps.
    const notch = (e.deltaMode !== 0 || Math.abs(dy) >= 50) && !reduceMotion();
    target = next;
    settlesAt = notch ? now + SMOOTH_MS : 0;
    el.scrollTo({ left: next, behavior: notch ? "smooth" : "instant" });
  };

  el.addEventListener("wheel", onWheel, { passive: false });
  return () => el.removeEventListener("wheel", onWheel);
};

/** Ref callback form of attachWheelScrollX (React 19 runs the returned cleanup). */
export const wheelScrollX = (el: HTMLElement | null) => (el ? attachWheelScrollX(el) : undefined);
