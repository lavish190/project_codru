import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { useNavigationType } from "react-router-dom";
import { trackScrollY } from "./trackScrollY";

// The smart CuTe feed on the screen:
// - 5 posts at a time; the next 5 load when the second-to-last card comes into view
// - a post counts as "seen" after half of it stays on screen for 1.5 seconds; seen ids
//   go to the server every few seconds and when the tab is hidden (fetch keepalive,
//   because sendBeacon can't send the login token)
// - after 60+ seconds away, the app asks "anything new?" and shows a "New posts" pill
//   only if there is something; nothing changes while the platform is quiet
// - the list lives only in memory, so closing the app starts a fresh feed. Going Back to the
//   feed (from a profile, a post or search) puts the same list back at the same scroll spot
//   instead of starting over, as long as it is from the last 30 minutes
// - returning to the app window (or tab) after 60+ seconds also asks "anything new?"
// If the server has the smart feed switched off, it falls back to the old GET /posts.

const API = import.meta.env.VITE_API;
const SEEN_AFTER_MS = 1500;
const FLUSH_EVERY_MS = 5000;
const CHECK_NEW_AFTER_AWAY_MS = 60 * 1000;
const RESTORE_WITHIN_MS = 30 * 60 * 1000;

// The feed as it was when the user left it, so Back can put it back. Memory only.
type FeedSnapshot = {
  posts: any[];
  shown: string[];
  seenSent: string[];
  dividerIndex: number | null;
  end: boolean;
  loadedAt: string;
  scrollY: number;
  savedAt: number;
  trigger?: number;
};
let snapshot: FeedSnapshot | null = null;

const authHeaders = (): Record<string, string> => {
  const token = localStorage.getItem("jwtoken");
  return token ? { Authorization: `Bearer ${token}` } : {};
};

export type FeedMode = "loading" | "smart" | "legacy";

export const useSmartFeed = (refreshTrigger?: number) => {
  const [mode, setMode] = useState<FeedMode>("loading");
  const [posts, setPosts] = useState<any[]>([]);
  const [dividerIndex, setDividerIndex] = useState<number | null>(null); // "all caught up" goes before posts[dividerIndex]
  const [end, setEnd] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [newCount, setNewCount] = useState(0);

  const shownRef = useRef<string[]>([]);
  const busyRef = useRef(false);
  const endRef = useRef(false);
  const modeRef = useRef<FeedMode>("loading");
  const loadedAtRef = useRef<string>(new Date().toISOString());
  const sessionRef = useRef(0); // ignores answers from a feed that was reset meanwhile
  const navigationType = useNavigationType();
  const firstLoadRef = useRef(true);
  const restoredForRef = useRef<number | undefined>(undefined); // set when the feed was put back from Back
  const postsRef = useRef<any[]>([]);
  const dividerRef = useRef<number | null>(null);
  const scrollYRef = useRef(0);
  useEffect(() => { postsRef.current = posts; }, [posts]);
  useEffect(() => { dividerRef.current = dividerIndex; }, [dividerIndex]);

  // ---- seen tracking ----
  const seenSentRef = useRef<Set<string>>(new Set());
  const pendingSeenRef = useRef<Set<string>>(new Set());
  const timersRef = useRef<Map<string, number>>(new Map());
  const observerRef = useRef<IntersectionObserver | null>(null);

  const flushSeen = useCallback((keepalive = false) => {
    if (modeRef.current !== "smart" || pendingSeenRef.current.size === 0) return;
    const postIds = [...pendingSeenRef.current].slice(0, 50);
    postIds.forEach((id) => pendingSeenRef.current.delete(id));
    fetch(`${API}feed/seen`, {
      method: "POST",
      keepalive,
      headers: { "Content-Type": "application/json", ...authHeaders() },
      body: JSON.stringify({ postIds })
    }).catch(() => postIds.forEach((id) => pendingSeenRef.current.add(id)));
  }, []);

  useEffect(() => {
    observerRef.current = new IntersectionObserver((entries) => {
      for (const entry of entries) {
        const id = (entry.target as HTMLElement).dataset.postId;
        if (!id || seenSentRef.current.has(id)) continue;
        // half the card on screen, or for a card taller than the screen, half the screen
        const screen = entry.rootBounds?.height || window.innerHeight;
        const enough = entry.isIntersecting && (entry.intersectionRatio >= 0.5 || entry.intersectionRect.height >= screen * 0.5);
        if (enough) {
          if (!timersRef.current.has(id)) {
            timersRef.current.set(id, window.setTimeout(() => {
              timersRef.current.delete(id);
              seenSentRef.current.add(id);
              pendingSeenRef.current.add(id);
            }, SEEN_AFTER_MS));
          }
        } else {
          const t = timersRef.current.get(id);
          if (t) { clearTimeout(t); timersRef.current.delete(id); }
        }
      }
    }, { threshold: [0, 0.1, 0.2, 0.3, 0.4, 0.5] });
    const interval = window.setInterval(() => flushSeen(false), FLUSH_EVERY_MS);
    return () => {
      observerRef.current?.disconnect();
      clearInterval(interval);
      timersRef.current.forEach((t) => clearTimeout(t));
      timersRef.current.clear();
      flushSeen(true);
    };
  }, [flushSeen]);

  // Attach to each post card: <PostCard cardRef={trackCard} />
  const observedRef = useRef<Set<Element>>(new Set());
  const trackCard = useCallback((el: HTMLElement | null) => {
    if (!el || modeRef.current !== "smart" || observedRef.current.has(el)) return;
    observedRef.current.add(el);
    observerRef.current?.observe(el);
  }, []);

  // ---- loading batches ----
  const loadMore = useCallback(async () => {
    if (busyRef.current || endRef.current || modeRef.current !== "smart") return;
    busyRef.current = true;
    setLoadingMore(true);
    const session = sessionRef.current;
    try {
      const res = await fetch(`${API}feed/batch`, {
        method: "POST",
        headers: { "Content-Type": "application/json", ...authHeaders() },
        body: JSON.stringify({ shown: shownRef.current })
      });
      if (session !== sessionRef.current) return;
      if (res.status === 404) { // switched off on the server meanwhile
        modeRef.current = "legacy";
        setMode("legacy");
        return;
      }
      if (!res.ok) throw new Error("Could not load more posts");
      const data = await res.json();
      const batch: any[] = (data.posts || []).filter((p: any) => !shownRef.current.includes(String(p._id)));
      const before = shownRef.current.length;
      shownRef.current = [...shownRef.current, ...batch.map((p) => String(p._id))];
      setPosts((prev) => [...prev, ...batch]);
      if (data.caughtUp) {
        setDividerIndex((current) => {
          if (current !== null) return current;
          const firstRevisit = batch.findIndex((p) => p.feedReason === "revisit");
          return firstRevisit === -1 ? before + batch.length : before + firstRevisit;
        });
      }
      if (data.end || batch.length === 0) {
        endRef.current = true;
        setEnd(true);
      }
    } catch (err: any) {
      if (session === sessionRef.current) setError(err.message || "Could not load posts.");
    } finally {
      if (session === sessionRef.current) {
        busyRef.current = false;
        setLoadingMore(false);
      }
    }
  }, []);

  const loadLegacy = useCallback(async () => {
    const res = await fetch(`${API}posts`, { headers: authHeaders() });
    if (!res.ok) throw new Error("Failed to load feed");
    setPosts(await res.json());
    endRef.current = true;
    setEnd(true);
  }, []);

  const reset = useCallback(async () => {
    sessionRef.current += 1;
    flushSeen(false);
    shownRef.current = [];
    busyRef.current = false;
    endRef.current = false;
    observedRef.current.forEach((el) => observerRef.current?.unobserve(el));
    observedRef.current.clear();
    loadedAtRef.current = new Date().toISOString();
    setPosts([]);
    setDividerIndex(null);
    setEnd(false);
    setError(null);
    setNewCount(0);
    try {
      if (modeRef.current === "loading") {
        const cfg = await fetch(`${API}feed/config`, { headers: authHeaders() }).then((r) => (r.ok ? r.json() : { enabled: false })).catch(() => ({ enabled: false }));
        modeRef.current = cfg.enabled ? "smart" : "legacy";
        setMode(modeRef.current);
      }
      if (modeRef.current === "smart") await loadMore();
      else await loadLegacy();
    } catch (err: any) {
      setError(err.message || "Could not load posts.");
    }
  }, [flushSeen, loadMore, loadLegacy]);

  const checkNew = useCallback(async () => {
    if (modeRef.current !== "smart") return;
    try {
      const res = await fetch(`${API}feed/new?since=${encodeURIComponent(loadedAtRef.current)}`, { headers: authHeaders() });
      if (res.ok) setNewCount((await res.json()).count || 0);
    } catch { /* try again next time */ }
  }, []);

  // Puts back the feed the user left, at the same scroll spot. Returns false if there is none.
  const restore = useCallback(() => {
    const snap = snapshot;
    if (!snap || Date.now() - snap.savedAt > RESTORE_WITHIN_MS || snap.trigger !== refreshTrigger) return false;
    modeRef.current = "smart";
    setMode("smart");
    shownRef.current = snap.shown;
    seenSentRef.current = new Set(snap.seenSent);
    endRef.current = snap.end;
    loadedAtRef.current = snap.loadedAt;
    setPosts(snap.posts);
    setDividerIndex(snap.dividerIndex);
    setEnd(snap.end);
    // twice: once the cards are on screen, and again after pictures have taken their space
    requestAnimationFrame(() => window.scrollTo({ top: snap.scrollY, behavior: "instant" as ScrollBehavior }));
    window.setTimeout(() => window.scrollTo({ top: snap.scrollY, behavior: "instant" as ScrollBehavior }), 350);
    checkNew();
    return true;
  }, [refreshTrigger, checkNew]);

  useEffect(() => {
    const first = firstLoadRef.current;
    firstLoadRef.current = false;
    if (first && navigationType === "POP" && restore()) {
      restoredForRef.current = refreshTrigger;
      return;
    }
    if (restoredForRef.current !== undefined && restoredForRef.current === refreshTrigger) return; // dev double run
    restoredForRef.current = undefined;
    reset();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [refreshTrigger, reset]);

  // Remember where the user is, and keep the feed for Back when they leave this page
  useLayoutEffect(() => { // layout effect: stops before the next page can move the scroll
    const stopTracking = trackScrollY(scrollYRef);
    return () => {
      stopTracking();
      snapshot = modeRef.current === "smart" && postsRef.current.length > 0
        ? {
            posts: postsRef.current,
            shown: shownRef.current,
            seenSent: [...seenSentRef.current],
            dividerIndex: dividerRef.current,
            end: endRef.current,
            loadedAt: loadedAtRef.current,
            scrollY: scrollYRef.current,
            savedAt: Date.now(),
            trigger: refreshTrigger
          }
        : null;
    };
  }, [refreshTrigger]);

  // ---- "anything new?" after being away ----
  // Away = the tab was hidden, or (on a laptop) another window was in front.
  useEffect(() => {
    let awayAt = 0;
    const leave = () => { if (!awayAt) awayAt = Date.now(); };
    const comeBack = () => {
      const away = awayAt ? Date.now() - awayAt : 0;
      awayAt = 0;
      if (away >= CHECK_NEW_AFTER_AWAY_MS) checkNew();
    };
    const onVisibility = () => {
      if (document.visibilityState === "hidden") {
        leave();
        flushSeen(true);
      } else {
        comeBack();
      }
    };
    const onPageHide = () => flushSeen(true);
    document.addEventListener("visibilitychange", onVisibility);
    window.addEventListener("blur", leave);
    window.addEventListener("focus", comeBack);
    window.addEventListener("pagehide", onPageHide);
    return () => {
      document.removeEventListener("visibilitychange", onVisibility);
      window.removeEventListener("blur", leave);
      window.removeEventListener("focus", comeBack);
      window.removeEventListener("pagehide", onPageHide);
    };
  }, [flushSeen, checkNew]);

  return { mode, posts, setPosts, dividerIndex, end, loadingMore, error, newCount, loadMore, reset, trackCard };
};
