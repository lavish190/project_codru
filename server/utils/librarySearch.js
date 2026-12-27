// ==========================================
// FIND A TOPIC IN THE LIBRARY
// "photosynthesis" -> every class and exam that teaches it, and where. Used by the Syllabus
// Explorer. The topic names (about 20,000) are kept in memory, sorted by word, and are read
// again after the library changed.
// ==========================================
const { LibrarySyllabus, MasterNode } = require("../models/syllabusNodeSchema");
const { idOf, buildTree } = require("./syllabusTree");

const TOPICS_SENT = 10; // at most, for each syllabus
const NAMES_SENT = 8; // of what is inside a topic
const MAX_WORDS = 12;

// ==========================================
// WORDS
// Capitals, accents, plurals, small words and how a number is written make no difference
// ==========================================
const SMALL = new Set("a an and as at by for from in is of on or syllabus the to with".split(" "));
const SAME = new Map(Object.entries({
  math: "mathematics", maths: "mathematics", accounts: "accounting", accountancy: "accounting",
  i: "1", ii: "2", iii: "3", iv: "4", first: "1", second: "2", third: "3",
})); // a Map, because every plain object has a "constructor", and that is a topic in Java

// "7th grade", "Std 7" and "Class VII" are all the word "class7", and "Class 9 and 10" is "class9
// class10". So "class 7" doesn't find "Group 7", and "class 1" doesn't find Class 10.
const ROMAN = ["i", "ii", "iii", "iv", "v", "vi", "vii", "viii", "ix", "x", "xi", "xii"];
const CLASS_NUMBER = /\b(?:class|grade|std|standard)[ .-]*(\d+|[ivx]+)(?: (?:and|or|to) (\d+|[ivx]+))?\b/g;
const joinClasses = (text) => text
  .replace(/\b(\d+)(?:st|nd|rd|th) (?:class|grade|std|standard)\b/g, "class $1")
  .replace(CLASS_NUMBER, (_, ...numbers) => numbers.slice(0, 2).filter(Boolean).map((n) => `class${ROMAN.indexOf(n) + 1 || n}`).join(" "));

const wordsOf = (text) => {
  const plain = joinClasses(String(text || "").toLowerCase().normalize("NFKD").replace(/[\u0300-\u036f'’]/g, ""));
  const words = (plain.match(/[\p{L}\p{M}\p{N}]+/gu) || []).filter((word) => !SMALL.has(word));
  return [...new Set(words.map((word) => (SAME.get(word) || word).replace(/^(\d+)(st|nd|rd|th)$/, "$1").replace(/ies$/, "y").replace(/^(..+[^su])s$/, "$1")))];
};

// 1 = the same word. A longer word that starts with it counts a little less ("algebra", "algebraic"),
// and much less when little was typed ("war", "warming").
const fits = (typed, word) => {
  if (typed === word) return 1;
  if (typed.length < 3 || /\d/.test(typed) || !word.startsWith(typed)) return 0;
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
const nameWords = (text) => [...wordsOf(text), ...(String(text).match(/\d+/g) || [])]; // "10th" alone also finds Class 10

const readLibrary = async () => {
  const libraries = await LibrarySyllabus.find({ listed: true }).sort({ order: 1, name: 1 }).select("name category description").lean();
  const rows = await MasterNode.find({ syllabus: { $in: libraries.map((l) => l._id) } }).select("syllabus title parentId order archived").lean();
  const rowsOf = new Map(libraries.map((l) => [idOf(l._id), []]));
  rows.forEach((row) => rowsOf.get(idOf(row.syllabus)).push(row));

  const topicsOf = new Map(); // word -> the topics that have it in their name
  let total = 0;
  libraries.forEach((library, place) => {
    library.place = place;
    library.own = nameWords(library.name);
    library.names = [...library.own, ...nameWords(library.category)];
    library.words = [...library.names, ...nameWords(library.description)];
    const byId = new Map();
    buildTree(library, rowsOf.get(idOf(library._id)), [], true).nodes.forEach(({ _id, title, parentId }) => {
      const topic = { _id, title, library, parent: byId.get(idOf(parentId)) || null, children: [], inside: 0, place: total };
      byId.set(idOf(_id), topic);
      total += 1;
      topic.parent?.children.push(topic);
      for (let up = topic.parent; up; up = up.parent) up.inside += 1;
      wordsOf(title).forEach((word) => topicsOf.set(word, (topicsOf.get(word) || new Set()).add(topic)));
    });
  });
  return { libraries, topicsOf, total, used: [...new Set([...topicsOf.keys(), ...libraries.flatMap((l) => l.words)])] };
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
// What is inside, in a few names. "Part 1" and "Part 2" say little: then the names inside them.
const glance = (topics) => (topics.length && topics.length < 4 && topics.every((t) => t.children.length) ? glance(topics.flatMap((t) => t.children)) : topics);
const withoutBrackets = (title) => title.replace(/\(.*?\)/g, " "); // "Physics (312)" is Physics

/**
 * Topics whose name has the typed words. The class, exam or subject counts too, so "jee optics" and
 * "class 10 algebra" work. When no topic has every word, the ones with the most telling words are
 * returned.
 *   not: id of a library syllabus to leave out
 * named: ids of the syllabuses that are called this. share (0 to 1) says how much of the text was
 * found in topics; exact = there is a topic with just this name.
 */
const findInLibrary = async (text, { not = "" } = {}) => {
  const { libraries, topicsOf, total, used } = await currentLibrary();
  const typedText = String(text || "").replace(/\b([5-9]|1[0-2])th\b(?! (class|grade|std|standard|century))/gi, "class $1"); // "10th maths"
  const words = wordsOf(typedText).slice(0, MAX_WORDS).map((typed) => {
    const meant = meantWords(typed, used);
    const found = new Map(); // topic -> how well its name fits this word
    meant.forEach((value, word) =>
      topicsOf.get(word)?.forEach((topic) => found.set(topic, Math.max(value, found.get(topic) || 0))));
    // A rare word says more about what is wanted than a common one like "basic"
    return { meant, found, weight: Math.log(1 + total / (1 + found.size)) };
  });
  const whole = words.reduce((sum, w) => sum + w.weight, 0);

  // Which of the typed words are in the syllabus's own name, in its name or group, or also in its description
  const has = (list) => words.map((w) => list.some((word) => w.meant.has(word)));
  const known = new Map(libraries.map((l) => [l, { own: has(l.own), names: has(l.names), words: has(l.words) }]));

  const hits = [];
  let best = { told: 0, fit: 0 };
  new Set(words.flatMap((w) => [...w.found.keys()])).forEach((topic) => {
    if (idOf(topic.library._id) === not) return;
    const parents = above(topic);
    const about = known.get(topic.library);
    let title = 0; // how much of the text is in the topic's name
    let close = 0; // ... or in the name of the class or exam
    let told = 0; // ... or anywhere around the topic
    let fit = 0;
    words.forEach((w, i) => {
      const here = w.found.get(topic) || 0;
      const around = here || about.words[i] || parents.some((p) => w.found.has(p));
      title += w.weight * here;
      close += w.weight * (here || Number(about.own[i]));
      fit += w.weight * (here || Number(around));
      if (around) told += w.weight;
    });
    const bare = title === whole ? wordsOf(withoutBrackets(topic.title)) : [];
    const same = bare.length === words.length && bare.every((word) => words.some((w) => w.meant.has(word)));
    hits.push({ topic, parents, close, fit, told, same });
    if (told > best.told || (told === best.told && fit > best.fit)) best = { told, fit };
  });

  // The class or exam itself, by its name, group or description ("doctor" is in NEET's). For a topic
  // that is called just this, the names are enough. Nothing has every word: the names with the most
  // telling ones ("cbse class 10").
  const exact = hits.some((hit) => hit.same);
  const others = words.length ? libraries.filter((l) => idOf(l._id) !== not) : [];
  const weightOf = (found) => words.reduce((sum, w, i) => sum + (found[i] ? w.weight : 0), 0);
  const having = (part, weight) => others.filter((l) => weightOf(known.get(l)[part]) === weight);
  let told = whole;
  let named = having(exact ? "names" : "words", whole);
  if (!named.length && best.told < whole) {
    told = Math.max(...others.map((l) => weightOf(known.get(l).names)));
    if (told && told >= best.told) named = having("names", told);
  }
  // Topics that have only the same words as those names, or fewer, add nothing
  if (named.length && best.told < whole && (told === whole || told === best.told)) hits.length = 0;

  const groups = new Map();
  hits.filter((hit) => hit.told === best.told && hit.fit >= best.fit * 0.85).forEach((hit) => {
    const { library } = hit.topic;
    groups.set(library, [...(groups.get(library) || []), hit]);
  });
  const better = (a, b) => Number(b.same) - Number(a.same) || b.close - a.close;
  const results = [...groups].map(([library, list]) => {
    list.sort((a, b) => better(a, b) || a.parents.length - b.parents.length || a.topic.place - b.topic.place);
    // One for each place: nothing inside, or around, a topic that is already in the list
    const listed = new Set();
    const around = new Set();
    const places = list.filter(({ topic, parents }) => {
      if (around.has(topic) || parents.some((p) => listed.has(p))) return false;
      listed.add(topic);
      parents.forEach((p) => around.add(p));
      return true;
    });
    return { library, list: places };
  });
  results.sort((a, b) => better(a.list[0], b.list[0]) || a.library.place - b.library.place);

  return {
    share: whole ? Math.round((best.told / whole) * 100) / 100 : 0,
    exact,
    named: named.map((l) => l._id),
    results: results.map(({ library, list }) => ({
      _id: library._id,
      name: library.name,
      category: library.category,
      count: list.length,
      topics: list.slice(0, TOPICS_SENT).map(({ topic, parents }) => ({
        _id: topic._id, title: topic.title, path: parents.map((p) => p.title), inside: topic.inside,
        contents: glance(topic.children).slice(0, NAMES_SENT).map((t) => t.title),
      })),
    })),
  };
};

module.exports = { findInLibrary };
