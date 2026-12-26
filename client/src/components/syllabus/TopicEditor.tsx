// The builder's topic tree: add (also a whole pasted list), rename, move, remove, put back.
// The same editor changes a person's syllabus and, for admins, one in the library: `api` decides.
import { memo, useEffect, useMemo, useRef, useState, type ReactNode, type RefObject } from "react";
import { ArrowDown, ArrowUp, ChevronsDownUp, ChevronsUpDown, MoreHorizontal, Pencil, Plus, Trash2, Undo2 } from "lucide-react";
import type { Outline, RemovedTopic, Topic, TopicApi } from "./api";
import { readList } from "./readFiles";
import type { Notify } from "./SyllabusActions";
import { Chevron, indent, TopicRow, useOpen } from "./TopicList";
import { filterTree, inside, matcher, plural, toTree, type TopicNode } from "./tree";
import { buttonSecondary, buttonSmall, ConfirmDialog, Dialog, ErrorText, inputClass, SearchBox, Spinner } from "./ui";

interface Content { topics: Topic[]; removed: RemovedTopic[] }
interface Actions {
  toggle: (id: string) => void; add: (id: string) => void; rename: (id: string) => void;
  move: (id: string, by: 1 | -1) => void; remove: (id: string) => void; more: (id: string) => void;
}

// The same topics with the children of one parent in a new order
const reordered = (topics: Topic[], parentId: string | null, ids: string[]): Topic[] => {
  const place = new Map(ids.map((id, i) => [id, i]));
  const children = new Map<string | null, Topic[]>();
  topics.forEach((t) => {
    if (!children.has(t.parentId)) children.set(t.parentId, []);
    children.get(t.parentId)!.push(t);
  });
  children.get(parentId)?.sort((a, b) => (place.get(a._id) ?? 0) - (place.get(b._id) ?? 0));
  const flat = (id: string | null): Topic[] => (children.get(id) || []).flatMap((t) => [t, ...flat(t._id)]);
  return flat(null);
};

export const TopicEditor = <T extends Content>({ syllabus, api, canEdit, onChange, reload, notify, library = false, empty }: {
  syllabus: T; api: TopicApi<T>; canEdit: boolean; onChange: (syllabus: T) => void; reload: () => void; notify: Notify;
  library?: boolean; // changes reach everyone who follows this library syllabus
  empty?: ReactNode;
}) => {
  const [query, setQuery] = useState("");
  const [adding, setAdding] = useState<string | null>(null); // the topic to add inside; "" = a subject
  const [renaming, setRenaming] = useState<string | null>(null);
  const [removing, setRemoving] = useState<TopicNode | null>(null);
  const [acting, setActing] = useState<TopicNode | null>(null); // phones: what to do with this topic
  const [showRemoved, setShowRemoved] = useState(false);
  const [saving, setSaving] = useState(false);

  const roots = useMemo(() => toTree(syllabus.topics), [syllabus.topics]);
  const byId = useMemo(() => new Map(roots.flatMap((r) => [r, ...inside(r)]).map((n) => [n._id, n])), [roots]);
  const mixed = useMemo(() => syllabus.topics.some((t) => t.custom) && syllabus.topics.some((t) => !t.custom), [syllabus.topics]);
  const normal = useOpen(roots.length === 1 ? [roots[0]._id] : []);
  const found = useOpen();

  const searching = query.trim().length > 0;
  const shown = useMemo(() => {
    const matches = matcher(query);
    return searching ? filterTree(roots, (n) => matches(n.title), true) : { roots, open: new Set<string>() };
  }, [roots, query, searching]);
  useEffect(() => {
    found.setAll([], false);
    found.show(...shown.open);
  }, [query]);
  const list = searching ? found : normal;
  const parents = useMemo(() => shown.roots.flatMap((r) => [r, ...inside(r)]).filter((n) => n.children.length), [shown]);
  const allOpen = parents.length > 0 && parents.every((n) => list.open.has(n._id));

  // Changes are sent one after another. While more are waiting, the screen keeps what the
  // person did last instead of jumping back to an older answer from the server.
  const queue = useRef<Promise<unknown>>(Promise.resolve());
  const waiting = useRef(0);
  const run = async <R extends { syllabus: T }>(task: () => Promise<R>): Promise<R> => {
    waiting.current += 1;
    setSaving(true);
    const answer = queue.current.then(task);
    queue.current = answer.catch(() => {});
    try {
      const result = await answer;
      if (waiting.current === 1) onChange(result.syllabus);
      return result;
    } catch (err) {
      if (waiting.current === 1) reload();
      throw err;
    } finally {
      waiting.current -= 1;
      if (!waiting.current) setSaving(false);
    }
  };
  const tell = (err: unknown) => notify((err as Error).message, "error");

  const add = async (parentId: string, topics: (string | Outline)[]) => {
    if (parentId) list.show(parentId);
    const { counts } = await run(() => api.addTopics(topics, parentId || null));
    if (!counts.added && !counts.restored) notify("That topic is already there.", "error");
  };

  const siblingsOf = (node: TopicNode) => (node.parentId ? byId.get(node.parentId)!.children : roots);
  const move = (id: string, by: 1 | -1) => {
    const node = byId.get(id);
    if (!node) return;
    const siblings = siblingsOf(node).map((n) => n._id);
    const at = siblings.indexOf(id);
    if (at + by < 0 || at + by >= siblings.length) return;
    [siblings[at], siblings[at + by]] = [siblings[at + by], siblings[at]];
    onChange({ ...syllabus, topics: reordered(syllabus.topics, node.parentId, siblings) });
    run(() => api.reorder(node.parentId, siblings)).catch(tell);
  };

  const act = useRef<Actions>(null!);
  act.current = {
    toggle: list.toggle,
    add: (id) => { list.show(id); setRenaming(null); setAdding(id); },
    rename: (id) => { setAdding(null); setRenaming(id); },
    move,
    remove: (id) => setRemoving(byId.get(id) || null),
    more: (id) => setActing(byId.get(id) || null),
  };

  const rows: ReactNode[] = [];
  const draw = (nodes: TopicNode[], depth: number) => nodes.forEach((node, i) => {
    const open = list.open.has(node._id);
    if (renaming === node._id) {
      rows.push(
        <LineInput
          key={`rename-${node._id}`} depth={depth} start={node.title} label={`New name for ${node.title}`} action="Save"
          onSave={async (title) => { setRenaming(null); if (title !== node.title) await run(() => api.renameTopic(node._id, title)).catch(tell); }}
          onClose={() => setRenaming(null)}
        />,
      );
    } else {
      rows.push(
        <Row
          key={node._id} id={node._id} title={node.title} libraryTitle={node.libraryTitle} custom={mixed && Boolean(node.custom)} depth={depth}
          open={open} kids={open ? 0 : inside(node).length} parent={node.children.length > 0} canEdit={canEdit}
          first={searching || i === 0} last={searching || i === nodes.length - 1} act={act}
        />,
      );
    }
    if (open) draw(node.children, depth + 1);
    if (adding === node._id) {
      rows.push(
        <LineInput
          key={`add-${node._id}`} depth={depth + 1} label={`Add a topic in ${node.title}`} action="Add" stay count={node.children.length}
          onSave={(title) => add(node._id, [title])} onPasteList={(topics) => add(node._id, topics)} onError={tell} onClose={() => setAdding(null)}
        />,
      );
    }
  });
  draw(shown.roots, 0);

  return (
    <div>
      {roots.length > 0 && (
        <div className="sticky top-0 z-20 bg-white py-3 flex items-center gap-2">
          <SearchBox value={query} onChange={setQuery} className="flex-1 max-w-md" />
          {parents.length > 0 && (
            <button type="button" onClick={() => list.setAll(shown.roots, !allOpen)} title={allOpen ? "Close all" : "Open all"} aria-label={allOpen ? "Close all" : "Open all"} className={`${buttonSmall} px-3! py-2.5! shrink-0`}>
              {allOpen ? <ChevronsDownUp size={15} /> : <ChevronsUpDown size={15} />}<span className="hidden sm:inline">{allOpen ? "Close all" : "Open all"}</span>
            </button>
          )}
          {canEdit && syllabus.removed.length > 0 && (
            <button type="button" onClick={() => setShowRemoved(true)} title="Topics you removed" className={`${buttonSmall} px-3! py-2.5! shrink-0`}><Undo2 size={15} />{syllabus.removed.length}<span className="hidden sm:inline">removed</span></button>
          )}
          {saving && <span role="status" className="text-xs font-bold text-gray-400 inline-flex items-center gap-1.5 shrink-0"><Spinner size={13} /><span className="hidden sm:inline">Saving</span></span>}
        </div>
      )}

      {roots.length === 0 && empty}
      {searching && !shown.roots.length && <p className="text-sm text-gray-500 text-center py-14">Nothing here matches "{query.trim()}".</p>}

      {(rows.length > 0 || canEdit) && (
        <div className="border border-gray-200 rounded-2xl bg-white">
          {rows}
          {canEdit && !searching && (
            adding === "" || !roots.length ? (
              <LineInput
                depth={0} label="Add a subject" action="Add" stay count={roots.length} onSave={(title) => add("", [title])} onPasteList={(topics) => add("", topics)} onError={tell}
                onClose={roots.length ? () => setAdding(null) : undefined}
              />
            ) : (
              <button type="button" onClick={() => { setRenaming(null); setAdding(""); }} className="w-full flex items-center justify-center gap-2 py-3.5 text-sm font-bold text-brand-blue hover:bg-blue-50/60 rounded-b-2xl transition">
                <Plus size={16} strokeWidth={3} /> Add a subject
              </button>
            )
          )}
        </div>
      )}
      {canEdit && !searching && <p className="mt-3 text-xs text-gray-400">Press Enter after each topic to keep adding. You can also paste a whole list.</p>}

      {acting && (
        <TopicSheet
          node={acting} position={siblingsOf(acting).indexOf(acting)} siblings={siblingsOf(acting).length}
          searching={searching} act={act} onClose={() => setActing(null)}
        />
      )}
      {removing && (
        <ConfirmDialog
          title="Remove this topic?" action="Remove" danger icon={<Trash2 />} onClose={() => setRemoving(null)}
          text={<>
            <b className="wrap-break-word">{removing.title}</b>{removing.children.length > 0 && <> and the {plural(inside(removing).length, "topic")} inside it</>}{" "}
            {library ? "go away for everyone who follows this library syllabus. You can put them back later."
              : removing.custom ? `${removing.children.length ? "go" : "goes"} away for good. This topic was added by hand.`
                : "will be left out of this syllabus only. You can put it back later."}
          </>}
          onConfirm={() => run(() => api.removeTopic(removing._id))}
        />
      )}
      {showRemoved && (
        <RemovedDialog
          removed={syllabus.removed} onClose={() => setShowRemoved(false)}
          onRestore={async (ids) => { const { restored } = await run(() => api.restore(ids)); notify(`${plural(restored, "topic")} put back.`); }}
        />
      )}
    </div>
  );
};

// ==========================================
// ONE TOPIC
// ==========================================
interface RowProps {
  id: string; title: string; libraryTitle?: string; custom: boolean; depth: number; open: boolean; parent: boolean; kids: number;
  canEdit: boolean; first: boolean; last: boolean; act: RefObject<Actions>;
}

const Row = memo(({ id, title, libraryTitle, custom, depth, open, parent, kids, canEdit, first, last, act }: RowProps) => (
  <TopicRow
    depth={depth} className={depth === 0 ? "bg-slate-50/70 first:rounded-t-2xl" : ""}
    chevron={parent && <Chevron open={open} onClick={() => act.current!.toggle(id)} title={title} />}
    after={canEdit && (
      <>
        <span className="hidden pointer-fine:flex items-center opacity-0 group-hover:opacity-100 focus-within:opacity-100 transition-opacity shrink-0">
          <IconButton label="Add a topic inside" icon={<Plus size={16} />} onClick={() => act.current!.add(id)} />
          <IconButton label="Rename" icon={<Pencil size={14} />} onClick={() => act.current!.rename(id)} />
          <IconButton label="Move up" icon={<ArrowUp size={15} />} onClick={() => act.current!.move(id, -1)} disabled={first} />
          <IconButton label="Move down" icon={<ArrowDown size={15} />} onClick={() => act.current!.move(id, 1)} disabled={last} />
          <IconButton label="Remove" icon={<Trash2 size={14} />} onClick={() => act.current!.remove(id)} danger />
        </span>
        <button type="button" onClick={() => act.current!.more(id)} aria-label={`Change ${title}`} className="pointer-fine:hidden w-9 h-9 flex items-center justify-center text-gray-400 active:bg-gray-100 rounded-full shrink-0"><MoreHorizontal size={18} /></button>
      </>
    )}
  >
    <span className="flex items-center flex-wrap gap-x-2 gap-y-1">
      <span
        onClick={parent ? () => act.current!.toggle(id) : undefined} title={libraryTitle ? `In the library: ${libraryTitle}` : undefined}
        className={`min-w-0 ${parent ? "cursor-pointer hover:text-brand-blue" : ""} ${depth === 0 ? "font-bold text-gray-800 text-[15px]" : parent ? "font-bold text-gray-700" : "font-medium text-gray-600"}`}
      >
        {title}
      </span>
      {kids > 0 && <span className="text-[11px] font-bold text-gray-400 tabular-nums">{kids}</span>}
      {custom && <span className="text-[9px] uppercase font-black text-brand-orange bg-orange-50 border border-orange-100 px-1.5 py-0.5 rounded" title="Added to this syllabus only">Custom</span>}
    </span>
  </TopicRow>
));

const IconButton = ({ label, icon, onClick, disabled = false, danger = false }: {
  label: string; icon: ReactNode; onClick: () => void; disabled?: boolean; danger?: boolean;
}) => (
  <button
    type="button" title={label} aria-label={label} onClick={onClick} disabled={disabled}
    className={`w-8 h-8 flex items-center justify-center rounded-lg text-gray-400 transition disabled:opacity-30 ${danger ? "hover:text-red-500 hover:bg-red-50" : "hover:text-brand-blue hover:bg-blue-50"}`}
  >
    {icon}
  </button>
);

// Phones have no room for five buttons in a row: a tap on "…" opens them here
const TopicSheet = ({ node, position, siblings, searching, act, onClose }: {
  node: TopicNode; position: number; siblings: number; searching: boolean; act: RefObject<Actions>; onClose: () => void;
}) => {
  const item = (label: string, icon: ReactNode, onClick: () => void, danger = false) => (
    <button
      type="button" onClick={() => { onClose(); onClick(); }}
      className={`w-full flex items-center gap-4 px-3 py-3.5 rounded-xl text-left text-base font-bold ${danger ? "text-red-500 active:bg-red-50" : "text-gray-700 active:bg-gray-100"}`}
    >
      {icon}{label}
    </button>
  );
  return (
    <Dialog title={node.title} size="sm" onClose={onClose}>
      <div className="-mx-2 -my-2">
        {item("Add a topic inside", <Plus size={19} />, () => act.current!.add(node._id))}
        {item("Rename", <Pencil size={18} />, () => act.current!.rename(node._id))}
        {position > 0 && !searching && item("Move up", <ArrowUp size={19} />, () => act.current!.move(node._id, -1))}
        {position < siblings - 1 && !searching && item("Move down", <ArrowDown size={19} />, () => act.current!.move(node._id, 1))}
        {item("Remove", <Trash2 size={18} />, () => act.current!.remove(node._id), true)}
      </div>
    </Dialog>
  );
};

// ==========================================
// TYPING A NAME
// ==========================================
const LineInput = ({ depth, start = "", label, action, stay = false, count = 0, onSave, onPasteList, onError, onClose }: {
  depth: number; start?: string; label: string; action: string;
  stay?: boolean; // keeps the box open for the next topic
  count?: number; // topics above the box: it stays in view as the list grows
  onSave: (title: string) => Promise<unknown>; onPasteList?: (topics: Outline[]) => Promise<unknown>; onError?: (err: unknown) => void; onClose?: () => void;
}) => {
  const [value, setValue] = useState(start);
  const box = useRef<HTMLInputElement>(null);
  useEffect(() => { box.current?.scrollIntoView({ block: "center", behavior: "smooth" }); }, [count]);

  const save = async () => {
    const title = value.replace(/\s+/g, " ").trim();
    if (!title) return onClose?.();
    if (stay) setValue("");
    try {
      await onSave(title);
    } catch (err) {
      setValue((now) => now || title); // nothing typed is lost
      onError?.(err);
    }
  };

  return (
    <div className="flex items-center gap-1.5 py-2 pr-2 border-b border-gray-100 last:border-b-0" style={indent(depth)}>
      <span className="w-6 shrink-0" />
      <input
        ref={box} autoFocus value={value} maxLength={300} aria-label={label} placeholder={start ? undefined : label} enterKeyHint={stay ? "next" : "done"}
        onChange={(e) => setValue(e.target.value)} onFocus={(e) => start && e.target.select()}
        onKeyDown={(e) => {
          if (e.key === "Enter") { e.preventDefault(); save(); }
          if (e.key === "Escape") onClose?.();
        }}
        onPaste={(e) => {
          const text = e.clipboardData.getData("text/plain");
          if (!onPasteList || !/\n\s*\S/.test(text.trim())) return;
          e.preventDefault();
          onPasteList(readList(text)).catch((err) => onError?.(err));
        }}
        className={`${inputClass} flex-1 min-w-0 py-2!`}
      />
      <button type="button" onClick={() => { save(); box.current?.focus(); }} disabled={!value.trim()} className="px-4 py-2 rounded-xl bg-brand-blue text-white text-sm font-bold hover:bg-blue-700 transition disabled:opacity-40 shrink-0">{action}</button>
      {onClose && <button type="button" onClick={onClose} className="px-2 py-2 rounded-xl text-sm font-bold text-gray-500 hover:text-gray-800 shrink-0">{stay ? "Done" : "Cancel"}</button>}
    </div>
  );
};

// ==========================================
// TOPICS THAT WERE REMOVED
// ==========================================
const RemovedDialog = ({ removed, onRestore, onClose }: { removed: RemovedTopic[]; onRestore: (ids?: string[]) => Promise<void>; onClose: () => void }) => {
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const restore = async (key: string, ids?: string[]) => {
    setBusy(key);
    setError("");
    try {
      await onRestore(ids);
      if (!ids || removed.length === 1) onClose();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy("");
    }
  };
  return (
    <Dialog
      title="Removed topics" subtitle="Put back what you need again" icon={<Undo2 />} onClose={onClose} busy={Boolean(busy)}
      footer={removed.length > 1 && <button type="button" onClick={() => restore("all")} disabled={Boolean(busy)} className={buttonSecondary}>{busy === "all" && <Spinner />}Put all back</button>}
    >
      <div className="divide-y divide-gray-100 -my-2">
        {removed.map((topic) => (
          <div key={topic._id} className="flex items-center gap-3 py-2.5">
            <span className="flex-1 min-w-0">
              <span className="block text-sm font-bold text-gray-800 wrap-break-word">{topic.title}</span>
              {topic.path && <span className="block text-xs text-gray-400 wrap-break-word">{topic.path}</span>}
            </span>
            <button type="button" onClick={() => restore(topic._id, [topic._id])} disabled={Boolean(busy)} className={buttonSmall}>{busy === topic._id ? <Spinner size={13} /> : <Undo2 size={14} />} Put back</button>
          </div>
        ))}
      </div>
      {error && <ErrorText>{error}</ErrorText>}
    </Dialog>
  );
};
