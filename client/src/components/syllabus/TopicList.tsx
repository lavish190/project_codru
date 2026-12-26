// The rows every syllabus tree is made of. TopicList is for looking through a syllabus (the
// Explorer, shared links); the tracker and the builder add their own buttons to TopicRow.
import { useEffect, useMemo, useState, type ReactNode } from "react";
import { Check, ChevronDown, ChevronRight, ChevronsDownUp, ChevronsUpDown, Compass } from "lucide-react";
import { AppIcon, subjectLook } from "./looks";
import { filterTree, inside, listed, matcher, pathTo, plural, type TopicNode } from "./tree";
import { buttonSmall, CheckMark, SearchBox } from "./ui";

export const useOpen = (start: string[] = []) => {
  const [open, setOpen] = useState(() => new Set(start));
  return {
    open,
    toggle: (id: string) => setOpen((now) => {
      const next = new Set(now);
      if (!next.delete(id)) next.add(id);
      return next;
    }),
    // A whole branch: the topic and everything inside it
    setBranch: (node: TopicNode, on: boolean) => setOpen((now) => {
      const next = new Set(now);
      [node, ...inside(node)].forEach((n) => (on ? next.add(n._id) : next.delete(n._id)));
      return next;
    }),
    setAll: (nodes: TopicNode[], on: boolean) => setOpen(new Set(on ? nodes.flatMap((n) => [n, ...inside(n)]).map((n) => n._id) : [])),
    show: (...ids: string[]) => setOpen((now) => new Set([...now, ...ids])),
  };
};

/**
 * Which rows are open: what the person opened, starting with `start`. While `search` is on, every
 * branch with a match is open instead. `shown` is the tree on screen and its branches with a match.
 */
export const useRows = (shown: { roots: TopicNode[]; open: Set<string> }, search: string, start: string[]) => {
  const normal = useOpen(start);
  const found = useOpen();
  useEffect(() => {
    found.setAll([], false);
    found.show(...shown.open);
  }, [search]);
  const list = search ? found : normal;
  const parents = useMemo(() => shown.roots.flatMap((r) => [r, ...inside(r)]).filter((n) => n.children.length), [shown]);
  const allOpen = parents.length > 0 && parents.every((n) => list.open.has(n._id));
  return { list, foldable: parents.length > 0, allOpen, foldAll: () => list.setAll(shown.roots, !allOpen) };
};

export const FoldAll = ({ rows, className = "", textClass = "hidden sm:inline" }: { rows: ReturnType<typeof useRows>; className?: string; textClass?: string }) => {
  if (!rows.foldable) return null;
  const label = rows.allOpen ? "Close all" : "Open all";
  return (
    <button type="button" onClick={rows.foldAll} title={label} aria-label={label} className={`${buttonSmall} shrink-0 ${className}`}>
      {rows.allOpen ? <ChevronsDownUp size={15} /> : <ChevronsUpDown size={15} />}<span className={textClass}>{label}</span>
    </button>
  );
};

export const Chevron = ({ open, onClick, title, size = 18 }: { open: boolean; onClick: () => void; title: string; size?: number }) => (
  <button
    type="button" onClick={onClick} aria-expanded={open} aria-label={`${open ? "Close" : "Open"} ${title}`}
    className="w-8 h-8 flex items-center justify-center text-gray-400 hover:text-brand-blue rounded-lg shrink-0"
  >
    {open ? <ChevronDown size={size} /> : <ChevronRight size={size} />}
  </button>
);

// Deep topics move in less on phones, so long names keep their room
export const indent = (depth: number) => ({ paddingLeft: `calc(${Math.min(depth, 7)} * clamp(0.75rem, 2.2vw, 1.5rem))` });

export const TopicRow = ({ id, depth, chevron, before, children, after, className = "" }: {
  id?: string; depth: number; chevron?: ReactNode; before?: ReactNode; children: ReactNode; after?: ReactNode; className?: string;
}) => (
  <div id={id} className={`flex items-start gap-1 min-h-11 py-1.5 pr-2 sm:pr-3 border-b border-gray-100 last:border-b-0 group ${className}`} style={indent(depth)}>
    <span className="w-8 shrink-0 flex justify-center">{chevron}</span>
    {before}
    <div className="flex-1 min-w-0 self-center py-1 text-sm leading-snug wrap-break-word">{children}</div>
    {after}
  </div>
);

// ==========================================
// LOOKING THROUGH A SYLLABUS
// ==========================================
interface Look {
  list: ReturnType<typeof useOpen>;
  focus: string;
  about?: (topic: TopicNode) => ReactNode;
  asked: string; // the topic that shows more about itself
  ask: (id: string) => void;
}
const elementId = (id: string) => `topic-${id}`;

const AskButton = ({ node, look }: { node: TopicNode; look: Look }) => {
  const on = look.asked === node._id;
  return look.about && (
    <button
      type="button" onClick={() => look.ask(node._id)} aria-expanded={on} title="Where else is this taught?" aria-label={`Where else is ${node.title} taught?`}
      className={`w-8 h-8 flex items-center justify-center rounded-lg shrink-0 transition ${on ? "bg-blue-100 text-brand-blue" : "text-gray-300 hover:text-brand-blue hover:bg-blue-50"}`}
    >
      <Compass size={16} />
    </button>
  );
};

const Row = ({ node, depth, look }: { node: TopicNode; depth: number; look: Look }) => {
  const open = look.list.open.has(node._id);
  const parent = node.children.length > 0;
  const tap = parent ? () => look.list.toggle(node._id) : look.about ? () => look.ask(node._id) : undefined;
  return (
    <>
      <TopicRow
        id={elementId(node._id)} depth={depth} className={look.focus === node._id ? "bg-orange-50" : ""}
        chevron={parent && <Chevron open={open} onClick={() => look.list.toggle(node._id)} title={node.title} />} after={<AskButton node={node} look={look} />}
      >
        <span onClick={tap} className={`${parent ? "font-bold text-gray-700" : "font-medium text-gray-600"} ${tap ? "cursor-pointer hover:text-brand-blue" : ""}`}>{node.title}</span>
      </TopicRow>
      {look.asked === node._id && look.about?.(node)}
      {open && node.children.map((child) => <Row key={child._id} node={child} depth={depth + 1} look={look} />)}
    </>
  );
};

// What a closed subject is about, in a few names. "Part 1" and "Part 2" say little: then the names inside them.
const glance = (topics: TopicNode[]): TopicNode[] =>
  (topics.length && topics.length < 4 && topics.every((t) => t.children.length) ? glance(topics.flatMap((t) => t.children)) : topics);

/** Subjects as cards that open, with a search box above them. */
export const TopicList = ({ roots, picked, onPick, locked, owned, focus = "", about, tools }: {
  roots: TopicNode[];
  picked?: Set<string>; onPick?: (next: Set<string>) => void; // a box on each subject, to choose some of them
  locked?: Set<string>; // subjects without a box
  owned?: Set<string>; // subjects this person already has
  focus?: string; // opens at this topic
  about?: (topic: TopicNode) => ReactNode; // shown under a topic when its compass is tapped
  tools?: ReactNode; // more buttons next to the search
}) => {
  const [query, setQuery] = useState("");
  const [asked, setAsked] = useState("");
  const searching = Boolean(query.trim());
  const shown = useMemo(() => {
    const matches = matcher(query);
    return searching ? filterTree(roots, (n) => matches(n.title), true) : { roots, open: new Set<string>() };
  }, [roots, query, searching]);
  const rows = useRows(shown, searching ? query : "", focus ? pathTo(roots, focus).map((n) => n._id) : roots.length === 1 ? [roots[0]._id] : []);
  const sizes = useMemo(() => new Map(roots.map((r) => [r._id, inside(r).length])), [roots]);
  const look: Look = { list: rows.list, focus, about, asked, ask: (id) => setAsked(id === asked ? "" : id) };

  useEffect(() => {
    if (focus) document.getElementById(elementId(focus))?.scrollIntoView({ block: "center" });
  }, []);

  const free = roots.filter((r) => !locked?.has(r._id)).map((r) => r._id);
  const all = free.length > 0 && free.every((id) => picked?.has(id));
  const choose = (id: string) => {
    const next = new Set(picked);
    if (!next.delete(id)) next.add(id);
    onPick?.(next);
  };

  return (
    <div>
      <div className="flex flex-wrap items-center gap-2 mb-3">
        <SearchBox value={query} onChange={setQuery} placeholder="Search in this syllabus" className="basis-full sm:basis-56 sm:flex-1 sm:max-w-md" />
        <FoldAll rows={rows} textClass="" />
        {tools}
        {picked && free.length > 1 && (
          <button type="button" onClick={() => onPick?.(new Set(all ? [] : free))} className="ml-auto px-1 py-2 text-xs font-bold text-brand-blue hover:underline">{all ? "Clear all" : "Choose all"}</button>
        )}
      </div>
      {searching && !shown.roots.length && <p className="text-sm text-gray-500 text-center py-12">Nothing found for "{query.trim()}" in this syllabus.</p>}
      <div className="space-y-2">
        {shown.roots.map((root) => {
          const open = rows.list.open.has(root._id);
          const count = sizes.get(root._id) || 0;
          const mine = owned?.has(root._id);
          const box = picked && !locked?.has(root._id);
          const on = Boolean(box && picked.has(root._id));
          return (
            <div key={root._id} id={elementId(root._id)} className={`border rounded-2xl bg-white overflow-hidden transition ${focus === root._id ? "border-brand-orange" : on ? "border-brand-blue/50" : "border-gray-200"}`}>
              <div className={on ? "bg-blue-50/50" : "bg-slate-50"}>
                <div className="flex items-center gap-1 pl-1.5 pr-2 py-2.5">
                  {box ? (
                    <button type="button" role="checkbox" aria-checked={on} aria-label={`Choose ${root.title}`} onClick={() => choose(root._id)} className="w-9 h-9 flex items-center justify-center shrink-0"><CheckMark on={on} /></button>
                  ) : mine ? <span className="w-9 h-9 flex items-center justify-center text-green-500 shrink-0"><Check size={18} strokeWidth={3} /></span>
                    : <span className="w-2 shrink-0" />}
                  <button type="button" onClick={() => (count ? rows.list.toggle(root._id) : box && choose(root._id))} className="flex-1 min-w-0 flex items-center gap-3 text-left">
                    <AppIcon look={subjectLook(root.title)} className="w-10 shadow-md!" />
                    <span className="min-w-0">
                      <span className="block text-[15px] font-bold text-gray-800 leading-snug wrap-break-word">{root.title}</span>
                      <span className="block text-xs text-gray-400 font-medium">{[count > 0 && plural(count, "topic"), mine && "Already added"].filter(Boolean).join(" · ")}</span>
                    </span>
                  </button>
                  <AskButton node={root} look={look} />
                  {count > 0 && <Chevron open={open} onClick={() => rows.list.toggle(root._id)} title={root.title} />}
                </div>
                {!open && count > 0 && (
                  <p onClick={() => rows.list.toggle(root._id)} className={`${box || mine ? "pl-11.5 sm:pl-24.5" : "pl-4.5 sm:pl-17.5"} pr-4 pb-3.5 -mt-0.5 text-xs text-gray-500 leading-relaxed cursor-pointer`}>
                    <span className="line-clamp-2">{listed(glance(root.children).map((topic) => topic.title))}</span>
                  </p>
                )}
              </div>
              {asked === root._id && about?.(root)}
              {open && root.children.length > 0 && <div className="border-t border-gray-100">{root.children.map((child) => <Row key={child._id} node={child} depth={0} look={look} />)}</div>}
            </div>
          );
        })}
      </div>
    </div>
  );
};
