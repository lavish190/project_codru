// The library everyone can look through and add from
import { useEffect, useState } from "react";
import { libraryApi, type Found, type LibraryItem } from "./api";
import { loadExplorer } from "./explorerPage";
import { plural } from "./tree";

let seen: LibraryItem[] | null = null;
const loadLibrary = async () => {
  seen = (await libraryApi.list()).syllabuses;
  return seen;
};

export const useLibrary = () => {
  const [items, setItems] = useState<LibraryItem[] | null>(seen);
  const [error, setError] = useState("");
  const load = async () => {
    setError("");
    try {
      setItems(await loadLibrary());
    } catch (err) {
      if (!seen) setError((err as Error).message);
    }
  };
  useEffect(() => { load(); }, []);
  return { items, error, load };
};

/** For pages with an Explore button (`on`: it is there now): gets the Explorer ready, so it opens at once */
export const useExplorerReady = (on = true) => useEffect(() => {
  if (!on) return;
  const timer = setTimeout(() => {
    loadExplorer().catch(() => {});
    if (!seen) loadLibrary().catch(() => {});
  }, 1000);
  return () => clearTimeout(timer);
}, [on]);

// In the order the library gives them: NIOS, Cambridge, exams...
export const byCategory = (items: LibraryItem[]) => {
  const groups = new Map<string, LibraryItem[]>();
  items.forEach((item) => groups.set(item.category, [...(groups.get(item.category) || []), item]));
  return [...groups];
};

export const sizeText = (item: Pick<LibraryItem, "subjects" | "topics">) =>
  item.topics ? `${plural(item.subjects, "subject")}, ${plural(item.topics, "topic")}` : "Empty so far";

// ==========================================
// SEARCH FOR A TOPIC IN ALL OF IT
// ==========================================
const KEPT = 40;
const answers = new Map<string, Found>(); // so Back shows the same results at once

/** `not`: a library syllabus to leave out. While new words are looked up, the last results stay. */
export const useTopicSearch = (words: string, not = "") => {
  const key = `${not}|${words.trim().toLowerCase()}`;
  const [state, setState] = useState<{ key: string; data: Found | null; error: string }>({ key: "", data: null, error: "" });
  useEffect(() => {
    let left = false;
    libraryApi.search(words.trim(), not)
      .then((data) => {
        answers.delete(key);
        answers.set(key, data);
        if (answers.size > KEPT) answers.delete(answers.keys().next().value!);
        if (!left) setState({ key, data, error: "" });
      })
      .catch((err) => { if (!left) setState({ key, data: answers.get(key) || null, error: err.message }); });
    return () => { left = true; };
  }, [key]);
  const now = answers.get(key);
  return { data: now || state.data, error: state.key === key && !now ? state.error : "", busy: !now && state.key !== key };
};
