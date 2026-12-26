// Turns the flat list from the server into a tree, counts progress and filters it.
// Counting rule (same as server/utils/syllabusTree.js): every row counts once, so subjects,
// chapters and topics all add up to the same % on every page.
import type { Outline, Syllabus, Topic } from "./api";

export interface TopicNode extends Topic { level: number; children: TopicNode[] }

export const percentOf = (done: number, total: number) => (total ? Math.round((done / total) * 100) : 0);
export const plural = (count: number, one: string, many = `${one}s`) => `${count.toLocaleString()} ${count === 1 ? one : many}`;
export const firstName = (name: string) => name.trim().split(/\s+/)[0] || name;
// Names have commas in them; the dot stays at the end of a line
export const listed = (names: string[]) => names.join("\u00a0· ");

// The server sends parents before their children
export const toTree = (topics: Topic[]): TopicNode[] => {
  const byId = new Map<string, TopicNode>();
  const roots: TopicNode[] = [];
  topics.forEach((topic) => {
    const parent = topic.parentId ? byId.get(topic.parentId) : undefined;
    const node: TopicNode = { ...topic, level: parent ? parent.level + 1 : 1, children: [] };
    byId.set(topic._id, node);
    (parent ? parent.children : roots).push(node);
  });
  return roots;
};

// Everything below a topic, without the topic itself
export const inside = (node: TopicNode): TopicNode[] => node.children.flatMap((child) => [child, ...inside(child)]);

/** The topic with this id and the ones above it, from the subject down */
export const pathTo = (roots: TopicNode[], id: string): TopicNode[] => {
  for (const node of roots) {
    if (node._id === id) return [node];
    const rest = pathTo(node.children, id);
    if (rest.length) return [node, ...rest];
  }
  return [];
};

export interface Stats { total: number; done: number; doubts: number; percent: number }
export const statsOf = (topics: Topic[]): Stats => {
  const done = topics.filter((t) => t.done).length;
  return { total: topics.length, done, doubts: topics.filter((t) => t.doubt).length, percent: percentOf(done, topics.length) };
};
export const branchStats = (node: TopicNode) => statsOf([node, ...inside(node)]);

// Upper and lower case, accents and extra spaces don't matter; every typed word must be there
const plain = (text: string) => text.toLowerCase().normalize("NFKD").replace(/[\u0300-\u036f]/g, "");
export const matcher = (query: string) => {
  const words = plain(query).split(/\s+/).filter(Boolean);
  return (...texts: string[]) => {
    const all = plain(texts.join(" "));
    return words.every((word) => all.includes(word));
  };
};

/**
 * Keeps the topics that match, the topics above them (so you can see where they belong) and, with
 * wholeBranch, everything below a match. `open` are the ids to unfold so every match shows.
 */
export const filterTree = (roots: TopicNode[], matches: (node: TopicNode) => boolean, wholeBranch = false) => {
  const open = new Set<string>();
  const keep = (node: TopicNode): TopicNode | null => {
    const hit = matches(node);
    const children = node.children.map(keep).filter(Boolean) as TopicNode[];
    if (children.length) open.add(node._id);
    if (!hit && !children.length) return null;
    return { ...node, children: hit && wholeBranch && !children.length ? node.children : children };
  };
  return { roots: roots.map(keep).filter(Boolean) as TopicNode[], open };
};

export const toOutline = (nodes: TopicNode[]): Outline[] => nodes.map((n) => ({ title: n.title, children: toOutline(n.children) }));
export const outlineSize = (outline: Outline[]): number => outline.reduce((sum, item) => sum + 1 + outlineSize(item.children), 0);

export const subjectsOf = (topics: Topic[]) => topics.filter((t) => !t.parentId);
export const syllabusStats = (syllabus: Syllabus) => statsOf(syllabus.topics);

/**
 * Ticking a topic. When it was the last one open inside its chapter, the chapter is done too
 * (and the subject after it); un-ticking opens them again.
 */
export const tickChanges = (roots: TopicNode[], id: string, done: boolean): Map<string, boolean> => {
  const changes = new Map<string, boolean>();
  const isDone = (node: TopicNode) => changes.get(node._id) ?? Boolean(node.done);
  const visit = (node: TopicNode): boolean => {
    if (node._id === id) {
      changes.set(id, done);
      return true;
    }
    if (!node.children.some(visit)) return false;
    const should = done ? node.children.every(isDone) : false;
    if (should === done && isDone(node) !== done) changes.set(node._id, done);
    return true;
  };
  roots.some(visit);
  return changes;
};
