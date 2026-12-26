import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { myUsername, statusOf, syllabusApi, type Syllabus, type SyllabusList, type Topic, type TopicUpdate } from "./api";

// Everyone's syllabuses that were opened in this visit. They show at once while the newest version
// loads, and the tracker and the Explorer open over it always show the same list. Ticks and doubts
// show immediately and are saved together a moment later, so tapping through a chapter doesn't send
// a request for every tap.
const SAVE_AFTER = 600;

type Mark = Pick<Topic, "done" | "doubt">;
type Marks = Map<string, Mark>; // topic id -> what was tapped
interface Batch { id: string; key: string; marks: Marks; before: Marks; report: (message: string) => void }

const keyOf = (username: string) => `${myUsername()}|${username}`;

// ==========================================
// THE LISTS
// ==========================================
const seen = new Map<string, SyllabusList>();
const watchers = new Set<() => void>();
const onScreen = new Map<string, number>(); // lists that are open now, and in how many places

const watch = (tell: () => void) => {
  watchers.add(tell);
  return () => { watchers.delete(tell); };
};
const tellAll = () => watchers.forEach((tell) => tell());
const remember = (key: string, list: SyllabusList) => {
  seen.set(key, list);
  tellAll();
};
const change = (key: string, update: (list: SyllabusList) => SyllabusList) => {
  const list = seen.get(key);
  if (list) remember(key, update(list));
};
const changeSyllabus = (key: string, id: string, update: (syllabus: Syllabus) => Syllabus) =>
  change(key, (list) => ({ ...list, syllabuses: list.syllabuses.map((s) => (s._id === id ? update(s) : s)) }));

// How often a list was changed on the server from here. An answer that was asked for before the
// last change is already out of date.
const changes = new Map<string, number>();
const changed = (key: string) => changes.set(key, (changes.get(key) || 0) + 1);

const merge = (old: Marks | undefined, marks: Marks): Marks => {
  const next: Marks = new Map(old);
  marks.forEach((mark, topicId) => next.set(topicId, { ...next.get(topicId), ...mark }));
  return next;
};
const withMarks = (syllabus: Syllabus, marks?: Marks): Syllabus => (marks ? {
  ...syllabus,
  topics: syllabus.topics.map((t) => (marks.has(t._id) ? { ...t, ...marks.get(t._id) } : t)),
} : syllabus);

// Ticks made while a list is on its way: the list was read before them, so they go on top of it
const loading = new Set<Map<string, Marks>>();
const showMarks = (key: string, id: string, marks: Marks) => {
  loading.forEach((since) => since.set(id, merge(since.get(id), marks)));
  changeSyllabus(key, id, (s) => withMarks(s, marks));
};

const load = async (username: string) => {
  const key = keyOf(username);
  await ticksSaved(); // or the list could still miss the last ticks
  const since = new Map<string, Marks>();
  loading.add(since);
  try {
    let asked: number | undefined;
    let list: SyllabusList;
    do {
      asked = changes.get(key);
      list = await syllabusApi.list(username);
    } while (changes.get(key) !== asked);
    remember(key, { ...list, syllabuses: list.syllabuses.map((s) => withMarks(s, since.get(s._id))) });
  } finally {
    loading.delete(since);
  }
};

/** This person has a new syllabus: resolves when their list has it too */
export const loadAgain = async (username: string) => {
  changed(keyOf(username));
  await load(username).catch(() => {}); // the page that shows the list says what went wrong
};

/** The same for several people, as far as their lists are on the screen */
export const gotSyllabus = (usernames: string[]) => usernames.forEach((username) => {
  if (onScreen.has(keyOf(username))) loadAgain(username);
});

// ==========================================
// SAVING TICKS
// ==========================================
const waiting = new Map<string, Batch>(); // syllabus id -> ticks that are not sent yet
const sending = new Set<Batch>();
const saving = new Set<Promise<void>>();
let timer = 0;

const save = async (batch: Batch) => {
  waiting.delete(batch.id);
  sending.add(batch);
  const updates: TopicUpdate[] = [...batch.marks].map(([topicId, m]) => ({
    id: topicId,
    ...(m.done !== undefined && { status: m.done ? "completed" as const : "not_started" as const }),
    ...(m.doubt !== undefined && { hasDoubt: m.doubt }),
  }));
  try {
    // keepalive: still sent when the app is closed right after a tick (small requests only)
    await syllabusApi.saveProgress(batch.id, updates, updates.length < 500);
  } catch (err) {
    // Show what is really saved, except for topics tapped again meanwhile
    const newer = waiting.get(batch.id)?.marks;
    showMarks(batch.key, batch.id, new Map([...batch.before].filter(([topicId]) => !newer?.has(topicId))));
    batch.report(`${(err as Error).message} Your last ticks were not saved.`);
  } finally {
    sending.delete(batch);
  }
};

const saveAll = () => [...waiting.values()].forEach((batch) => {
  const done: Promise<void> = save(batch).finally(() => saving.delete(done));
  saving.add(done);
});

// One request at a time per syllabus, so an older tick can never overwrite a newer one
const saveSoon = () => {
  window.clearTimeout(timer);
  timer = window.setTimeout(() => {
    if ([...sending].some((batch) => waiting.has(batch.id))) saveSoon();
    else saveAll();
  }, SAVE_AFTER);
};

/** Resolves when the ticks made just now have reached the server (the Overview shows them too) */
export const ticksSaved = () => {
  saveAll();
  return Promise.all(saving);
};

// Switching apps or closing: save what is still waiting
window.addEventListener("pagehide", saveAll);
document.addEventListener("visibilitychange", () => { if (document.visibilityState === "hidden") saveAll(); });

// ==========================================
// IN A PAGE
// ==========================================
export const useSyllabuses = (username: string, onError: (message: string) => void) => {
  const key = keyOf(username);
  const data = useSyncExternalStore(watch, () => seen.get(key) || null);
  const [state, setState] = useState({ key, error: "", denied: false, loading: true });
  const report = useRef(onError);
  report.current = onError;

  const reload = useCallback(async () => {
    const show = (next: { error?: string; denied?: boolean; loading?: boolean }) =>
      setState((now) => (now.key === key ? { ...now, ...next } : now));
    setState({ key, error: "", denied: false, loading: true });
    try {
      await load(username);
      show({ loading: false });
    } catch (err) {
      show({ error: (err as Error).message, denied: statusOf(err) === 403, loading: false });
    }
  }, [key, username]);

  useEffect(() => {
    onScreen.set(key, (onScreen.get(key) || 0) + 1);
    reload();
    return () => {
      const left = onScreen.get(key)! - 1;
      if (left) onScreen.set(key, left);
      else onScreen.delete(key);
      saveAll(); // leaving the tracker
    };
  }, [key, reload]);

  const setMarks = useCallback((syllabus: Syllabus, marks: Marks) => {
    const id = syllabus._id;
    const old = waiting.get(id);
    const topics = new Map(syllabus.topics.map((t) => [t._id, t]));
    const known: Marks = new Map([...marks].filter(([topicId]) => topics.has(topicId)));
    const before: Marks = new Map(old?.before);
    [...known.keys()].filter((topicId) => !before.has(topicId)).forEach((topicId) => {
      const { done, doubt } = topics.get(topicId)!;
      before.set(topicId, { done: Boolean(done), doubt: Boolean(doubt) });
    });
    waiting.set(id, { id, key, marks: merge(old?.marks, known), before, report: (message) => report.current(message) });
    saveSoon();
    showMarks(key, id, known);
    changeSyllabus(key, id, (s) => ({ ...s, lastActivity: new Date().toISOString() }));
  }, [key]);

  // After a change on the server, which sends the whole syllabus back
  const put = useCallback((syllabus: Syllabus) => {
    changed(key);
    change(key, (list) => ({
      ...list,
      syllabuses: list.syllabuses.some((s) => s._id === syllabus._id)
        ? list.syllabuses.map((s) => (s._id === syllabus._id ? syllabus : s))
        : [...list.syllabuses, syllabus],
    }));
  }, [key]);
  const patch = useCallback((id: string, fields: Partial<Syllabus>) => {
    changed(key);
    changeSyllabus(key, id, (s) => ({ ...s, ...fields }));
  }, [key]);
  const drop = useCallback((id: string) => {
    changed(key);
    change(key, (list) => ({ ...list, syllabuses: list.syllabuses.filter((s) => s._id !== id) }));
  }, [key]);

  const now = state.key === key ? state : { error: "", denied: false, loading: true };
  return { data, error: now.error, denied: now.denied, loading: now.loading, reload, setMarks, put, patch, drop };
};

// ==========================================
// THE SYLLABUS THAT OPENS FIRST: the one that was looked at last
// ==========================================
const openedNow = new Map<string, string | null>(); // in this tab, so another tab can't switch it
const lastKey = (username: string) => `syllabus:${keyOf(username)}`;

export const lastOpened = (username: string) => {
  const key = lastKey(username);
  if (!openedNow.has(key)) openedNow.set(key, localStorage.getItem(key));
  return openedNow.get(key) || null;
};
export const rememberOpened = (username: string, id: string) => {
  openedNow.set(lastKey(username), id);
  localStorage.setItem(lastKey(username), id);
  tellAll();
};
export const useLastOpened = (username: string) => useSyncExternalStore(watch, () => lastOpened(username));
