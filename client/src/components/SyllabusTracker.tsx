import { memo, useEffect, useMemo, useRef, useState, type RefObject } from "react";
import { useNavigate } from "react-router-dom";
import {
  BookOpen, CheckCircle, ChevronsDownUp, ChevronsUpDown, Circle, Clock, HelpCircle, ListChecks, PenLine, Plus, RefreshCw,
} from "lucide-react";
import type { UserData } from "../App";
import { wheelScrollX } from "../utils/wheelScrollX";
import EmptyState from "./EmptyState";
import Muialert from "./Muialert";
import PageHeader, { headerButtonPrimary } from "./PageHeader";
import { AddSyllabus } from "./syllabus/AddSyllabus";
import { myUsername, syllabusApi, type Syllabus } from "./syllabus/api";
import { ClassInsights } from "./syllabus/ClassInsights";
import { SyllabusActions, type Notify, type Staff } from "./syllabus/SyllabusActions";
import { Chevron, TopicRow, useOpen } from "./syllabus/TopicList";
import { branchStats, filterTree, firstName, inside, matcher, plural, statsOf, syllabusStats, tickChanges, toTree, type TopicNode } from "./syllabus/tree";
import { buttonPrimary, buttonSecondary, buttonSmall, Chip, ConfirmDialog, Loading, Offer, ProgressBar, ProgressRing, SearchBox } from "./syllabus/ui";
import { lastOpened, rememberOpened, useSyllabuses } from "./syllabus/useSyllabuses";

// The Syllabus Tracker, for everyone: students, teachers, parents and the team all keep their own
// syllabuses here. A teacher with nobody chosen sees Class Insights; with a student chosen, that
// student's syllabuses. A parent can open their linked child's. Topics are changed in the
// builder (SyllabusExplorer.tsx).

interface SyllabusTrackerProps {
  userData: UserData;
  selectedStudentUsername: string | null; // the student or child to show; null = nobody chosen
  onSelectStudent: (username: string | null) => void;
}

const SyllabusTracker = ({ userData, selectedStudentUsername, onSelectStudent }: SyllabusTrackerProps) => {
  const staff: Staff = { teacher: userData.Role === "Teacher" && userData.isVerifiedStaff, admin: userData.isAdmin };
  if (staff.teacher && !selectedStudentUsername) return <ClassInsights onOpenStudent={onSelectStudent} />;
  const username = selectedStudentUsername || myUsername();
  return <Tracker key={username} username={username} staff={staff} />;
};

export default SyllabusTracker;

// ==========================================
// ONE PERSON'S SYLLABUSES
// ==========================================
type Filter = "all" | "todo" | "done" | "doubts";

export const formatWhen = (date: string) =>
  new Date(date).toLocaleString(undefined, { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" });

const Tracker = ({ username, staff }: { username: string; staff: Staff }) => {
  const navigate = useNavigate();
  const [alert, setAlert] = useState<{ message: string; kind: "success" | "error" } | null>(null);
  const notify: Notify = (message, kind = "success") => setAlert({ message, kind });
  const { data, error, loading, reload, setMarks, put, patch, drop } = useSyllabuses(username, (message) => notify(message, "error"));
  const [activeId, setActiveId] = useState(() => lastOpened(username));
  const [adding, setAdding] = useState<"library" | "own" | null>(null);

  const list = data?.syllabuses || [];
  const active = list.find((s) => s._id === activeId) || list[0];
  const self = username === myUsername();
  const who = data ? firstName(data.owner.name) : "";

  const choose = (id: string) => {
    setActiveId(id);
    rememberOpened(username, id);
  };
  const builderPath = (id?: string) => `/edit-syllabus${self ? "" : `/${encodeURIComponent(username)}`}${id ? `?syllabus=${id}` : ""}`;

  const added = async (id: string, message: string) => {
    await reload();
    choose(id);
    if (message) notify(message);
  };

  return (
    <div>
      <PageHeader
        icon={<ListChecks />}
        title={self ? "Syllabus Tracker" : who ? `${who}'s syllabus` : "Syllabus"}
        subtitle={self ? "Learning never stops" : data?.access.solve ? `Only ${who} can tick topics` : "Progress and doubts"}
        actions={data?.access.edit && (
          <button type="button" onClick={() => setAdding("library")} className={headerButtonPrimary}><Plus size={16} /> {self ? "Add syllabus" : "Give a syllabus"}</button>
        )}
      />

      {!data ? (
        error ? (
          <EmptyState icon={<RefreshCw />} title="Couldn't load the syllabus" text={error} action={<button type="button" onClick={reload} className={buttonPrimary}>Try again</button>} />
        ) : <Loading />
      ) : !active ? (
        <EmptyState
          icon={<BookOpen />}
          title={self ? "What do you want to learn?" : `${who} has no syllabus yet`}
          text={self ? "Add a class, board or exam from the library, or make your own. Then tick topics as you finish them."
            : data.access.edit ? "Give one from the library, or one you made." : `It shows here once ${who} or the teacher adds one.`}
          action={data.access.edit && (
            <div className="flex flex-wrap justify-center gap-2">
              <button type="button" onClick={() => setAdding("library")} className={buttonPrimary}><BookOpen size={16} /> Browse the library</button>
              <button type="button" onClick={() => setAdding("own")} className={buttonSecondary}><PenLine size={16} /> {self ? "Make my own" : "Make a new one"}</button>
            </div>
          )}
        />
      ) : (
        <>
          <div ref={wheelScrollX} className="flex items-center gap-2 overflow-x-auto overscroll-x-contain scrollbar-hide -mx-4 px-4 md:-mx-6 md:px-6 pb-1 mb-4">
            {list.map((s) => (
              <button
                key={s._id} type="button" onClick={() => choose(s._id)} aria-pressed={s._id === active._id}
                className={`flex items-center gap-2 px-4 py-2.5 rounded-full border text-sm font-bold whitespace-nowrap shrink-0 transition ${
                  s._id === active._id ? "bg-brand-blue border-brand-blue text-white shadow-md shadow-brand-blue/20" : "bg-white border-gray-200 text-gray-600 hover:border-brand-blue"}`}
              >
                <BookOpen size={14} />{s.name}
                <span className={`text-xs tabular-nums ${s._id === active._id ? "text-blue-100" : "text-gray-400"}`}>{syllabusStats(s).percent}%</span>
              </button>
            ))}
          </div>

          <OneSyllabus
            key={active._id} syllabus={active} canTick={data.access.tick} canSolve={data.access.solve && !self} student={who}
            onMark={(marks) => setMarks(active, marks)}
            onSolved={(id) => patch(active._id, { topics: active.topics.map((t) => (t._id === id ? { ...t, doubt: false } : t)) })}
            notify={notify} onEdit={data.access.edit ? () => navigate(builderPath(active._id)) : undefined}
            actions={(
              <SyllabusActions
                syllabus={active} owner={data.owner} access={data.access} staff={staff} put={put} patch={patch} drop={drop} notify={notify}
                onClearTicks={() => setMarks(active, new Map(active.topics.filter((t) => t.done).map((t) => [t._id, { done: false }])))}
              >
                {data.access.edit && (
                  <button type="button" onClick={() => navigate(builderPath(active._id))} className={`${buttonSmall} bg-brand-blue! border-brand-blue! text-white! hover:bg-blue-700!`}><PenLine size={15} />Edit topics</button>
                )}
              </SyllabusActions>
            )}
          />
        </>
      )}

      {adding && data && (
        <AddSyllabus person={data.owner} mine={list} start={adding === "own" ? "own" : undefined} onDone={added} onClose={() => setAdding(null)} />
      )}
      {error && data && !loading && <p className="mt-4 text-xs text-center text-gray-400">Showing what was loaded before. {error}</p>}
      {alert && <Muialert message={alert.message} severity={alert.kind} onClose={() => setAlert(null)} />}
    </div>
  );
};

// ==========================================
// PROGRESS, SEARCH AND TOPICS
// ==========================================
interface Actions { toggle: (id: string) => void; branch: (id: string) => void; tick: (id: string) => void; doubt: (id: string) => void }

const OneSyllabus = ({ syllabus, canTick, canSolve, student, onMark, onSolved, notify, onEdit, actions }: {
  syllabus: Syllabus; canTick: boolean; canSolve: boolean; student: string;
  onMark: (marks: Map<string, { done?: boolean; doubt?: boolean }>) => void; onSolved: (id: string) => void;
  notify: Notify; onEdit?: () => void; actions: React.ReactNode;
}) => {
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<Filter>("all");
  const [offer, setOffer] = useState<{ title: string; done: boolean; ids: string[] } | null>(null);
  const [solving, setSolving] = useState<TopicNode | null>(null);
  // Topics changed under a filter stay on screen until the filter changes, so nothing jumps away
  const [touched, setTouched] = useState(new Set<string>());

  const roots = useMemo(() => toTree(syllabus.topics), [syllabus.topics]);
  const stats = useMemo(() => statsOf(syllabus.topics), [syllabus.topics]);
  const mixed = useMemo(() => syllabus.topics.some((t) => !t.custom), [syllabus.topics]);
  const normal = useOpen(roots.length === 1 ? [roots[0]._id] : []);
  const found = useOpen();

  const searching = query.trim().length > 0;
  const filtering = searching || filter !== "all";
  const shown = useMemo(() => {
    let result = { roots, open: new Set<string>() };
    if (filter !== "all") {
      result = filterTree(roots, (n) => touched.has(n._id) || (filter === "todo" ? !n.done : filter === "done" ? Boolean(n.done) : Boolean(n.doubt)));
    }
    if (searching) {
      const matches = matcher(query);
      result = filterTree(result.roots, (n) => matches(n.title), true);
    }
    return result;
  }, [roots, filter, query, searching, touched]);

  // A new search or filter opens every branch that has a match
  useEffect(() => {
    found.setAll([], false);
    found.show(...shown.open);
  }, [filter, query]);
  const list = filtering ? found : normal;
  const parents = useMemo(() => shown.roots.flatMap((r) => [r, ...inside(r)]).filter((n) => n.children.length), [shown]);
  const allOpen = parents.length > 0 && parents.every((n) => list.open.has(n._id));

  const byId = useMemo(() => new Map(roots.flatMap((r) => [r, ...inside(r)]).map((n) => [n._id, n])), [roots]);
  const change = (marks: Map<string, { done?: boolean; doubt?: boolean }>) => {
    if (filter !== "all") setTouched((now) => new Set([...now, ...marks.keys()]));
    onMark(marks);
  };

  const act = useRef<Actions>(null!);
  act.current = {
    toggle: list.toggle,
    branch: (id) => {
      const node = shown.roots.flatMap((r) => [r, ...inside(r)]).find((n) => n._id === id);
      if (node) list.setBranch(node, !inside(node).filter((n) => n.children.length).every((n) => list.open.has(n._id)) || !list.open.has(id));
    },
    tick: (id) => {
      const node = byId.get(id);
      if (!node || !canTick) return;
      const done = !node.done;
      change(new Map([...tickChanges(roots, id, done)].map(([topicId, value]) => [topicId, { done: value }])));
      const rest = inside(node).filter((n) => Boolean(n.done) !== done).map((n) => n._id);
      setOffer(rest.length ? { title: node.title, done, ids: rest } : null);
    },
    doubt: (id) => {
      const node = byId.get(id);
      if (!node) return;
      if (canTick) change(new Map([[id, { doubt: !node.doubt }]]));
      else if (canSolve && node.doubt) setSolving(node);
    },
  };

  const filters: { id: Filter; label: string; count?: number }[] = [
    { id: "all", label: "All" },
    { id: "todo", label: "To do", count: stats.total - stats.done },
    { id: "done", label: "Done", count: stats.done },
    { id: "doubts", label: "Doubts", count: stats.doubts },
  ];
  const chooseFilter = (id: Filter) => {
    setTouched(new Set());
    setFilter(id === filter ? "all" : id);
  };

  return (
    <>
      <section className="rounded-3xl border border-gray-100 bg-slate-50 p-4 md:p-5 mb-5">
        <div className="flex items-center gap-4 md:gap-5">
          <ProgressRing percent={stats.percent} size={84} stroke={9} textClass="text-lg" />
          <div className="min-w-0 flex-1">
            <h3 className="font-display text-lg md:text-2xl font-bold text-gray-900 leading-tight wrap-break-word">{syllabus.name}</h3>
            <p className="text-sm font-medium text-gray-500 mt-1">
              {stats.done.toLocaleString()} of {plural(stats.total, "topic")} done
              {stats.doubts > 0 && <span className="text-red-500 font-bold"> · {plural(stats.doubts, "doubt")}</span>}
            </p>
            <p className="flex flex-wrap gap-x-3 gap-y-1 text-xs text-gray-400 mt-1.5">
              {syllabus.lastActivity && <span className="inline-flex items-center gap-1"><Clock size={12} /> {formatWhen(syllabus.lastActivity)}</span>}
              {syllabus.givenBy && <span>Given by {syllabus.givenBy}</span>}
              {syllabus.copiedFrom && <span>Copied from {syllabus.copiedFrom}</span>}
            </p>
          </div>
        </div>
        <div className="mt-4">{actions}</div>
      </section>

      {!roots.length ? (
        <EmptyState
          icon={<PenLine />} title="No topics yet" text={onEdit ? "Type them, import an Excel file, or take a photo of the book's contents page." : "Topics show here once they are added."}
          action={onEdit && <button type="button" onClick={onEdit} className={buttonPrimary}><Plus size={16} /> Add topics</button>}
        />
      ) : (
        <>
          <div className="@container sticky -top-4 md:-top-6 z-20 bg-white -mx-4 px-4 md:-mx-6 md:px-6 py-3 mb-2">
            <div className="flex flex-col @2xl:flex-row @2xl:items-center gap-3">
              <SearchBox value={query} onChange={setQuery} className="@2xl:flex-1 @2xl:max-w-md" />
              <div className="flex items-center gap-2 min-w-0 @2xl:ml-auto">
                <div className="flex items-center gap-1.5 overflow-x-auto overscroll-x-contain scrollbar-hide min-w-0">
                  {filters.map((f) => (
                    <Chip key={f.id} active={filter === f.id} onClick={() => chooseFilter(f.id)}>
                      {f.label}{f.count !== undefined && <span className={`tabular-nums ${filter === f.id ? "text-slate-300" : f.id === "doubts" && f.count ? "text-red-500" : "text-gray-400"}`}>{f.count}</span>}
                    </Chip>
                  ))}
                </div>
                {parents.length > 0 && (
                  <button type="button" onClick={() => list.setAll(shown.roots, !allOpen)} title={allOpen ? "Close all" : "Open all"} aria-label={allOpen ? "Close all" : "Open all"} className={`${buttonSmall} px-2.5! lg:px-3.5! shrink-0 ml-auto`}>
                    {allOpen ? <ChevronsDownUp size={15} /> : <ChevronsUpDown size={15} />}<span className="hidden lg:inline">{allOpen ? "Close all" : "Open all"}</span>
                  </button>
                )}
              </div>
            </div>
          </div>

          {!shown.roots.length ? (
            <p className="text-sm text-gray-500 text-center py-14">
              {searching ? `Nothing found for "${query.trim()}".` : filter === "doubts" ? "No doubts right now." : filter === "done" ? "Nothing ticked yet." : "Everything is done!"}
            </p>
          ) : shown.roots.map((subject) => (
            <SubjectCard key={subject._id} subject={subject} whole={byId.get(subject._id) || subject} open={list.open} act={act} canTick={canTick} canSolve={canSolve} mixed={mixed} />
          ))}
        </>
      )}

      {offer && (
        <Offer
          key={offer.ids[0] + offer.done}
          text={<>{offer.done ? "Tick" : "Clear"} the {plural(offer.ids.length, "topic")} inside <b>{offer.title}</b> too?</>}
          action="Yes" onClose={() => setOffer(null)}
          onYes={() => change(new Map(offer.ids.map((id) => [id, { done: offer.done }])))}
        />
      )}
      {solving && (
        <ConfirmDialog
          title="Doubt solved?" action="Mark solved" icon={<HelpCircle />} onClose={() => setSolving(null)}
          text={<>The doubt in <b>{solving.title}</b> is cleared, and {student} gets a message.</>}
          onConfirm={async () => {
            await syllabusApi.solve([{ syllabusId: syllabus._id, topicId: solving._id }]);
            onSolved(solving._id);
            notify("Doubt marked as solved.");
          }}
        />
      )}
    </>
  );
};

// ==========================================
// A SUBJECT AND ITS TOPICS
// ==========================================
interface RowProps {
  id: string; title: string; done: boolean; doubt: boolean; custom: boolean; depth: number;
  open: boolean; parent: boolean; nested: boolean; allInside: boolean; kidsDone: number; kids: number;
  canTick: boolean; canSolve: boolean; act: RefObject<Actions>;
}

const Tick = ({ done, canTick, title, onClick, size }: { done: boolean; canTick: boolean; title: string; onClick: () => void; size: number }) => {
  const icon = done ? <CheckCircle className="text-green-500" size={size} /> : <Circle className="text-gray-300" size={size} />;
  if (!canTick) return <span role="img" aria-label={done ? "Done" : "Not done"} className="w-8 h-8 flex items-center justify-center shrink-0">{icon}</span>;
  return (
    <button type="button" role="checkbox" aria-checked={done} aria-label={title} onClick={onClick} className="w-8 h-8 flex items-center justify-center shrink-0 rounded-full hover:bg-green-50 active:scale-90 transition">
      {icon}
    </button>
  );
};

const Doubt = ({ on, canTick, canSolve, title, onClick, size = 17 }: { on: boolean; canTick: boolean; canSolve: boolean; title: string; onClick: () => void; size?: number }) => {
  if (!canTick && !on) return null;
  const label = canTick ? (on ? "Doubt solved" : "I have a doubt") : canSolve ? "Mark this doubt as solved" : "Has a doubt here";
  const look = on ? "bg-red-100 text-red-500" : "text-gray-300 hover:text-red-400 hover:bg-red-50";
  if (!canTick && !canSolve) return <span title={label} className={`w-8 h-8 rounded-lg flex items-center justify-center shrink-0 ${look}`}><HelpCircle size={size} /></span>;
  return (
    <button type="button" aria-pressed={on} aria-label={`${label}: ${title}`} title={label} onClick={onClick} className={`w-8 h-8 rounded-lg flex items-center justify-center shrink-0 active:scale-90 transition ${look}`}>
      <HelpCircle size={size} />
    </button>
  );
};

const CustomBadge = () => <span className="text-[9px] uppercase font-black text-brand-orange bg-orange-50 border border-orange-100 px-1.5 py-0.5 rounded shrink-0" title="Added to this syllabus only">Custom</span>;

const BranchButton = ({ allInside, onClick }: { allInside: boolean; onClick: () => void }) => (
  <button type="button" onClick={onClick} title={allInside ? "Close everything inside" : "Open everything inside"} aria-label={allInside ? "Close everything inside" : "Open everything inside"} className="w-8 h-8 rounded-lg flex items-center justify-center text-gray-400 hover:text-brand-blue shrink-0">
    {allInside ? <ChevronsDownUp size={15} /> : <ChevronsUpDown size={15} />}
  </button>
);

const Row = memo(({ id, title, done, doubt, custom, depth, open, parent, nested, allInside, kidsDone, kids, canTick, canSolve, act }: RowProps) => (
  <TopicRow
    depth={depth} chevron={parent && <Chevron open={open} onClick={() => act.current!.toggle(id)} title={title} />}
    before={<Tick done={done} canTick={canTick} title={title} onClick={() => act.current!.tick(id)} size={19} />}
    after={<>
      {nested && open && <BranchButton allInside={allInside} onClick={() => act.current!.branch(id)} />}
      <Doubt on={doubt} canTick={canTick} canSolve={canSolve} title={title} onClick={() => act.current!.doubt(id)} />
    </>}
  >
    <span className="flex items-center gap-x-2 gap-y-1 flex-wrap pl-1">
      <span
        onClick={parent ? () => act.current!.toggle(id) : undefined}
        className={`font-medium min-w-0 ${parent ? "cursor-pointer hover:text-brand-blue" : ""} ${done ? "text-gray-400 line-through" : "text-gray-700"}`}
      >
        {title}
      </span>
      {parent && <span className="text-[10px] text-gray-500 font-bold bg-gray-100 border border-gray-200 px-1.5 py-0.5 rounded shrink-0 tabular-nums">{kidsDone}/{kids}</span>}
      {custom && <CustomBadge />}
    </span>
  </TopicRow>
));

// `whole` is the subject with all its topics, so the % doesn't change while a filter is on
const SubjectCard = ({ subject, whole, open, act, canTick, canSolve, mixed }: {
  subject: TopicNode; whole: TopicNode; open: Set<string>; act: RefObject<Actions>; canTick: boolean; canSolve: boolean; mixed: boolean;
}) => {
  const stats = branchStats(whole);
  const isOpen = open.has(subject._id);
  const parent = subject.children.length > 0;
  const branchOpen = (node: TopicNode) => inside(node).filter((n) => n.children.length).every((n) => open.has(n._id));
  const isNested = (node: TopicNode) => node.children.some((c) => c.children.length);

  const rows: { node: TopicNode; depth: number }[] = [];
  const add = (node: TopicNode, depth: number) => {
    rows.push({ node, depth });
    if (open.has(node._id)) node.children.forEach((child) => add(child, depth + 1));
  };
  if (isOpen) subject.children.forEach((child) => add(child, 0));

  return (
    <div className="border border-gray-200 rounded-2xl overflow-hidden bg-white mb-3 shadow-sm">
      <div className="px-2 sm:px-3 pt-3 pb-3.5 bg-slate-50">
        <div className="flex items-center gap-1">
          {parent ? <Chevron open={isOpen} onClick={() => act.current!.toggle(subject._id)} title={subject.title} size={21} /> : <span className="w-8 shrink-0" />}
          <Tick done={Boolean(subject.done)} canTick={canTick} title={subject.title} onClick={() => act.current!.tick(subject._id)} size={23} />
          <div className="flex-1 min-w-0 flex items-center flex-wrap gap-x-2 gap-y-1 pl-1">
            <span
              onClick={parent ? () => act.current!.toggle(subject._id) : undefined}
              className={`font-bold text-base md:text-lg leading-snug min-w-0 wrap-break-word ${parent ? "cursor-pointer hover:text-brand-blue" : ""} ${subject.done ? "text-gray-400 line-through" : "text-gray-800"}`}
            >
              {subject.title}
            </span>
            {mixed && subject.custom && <CustomBadge />}
          </div>
          {isOpen && isNested(subject) && <BranchButton allInside={branchOpen(subject)} onClick={() => act.current!.branch(subject._id)} />}
          <span className={`text-xs font-black px-2 py-1 rounded-md border tabular-nums shrink-0 ${stats.percent === 100 ? "bg-green-50 border-green-200 text-green-600" : "bg-white border-gray-200 text-brand-blue"}`}>{stats.percent}%</span>
          <Doubt on={Boolean(subject.doubt)} canTick={canTick} canSolve={canSolve} title={subject.title} onClick={() => act.current!.doubt(subject._id)} size={19} />
        </div>
        <div className="flex items-center gap-3 mt-2.5 px-1.5">
          <ProgressBar percent={stats.percent} className="h-1.5 bg-gray-200!" />
          <span className="text-[11px] font-bold text-gray-400 tabular-nums shrink-0">{stats.done}/{stats.total}</span>
          {!isOpen && stats.doubts > 0 && <span className="text-[11px] font-bold text-red-500 shrink-0 inline-flex items-center gap-1"><HelpCircle size={12} />{stats.doubts}</span>}
        </div>
      </div>
      {rows.length > 0 && (
        <div className="border-t border-gray-100">
          {rows.map(({ node, depth }) => (
            <Row
              key={node._id} id={node._id} title={node.title} done={Boolean(node.done)} doubt={Boolean(node.doubt)} custom={mixed && Boolean(node.custom)}
              depth={depth} open={open.has(node._id)} parent={node.children.length > 0} nested={isNested(node)} allInside={branchOpen(node)}
              kidsDone={node.children.filter((c) => c.done).length} kids={node.children.length} canTick={canTick} canSolve={canSolve} act={act}
            />
          ))}
        </div>
      )}
    </div>
  );
};
