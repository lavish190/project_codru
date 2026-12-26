// The rows every syllabus tree is made of. TopicList is the read-only version (library
// previews, shared links, imports); the tracker and the builder add their own buttons to TopicRow.
import { useMemo, useState, type ReactNode } from "react";
import { ChevronDown, ChevronRight } from "lucide-react";
import { inside, plural, type TopicNode } from "./tree";
import { CheckMark } from "./ui";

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

export const TopicRow = ({ depth, chevron, before, children, after, className = "" }: {
  depth: number; chevron?: ReactNode; before?: ReactNode; children: ReactNode; after?: ReactNode; className?: string;
}) => (
  <div className={`flex items-start gap-1 min-h-11 py-1.5 pr-2 sm:pr-3 border-b border-gray-100 last:border-b-0 group ${className}`} style={indent(depth)}>
    <span className="w-8 shrink-0 flex justify-center">{chevron}</span>
    {before}
    <div className="flex-1 min-w-0 self-center py-1 text-sm leading-snug wrap-break-word">{children}</div>
    {after}
  </div>
);

const Row = ({ node, depth, list }: { node: TopicNode; depth: number; list: ReturnType<typeof useOpen> }) => {
  const open = list.open.has(node._id);
  const parent = node.children.length > 0;
  return (
    <>
      <TopicRow depth={depth} chevron={parent && <Chevron open={open} onClick={() => list.toggle(node._id)} title={node.title} />}>
        <span
          onClick={parent ? () => list.toggle(node._id) : undefined}
          className={parent ? "font-bold text-gray-700 cursor-pointer" : "font-medium text-gray-600"}
        >
          {node.title}
        </span>
      </TopicRow>
      {open && node.children.map((child) => <Row key={child._id} node={child} depth={depth + 1} list={list} />)}
    </>
  );
};

/** Subjects as cards that open. With `picked`, each subject also has a box to choose it. */
export const TopicList = ({ roots, picked, onPick }: {
  roots: TopicNode[]; picked?: Set<string>; onPick?: (next: Set<string>) => void;
}) => {
  const list = useOpen(roots.length === 1 ? [roots[0]._id] : []);
  const sizes = useMemo(() => new Map(roots.map((r) => [r._id, inside(r).length])), [roots]);
  const choose = (id: string) => {
    if (!picked || !onPick) return;
    const next = new Set(picked);
    if (!next.delete(id)) next.add(id);
    onPick(next);
  };
  return (
    <div className="space-y-2">
      {roots.map((root) => {
        const open = list.open.has(root._id);
        const count = sizes.get(root._id) || 0;
        const on = picked?.has(root._id);
        return (
          <div key={root._id} className={`border rounded-2xl bg-white overflow-hidden transition ${on ? "border-brand-blue/50" : "border-gray-200"}`}>
            <div className={`flex items-center gap-2 pl-3 pr-2 py-2 ${on ? "bg-blue-50/50" : "bg-slate-50"}`}>
              {picked ? (
                <button type="button" role="checkbox" aria-checked={on} onClick={() => choose(root._id)} className="flex items-center gap-3 flex-1 min-w-0 text-left py-1">
                  <CheckMark on={Boolean(on)} />
                  <SubjectName root={root} count={count} />
                </button>
              ) : (
                <button type="button" onClick={() => count && list.toggle(root._id)} className="flex-1 min-w-0 text-left py-1 pl-1"><SubjectName root={root} count={count} /></button>
              )}
              {count > 0 && <Chevron open={open} onClick={() => list.toggle(root._id)} title={root.title} />}
            </div>
            {open && count > 0 && <div className="border-t border-gray-100">{root.children.map((child) => <Row key={child._id} node={child} depth={0} list={list} />)}</div>}
          </div>
        );
      })}
    </div>
  );
};

const SubjectName = ({ root, count }: { root: TopicNode; count: number }) => (
  <span className="min-w-0 block">
    <span className="block text-sm font-bold text-gray-800 leading-snug wrap-break-word">{root.title}</span>
    {count > 0 && <span className="block text-[11px] text-gray-400 font-medium">{plural(count, "topic")}</span>}
  </span>
);
