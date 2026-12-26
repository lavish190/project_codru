import { useCallback, useEffect, useRef, useState } from "react";
import { myUsername, statusOf, syllabusApi, type Syllabus, type SyllabusList, type Topic, type TopicUpdate } from "./api";

// One person's syllabuses, kept in memory so going back to the tracker shows them at once
// while the newest version loads. Ticks and doubts show immediately and are saved together a
// moment later, so tapping through a chapter doesn't send a request for every tap.
const SAVE_AFTER = 600;
const seen = new Map<string, SyllabusList>();
const saving = new Set<Promise<void>>();
const keyOf = (username: string) => `${myUsername()}|${username}`;

/** Resolves when the ticks made just now have reached the server (the Overview shows them too) */
export const ticksSaved = () => Promise.all(saving);

type Mark = Pick<Topic, "done" | "doubt">;
interface Waiting { marks: Map<string, Mark>; before: Map<string, Mark> }

export const useSyllabuses = (username: string, onError: (message: string) => void) => {
  const key = keyOf(username);
  const [state, setState] = useState<{ key: string; data: SyllabusList | null; error: string; denied: boolean; loading: boolean }>(
    { key, data: seen.get(key) || null, error: "", denied: false, loading: true });
  const waiting = useRef(new Map<string, Waiting>());
  const sending = useRef(new Set<string>());
  const timer = useRef(0);
  const saveAll = useRef(() => {});
  const report = useRef(onError);
  report.current = onError;

  const change = useCallback((forKey: string, update: (list: SyllabusList) => SyllabusList) => {
    const list = seen.get(forKey);
    if (!list) return;
    const next = update(list);
    seen.set(forKey, next);
    setState((s) => (s.key === forKey ? { ...s, data: next } : s));
  }, []);

  const changeSyllabus = useCallback((forKey: string, id: string, update: (syllabus: Syllabus) => Syllabus) => {
    change(forKey, (list) => ({ ...list, syllabuses: list.syllabuses.map((s) => (s._id === id ? update(s) : s)) }));
  }, [change]);

  const reload = useCallback(async () => {
    setState((s) => (s.key === key ? { ...s, loading: true, error: "", denied: false } : { key, data: seen.get(key) || null, error: "", denied: false, loading: true }));
    saveAll.current();
    await ticksSaved(); // or the list could still miss the last ticks
    try {
      const data = await syllabusApi.list(username);
      seen.set(key, data);
      setState((s) => (s.key === key ? { key, data, error: "", denied: false, loading: false } : s));
    } catch (err) {
      setState((s) => (s.key === key ? { ...s, error: (err as Error).message, denied: statusOf(err) === 403, loading: false } : s));
    }
  }, [key, username]);

  const mark = (syllabus: Syllabus, marks: Map<string, Mark>): Syllabus => ({
    ...syllabus,
    topics: syllabus.topics.map((t) => (marks.has(t._id) ? { ...t, ...marks.get(t._id) } : t)),
  });

  const save = useCallback(async (forKey: string, id: string) => {
    const batch = waiting.current.get(id);
    if (!batch) return;
    waiting.current.delete(id);
    sending.current.add(id);
    const updates: TopicUpdate[] = [...batch.marks].map(([topicId, m]) => ({
      id: topicId,
      ...(m.done !== undefined && { status: m.done ? "completed" as const : "not_started" as const }),
      ...(m.doubt !== undefined && { hasDoubt: m.doubt }),
    }));
    try {
      // keepalive: still sent when the app is closed right after a tick (small requests only)
      await syllabusApi.saveProgress(id, updates, updates.length < 500);
    } catch (err) {
      // Show what is really saved, except for topics tapped again meanwhile
      const newer = waiting.current.get(id)?.marks;
      const undo = new Map([...batch.before].filter(([topicId]) => !newer?.has(topicId)));
      changeSyllabus(forKey, id, (s) => mark(s, undo));
      report.current(`${(err as Error).message} Your last ticks were not saved.`);
    } finally {
      sending.current.delete(id);
    }
  }, [changeSyllabus]);

  // Leaving the page, switching apps or closing: save what is still waiting
  useEffect(() => {
    const now = () => {
      [...waiting.current.keys()].forEach((id) => {
        const done = save(key, id).finally(() => saving.delete(done));
        saving.add(done);
      });
    };
    const onHidden = () => { if (document.visibilityState === "hidden") now(); };
    saveAll.current = now;
    window.addEventListener("pagehide", now);
    document.addEventListener("visibilitychange", onHidden);
    return () => {
      window.removeEventListener("pagehide", now);
      document.removeEventListener("visibilitychange", onHidden);
      now();
    };
  }, [key, save]);

  useEffect(() => { reload(); }, [reload]);

  // One request at a time per syllabus, so an older tick can never overwrite a newer one
  const saveSoon = useCallback(() => {
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => {
      if ([...waiting.current.keys()].some((id) => sending.current.has(id))) saveSoon();
      else saveAll.current();
    }, SAVE_AFTER);
  }, []);

  const setMarks = useCallback((syllabus: Syllabus, marks: Map<string, Mark>) => {
    const id = syllabus._id;
    const batch = waiting.current.get(id) || { marks: new Map(), before: new Map() };
    const now = new Map(syllabus.topics.map((t) => [t._id, t]));
    marks.forEach((m, topicId) => {
      const topic = now.get(topicId);
      if (!topic) return;
      if (!batch.before.has(topicId)) batch.before.set(topicId, { done: Boolean(topic.done), doubt: Boolean(topic.doubt) });
      batch.marks.set(topicId, { ...batch.marks.get(topicId), ...m });
    });
    waiting.current.set(id, batch);
    saveSoon();
    changeSyllabus(key, id, (s) => ({ ...mark(s, marks), lastActivity: new Date().toISOString() }));
  }, [key, changeSyllabus, saveSoon]);

  const current = state.key === key ? state : { key, data: seen.get(key) || null, error: "", denied: false, loading: true };
  return {
    ...current,
    reload,
    setMarks,
    // The server sends the whole syllabus back after a change
    put: useCallback((syllabus: Syllabus) => change(key, (list) => ({
      ...list,
      syllabuses: list.syllabuses.some((s) => s._id === syllabus._id)
        ? list.syllabuses.map((s) => (s._id === syllabus._id ? syllabus : s))
        : [...list.syllabuses, syllabus],
    })), [change, key]),
    patch: useCallback((id: string, fields: Partial<Syllabus>) => changeSyllabus(key, id, (s) => ({ ...s, ...fields })), [changeSyllabus, key]),
    drop: useCallback((id: string) => change(key, (list) => ({ ...list, syllabuses: list.syllabuses.filter((s) => s._id !== id) })), [change, key]),
  };
};

// The syllabus this person looked at last opens first next time
const lastKey = (username: string) => `syllabus:${keyOf(username)}`;
export const lastOpened = (username: string) => localStorage.getItem(lastKey(username));
export const rememberOpened = (username: string, id: string) => localStorage.setItem(lastKey(username), id);
