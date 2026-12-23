import { useEffect, useRef, useState } from "react";

// Pull down at the top of the page to refresh (touch screens). Returns how far the user has
// pulled (0 when idle). `onRefresh` runs when they let go past PULL_TRIGGER_PX.
export const PULL_TRIGGER_PX = 70;
const MAX_PULL_PX = 110;

export const usePullToRefresh = (onRefresh: () => void, enabled = true) => {
  const [pull, setPull] = useState(0);
  const pullRef = useRef(0);
  const refreshRef = useRef(onRefresh);
  refreshRef.current = onRefresh;

  useEffect(() => {
    if (!enabled) return;
    let startY: number | null = null;
    let startX = 0;
    let active = false;
    const set = (v: number) => { pullRef.current = v; setPull(v); };

    const onStart = (e: TouchEvent) => {
      if (e.touches.length !== 1 || window.scrollY > 0) { startY = null; return; }
      // not from inside a pop-up or a box that scrolls by itself
      const target = e.target as HTMLElement | null;
      const typingHere = document.activeElement instanceof HTMLElement && document.activeElement !== document.body
        && document.activeElement.matches("input, textarea, [contenteditable=true]") && document.activeElement.contains(target);
      if (!target || typingHere || target.closest("[role=dialog], .fixed")) { startY = null; return; }
      startY = e.touches[0].clientY;
      startX = e.touches[0].clientX;
      active = false;
    };
    const onMove = (e: TouchEvent) => {
      if (startY === null) return;
      const dy = e.touches[0].clientY - startY;
      const dx = Math.abs(e.touches[0].clientX - startX);
      if (!active) {
        if (dy < 8 || dx > dy || window.scrollY > 0) { if (dy < -4 || dx > 12) startY = null; return; }
        active = true;
      }
      if (e.cancelable) e.preventDefault(); // stop the browser's own pull / bounce
      set(Math.min(MAX_PULL_PX, Math.max(0, (dy - 8) * 0.5)));
    };
    const onEnd = () => {
      if (active && pullRef.current >= PULL_TRIGGER_PX) refreshRef.current();
      startY = null;
      active = false;
      set(0);
    };

    window.addEventListener("touchstart", onStart, { passive: true });
    window.addEventListener("touchmove", onMove, { passive: false });
    window.addEventListener("touchend", onEnd);
    window.addEventListener("touchcancel", onEnd);
    return () => {
      window.removeEventListener("touchstart", onStart);
      window.removeEventListener("touchmove", onMove);
      window.removeEventListener("touchend", onEnd);
      window.removeEventListener("touchcancel", onEnd);
    };
  }, [enabled]);

  return pull;
};
