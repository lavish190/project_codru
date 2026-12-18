import { useCallback, useEffect, useRef, useState } from "react";

// The smart CuTe feed on the screen:
// - 5 posts at a time; the next 5 load when the second-to-last card comes into view
// - a post counts as "seen" after half of it stays on screen for 1.5 seconds; seen ids
//   go to the server every few seconds and when the tab is hidden (fetch keepalive,
//   because sendBeacon can't send the login token)
// - after 60+ seconds away, the app asks "anything new?" and shows a "New posts" pill
//   only if there is something; nothing changes while the platform is quiet
// - the list lives only in memory, so closing the app starts a fresh feed
// If the server has the smart feed switched off, it falls back to the old GET /posts.

const API = import.meta.env.VITE_API;
const SEEN_AFTER_MS = 1500;
const FLUSH_EVERY_MS = 5000;
const CHECK_NEW_AFTER_AWAY_MS = 60 * 1000;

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
        if (entry.isIntersecting && entry.intersectionRatio >= 0.5) {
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
    }, { threshold: [0, 0.5] });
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

  useEffect(() => { reset(); }, [refreshTrigger, reset]);

  // ---- "anything new?" after being away ----
  useEffect(() => {
    let hiddenAt = 0;
    const onVisibility = async () => {
      if (document.visibilityState === "hidden") {
        hiddenAt = Date.now();
        flushSeen(true);
        return;
      }
      if (modeRef.current !== "smart" || !hiddenAt || Date.now() - hiddenAt < CHECK_NEW_AFTER_AWAY_MS) return;
      try {
        const res = await fetch(`${API}feed/new?since=${encodeURIComponent(loadedAtRef.current)}`, { headers: authHeaders() });
        if (res.ok) setNewCount((await res.json()).count || 0);
      } catch { /* try again next time */ }
    };
    const onPageHide = () => flushSeen(true);
    document.addEventListener("visibilitychange", onVisibility);
    window.addEventListener("pagehide", onPageHide);
    return () => {
      document.removeEventListener("visibilitychange", onVisibility);
      window.removeEventListener("pagehide", onPageHide);
    };
  }, [flushSeen]);

  return { mode, posts, setPosts, dividerIndex, end, loadingMore, error, newCount, loadMore, reset, trackCard };
};
