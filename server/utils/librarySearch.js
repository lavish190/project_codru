// ==========================================
// FIND A TOPIC IN THE LIBRARY
// "photosynthesis" -> every class and exam that teaches it, and where. Used by the Syllabus
// Explorer. The topic names (about 16,000) are kept in memory, sorted by word, and are read
// again after the library changed.
// ==========================================
const { LibrarySyllabus, MasterNode } = require("../models/syllabusNodeSchema");
const { idOf, buildTree } = require("./syllabusTree");

const TOPICS_SENT = 10; // at most, for each syllabus
const MAX_WORDS = 12;

// ==========================================
// WORDS
// Capitals, accents, plurals, small words and how a number is written make no difference
// ==========================================
const SMALL = new Set("a an and as at by for from in is of on or the to with".split(" "));
const SAME = { math: "mathematics", maths: "mathematics", i: "1", ii: "2", iii: "3", iv: "4", first: "1", second: "2", third: "3" };

const wordsOf = (text) => {
  const plain = String(text || "").toLowerCase().normalize("NFKD").replace(/[\u0300-\u036f'’]/g, "");
  const words = (plain.match(/[\p{L}\p{M}\p{N}]+/gu) || []).filter((word) => !SMALL.has(word));
  return [...new Set(words.map((word) => (SAME[word] || word).replace(/ies$/, "y").replace(/^(..+[^su])s$/, "$1")))];
};

// 1 = the same word. A longer word that starts with it counts a little less ("algebra", "algebraic"),
// and much less when little was typed ("war", "warming").
const fits = (typed, word) => {
  if (typed === word) return 1;
  if (typed.length < 3 || /^\d/.test(typed) || !word.startsWith(typed)) return 0;
  return typed.length > 4 ? 0.9 : 0.6;
};

// How many letters to change, add, drop or swap to turn one word into the other
const distance = (a, b) => {
  let before = [];
  let last = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i += 1) {
    const row = [i];
    for (let j = 1; j <= b.length; j += 1) {
      row[j] = Math.min(last[j] + 1, row[j - 1] + 1, last[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) row[j] = Math.min(row[j], before[j - 2] + 1);
    }
    before = last;
    last = row;
  }
  return last[b.length];
};

// The words of the library that were meant, with how well each one fits. A word nobody uses is
// most likely a typing mistake ("photosyntesis"), so then the closest spelling counts.
const meantWords = (typed, used) => {
  const meant = new Map();
  used.forEach((word) => {
    const value = fits(typed, word);
    if (value) meant.set(word, value);
  });
  if (meant.size || typed.length < 5 || /\d/.test(typed)) return meant;
  let closest = typed.length < 8 ? 1 : 2;
  used.forEach((word) => {
    if (Math.abs(word.length - typed.length) > closest) return;
    const steps = distance(typed, word);
    if (steps > closest) return;
    if (steps < closest) meant.clear();
    closest = steps;
    meant.set(word, 1);
  });
  return meant;
};

// ==========================================
// THE LIBRARY IN MEMORY
// ==========================================
const readLibrary = async () => {
  const libraries = await LibrarySyllabus.find({ listed: true }).sort({ order: 1, name: 1 }).select("name category description").lean();
  const rows = await MasterNode.find({ syllabus: { $in: libraries.map((l) => l._id) } }).select("syllabus title parentId order archived").lean();
  const rowsOf = new Map(libraries.map((l) => [idOf(l._id), []]));
  rows.forEach((row) => rowsOf.get(idOf(row.syllabus)).push(row));

  const topicsOf = new Map(); // word -> the topics that have it in their name
  let total = 0;
  libraries.forEach((library, place) => {
    library.place = place;
    library.words = wordsOf(`${library.name} ${library.category} ${library.description}`);
    const byId = new Map();
    buildTree(library, rowsOf.get(idOf(library._id)), [], true).nodes.forEach(({ _id, title, parentId }) => {
      const topic = { _id, title, library, parent: byId.get(idOf(parentId)) || null, inside: 0, place: total };
      byId.set(idOf(_id), topic);
      total += 1;
      for (let up = topic.parent; up; up = up.parent) up.inside += 1;
      wordsOf(title).forEach((word) => topicsOf.set(word, (topicsOf.get(word) || new Set()).add(topic)));
    });
  });
  return { topicsOf, total };
};

let memory = { changed: 0, ready: null };

const currentLibrary = async () => {
  // Every change to a library syllabus or its topics also saves a new date on the syllabus
  const newest = await LibrarySyllabus.findOne({ snapshotOf: null }).sort({ updatedAt: -1 }).select("updatedAt").lean();
  const changed = Number(newest?.updatedAt || 0);
  if (!memory.ready || memory.changed !== changed) {
    const ready = readLibrary();
    memory = { changed, ready };
    ready.catch(() => { if (memory.ready === ready) memory.ready = null; });
  }
  return memory.ready;
};

// ==========================================
// SEARCH
// ==========================================
const above = (topic) => (topic.parent ? [...above(topic.parent), topic.parent] : []);
const withoutBrackets = (title) => title.replace(/\(.*?\)/g, " "); // "Physics (312)" is Physics

/**
 * Topics whose name has the typed words. The class, exam or subject counts too, so "jee optics" and
 * "class 10 algebra" work. When no topic has every word, the ones with the most telling words are
 * returned.
 *   not: id of a library syllabus to leave out
 * share (0 to 1) says how much of the text was found.
 */
const findInLibrary = async (text, { not = "" } = {}) => {
  const { topicsOf, total } = await currentLibrary();
  const used = [...topicsOf.keys()];
  const words = wordsOf(text).slice(0, MAX_WORDS).map((typed) => {
    const found = new Map(); // topic -> how well its name fits this word
    meantWords(typed, used).forEach((value, word) =>
      topicsOf.get(word).forEach((topic) => found.set(topic, Math.max(value, found.get(topic) || 0))));
    // A rare word says more about what is wanted than a common one like "basic"
    return { typed, found, weight: Math.log(1 + total / (1 + found.size)) };
  });
  const whole = words.reduce((sum, w) => sum + w.weight, 0);

  const placed = new Map(); // syllabus -> which of the words are in its own name
  const inName = (library) => {
    if (!placed.has(library)) placed.set(library, words.map((w) => library.words.some((word) => fits(w.typed, word))));
    return placed.get(library);
  };

  const hits = [];
  let best = { known: 0, fit: 0 };
  new Set(words.flatMap((w) => [...w.found.keys()])).forEach((topic) => {
    if (idOf(topic.library._id) === not) return;
    const parents = above(topic);
    let title = 0;
    let fit = 0;
    let known = 0;
    words.forEach((w, i) => {
      const here = w.found.get(topic) || 0;
      const around = here || inName(topic.library)[i] || parents.some((p) => w.found.has(p));
      title += w.weight * here;
      fit += w.weight * (here || Number(around));
      if (around) known += w.weight;
    });
    title /= whole;
    const same = title === 1 && wordsOf(withoutBrackets(topic.title)).length === words.length;
    hits.push({ topic, parents, title, fit, known, same });
    if (known > best.known || (known === best.known && fit > best.fit)) best = { known, fit };
  });

  const groups = new Map();
  hits.filter((hit) => hit.known === best.known && hit.fit >= best.fit * 0.85).forEach((hit) => {
    const { library } = hit.topic;
    groups.set(library, [...(groups.get(library) || []), hit]);
  });
  const better = (a, b) => Number(b.same) - Number(a.same) || Math.round(b.title * 10) - Math.round(a.title * 10);
  const results = [...groups].map(([library, list]) => {
    list.sort((a, b) => better(a, b) || a.parents.length - b.parents.length || a.topic.place - b.topic.place);
    return { library, list };
  });
  results.sort((a, b) => better(a.list[0], b.list[0]) || a.library.place - b.library.place);

  return {
    share: whole ? Math.round((best.known / whole) * 100) / 100 : 0,
    results: results.map(({ library, list }) => ({
      _id: library._id,
      name: library.name,
      category: library.category,
      count: list.length,
      topics: list.slice(0, TOPICS_SENT).map(({ topic, parents }) => ({
        _id: topic._id, title: topic.title, path: parents.map((p) => p.title), inside: topic.inside,
      })),
    })),
  };
};

module.exports = { findInLibrary };
