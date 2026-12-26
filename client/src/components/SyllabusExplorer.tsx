import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { Navigate, useLocation, useNavigate, useParams, useSearchParams } from "react-router-dom";
import {
  ArrowLeft, BookOpen, ChevronDown, ChevronRight, Compass, Globe, Library as LibraryIcon, ListChecks, ListTree, Lock, Pencil, Plus, RefreshCw, ShieldCheck, Trash2, Upload, UserCircle, X,
} from "lucide-react";
import type { UserData } from "../App";
import { comeBackHere } from "../utils/afterSignIn";
import EmptyState from "./EmptyState";
import Muialert from "./Muialert";
import { libraryApi, libraryTopics, myUsername, statusOf, syllabusApi, syllabusTopics, type LibraryItem, type LibrarySyllabus, type Person, type Syllabus, type Topic } from "./syllabus/api";
import { AlsoTaught, Explore } from "./syllabus/Explore";
import { ImportDialog } from "./syllabus/ImportTopics";
import { byCategory, useLibrary } from "./syllabus/library";
import { LibraryForm } from "./syllabus/LibraryForm";
import { NewSyllabus } from "./syllabus/NewSyllabus";
import { SharedBy } from "./syllabus/SharedBy";
import { GiveDialog, useRoster } from "./syllabus/Sharing";
import { DownloadMenu, SyllabusActions, type Notify, type Staff } from "./syllabus/SyllabusActions";
import { SyllabusPreview } from "./syllabus/SyllabusPreview";
import { TopicEditor } from "./syllabus/TopicEditor";
import { firstName, plural, subjectsOf, syllabusStats, toTree } from "./syllabus/tree";
import { Avatar, buttonPrimary, buttonSmall, ConfirmDialog, Loading } from "./syllabus/ui";
import { lastOpened, rememberOpened, useSyllabuses } from "./syllabus/useSyllabuses";

// The Syllabus Explorer, full screen: look around in everything there is to learn, add it to the
// tracker, and change the topics of your own syllabuses and your students'. Admins change the
// library here too. What is open is in the address, so it can be linked and Back works:
// /edit-syllabus[/<username>]
//   ?explore[=<group>] or ?find=<words>   looking around (syllabus/Explore.tsx)
//   ?library=<id>[&topic=<id>]            one syllabus of the library (syllabus/SyllabusPreview.tsx)
//   ?from=<id>                            a teacher's own syllabus, to give to the student
//   ?syllabus=<id>                        changing a syllabus; also what opens without any of these
// Anyone else's address shows the syllabuses that person shares.

const SyllabusExplorer = ({ userData }: { userData: UserData }) => {
  const { username } = useParams();
  if (!localStorage.getItem("jwtoken")) return username ? <SharedBy username={username} /> : <SignInFirst />;
  const staff: Staff = { teacher: userData.Role === "Teacher" && userData.isVerifiedStaff, admin: userData.isAdmin };
  return <Explorer owner={username || myUsername()} staff={staff} />;
};

export default SyllabusExplorer;

const WANTED = "explorerWanted"; // what the link was for, while someone signs in

const SignInFirst = () => {
  const navigate = useNavigate();
  const signIn = () => {
    sessionStorage.setItem(WANTED, window.location.search);
    comeBackHere();
    navigate("/signin");
  };
  return (
    <div className="min-h-[calc(100dvh-5rem)] flex items-center justify-center bg-slate-50 p-6 font-body">
      <EmptyState
        icon={<Lock />} title="Sign in to continue" text="Explore every class and exam, build your own syllabus and track what you have learnt."
        action={<button type="button" onClick={signIn} className={buttonPrimary}>Sign in or sign up</button>}
      />
    </div>
  );
};

// ==========================================
// THE PAGE
// ==========================================
const scrolled = new Map<string, number>(); // how far each step of the history was scrolled, for Back

const Explorer = ({ owner, staff }: { owner: string; staff: Staff }) => {
  const navigate = useNavigate();
  const { key: step, state: from } = useLocation();
  const [params] = useSearchParams();
  const me = myUsername();
  const self = owner === me;
  const [alert, setAlert] = useState<{ message: string; kind: "success" | "error" } | null>(null);
  const notify: Notify = (message, kind = "success") => setAlert({ message, kind });
  const { data, error, denied, reload, put, patch, drop } = useSyllabuses(owner, (message) => notify(message, "error"));
  const library = useLibrary();
  const students = useRoster(staff.teacher);
  const giver = !self && (staff.teacher || staff.admin);
  const mine = useMine(giver);
  const [browsing, setBrowsing] = useState(false); // phones: the list on the left is a drawer
  const [newLibrary, setNewLibrary] = useState(false);
  const [editLibrary, setEditLibrary] = useState(false);

  const list = data?.syllabuses || [];
  const have = useMemo(() => new Set(list.map((s) => s.library?._id).filter(Boolean) as string[]), [data]);
  const person = data?.owner || { username: owner, name: owner };
  const who = firstName(person.name);
  const libraryId = params.get("library");
  const mineId = giver ? params.get("from") : null;
  const find = params.get("find") || "";
  const canEdit = Boolean(data?.access.edit);
  const exploring = !libraryId && !mineId && (params.has("explore") || Boolean(find) || (canEdit && !list.length));
  const wanted = params.get("syllabus") || lastOpened(owner);
  const active = exploring || libraryId || mineId ? null : list.find((s) => s._id === wanted) || list[0] || null;

  // Looking around adds a step to the history, so Back returns to the same place. The list on the
  // left replaces the step, or Back would have to go through everything that was opened there.
  const go = (query = "", { to = owner, back = exploring } = {}) => {
    setBrowsing(false);
    navigate(`/edit-syllabus${to === me ? "" : `/${encodeURIComponent(to)}`}${query}`, back ? { state: { back: true } } : { replace: true, state: from });
  };
  const goBack = () => (from?.back ? navigate(-1) : go("?explore", { back: false }));
  const explore = () => go("?explore", { to: canEdit ? owner : me });
  const openLibrary = (id: string, topicId = "") => go(`?library=${id}${topicId && `&topic=${topicId}`}`, { to: canEdit ? owner : me });
  const open = (id: string, to = owner) => {
    rememberOpened(to, id);
    go(`?syllabus=${id}`, { to });
  };
  const openTracker = (id?: string) => {
    if (id) rememberOpened(owner, id);
    navigate("/dashboard", { state: { targetView: "syllabus", student: owner } });
  };

  useEffect(() => {
    const before = sessionStorage.getItem(WANTED);
    sessionStorage.removeItem(WANTED);
    if (before && ![...params.keys()].some((key) => key !== "new")) go(before, { back: false });
  }, []);

  const main = useRef<HTMLElement>(null);
  useLayoutEffect(() => { if (main.current) main.current.scrollTop = scrolled.get(step) || 0; }, [step]);

  if (denied) return <SharedBy username={owner} />;
  // Someone who may only look here (a parent at their child's page) chooses for themselves
  if (data && !canEdit && (exploring || libraryId)) return <Navigate to={`/edit-syllabus?${params}`} replace />;

  const browse = (
    <Browse
      me={me} owner={person} loading={!data && !error} list={list} students={students} library={library.items} have={have} active={exploring ? "explore" : active?._id || libraryId || ""}
      canAdd={canEdit} admin={staff.admin} onPerson={(username) => go("", { to: username })} onSyllabus={open} onLibrary={openLibrary} onExplore={explore}
      onNewLibrary={() => { setBrowsing(false); setNewLibrary(true); }}
    />
  );
  const browseButton = (label: string) => (
    <button type="button" onClick={() => setBrowsing(true)} aria-label={label ? undefined : "Browse"} className={`md:hidden ${buttonSmall} py-2.5! shrink-0`}><ListTree size={16} />{label}</button>
  );
  const makeNew = (onExplore?: () => void) => canEdit && (
    <NewSyllabus
      person={person} onExplore={onExplore}
      onMade={async (id, message) => { await reload(); open(id); notify(message); }}
    />
  );
  const preview = {
    person, onTrack: openTracker, notify,
    onAdded: () => { library.load(); reload(); },
  };
  const given = mineId ? mine?.find((s) => s._id === mineId) : null;

  return (
    <div className="flex bg-white font-body h-[calc(100dvh-5rem)] short:h-[calc(100dvh-3.5rem)] overflow-hidden">
      <aside className="hidden md:block w-72 lg:w-80 shrink-0 border-r border-gray-200 bg-slate-50 overflow-y-auto overscroll-contain">{browse}</aside>
      {browsing && <Drawer onClose={() => setBrowsing(false)}>{browse}</Drawer>}

      <main
        ref={main} onScroll={(e) => { scrolled.set(step, e.currentTarget.scrollTop); }}
        className="flex-1 min-w-0 overflow-y-auto overscroll-contain px-4 md:px-8 pt-4 md:pt-7 pb-24 rail:pb-10 md:pb-12"
      >
        {exploring && (self || data) ? (
          <>
            <Explore
              items={library.items} error={library.error} onRetry={library.load} who={self ? "" : who} have={have} mine={mine || []} group={params.get("explore") || ""} find={find}
              onFind={(words) => (words ? go(`?find=${encodeURIComponent(words)}`, { back: !find }) : goBack())}
              onGroup={(name) => go(`?explore=${encodeURIComponent(name)}`)} onOpen={openLibrary} onOpenMine={(id) => go(`?from=${id}`)}
              before={<BackButton onClick={() => (find || params.get("explore") ? goBack() : openTracker())} />} after={browseButton("")}
            />
            {makeNew()}
          </>
        ) : libraryId ? (
          <LibraryPage
            key={`${libraryId}|${params.get("topic")}`} id={libraryId} topic={params.get("topic") || ""} staff={staff} editing={staff.admin && editLibrary} onEditing={setEditLibrary}
            have={list.find((s) => s.library?._id === libraryId)} preview={preview} item={library.items?.find((i) => i._id === libraryId)}
            onBack={goBack} onExplore={(query) => go(query, { back: true })} onChanged={library.load} browseButton={browseButton("Browse")}
            onFollow={(query, topicId) => {
              go(`?library=${libraryId}&topic=${topicId}`, { back: false }); // Back then returns to this topic
              go(query, { back: true });
            }}
          />
        ) : mineId ? (
          <>
            <Path onBack={goBack} onExplore={explore} group="My own syllabuses">{browseButton("Browse")}</Path>
            {given ? <SyllabusPreview key={mineId} source={{ syllabusId: mineId }} name={given.name} topics={given.topics} focus="" {...preview} />
              : mine ? <EmptyState icon={<BookOpen />} title="Not in your syllabuses any more" /> : <Loading />}
          </>
        ) : !data ? (
          error ? <EmptyState icon={<RefreshCw />} title="Couldn't load the syllabus" text={error} action={<button type="button" onClick={reload} className={buttonPrimary}>Try again</button>} /> : <Loading />
        ) : !active ? (
          <>
            <Head title={`${who}'s syllabus`} onBack={() => openTracker()}>{browseButton("Browse")}</Head>
            <EmptyState icon={<BookOpen />} title={`${who} has no syllabus yet`} text="It shows here once there is one." />
          </>
        ) : (
          <>
            <Head
              label={self ? "My syllabus" : `${who}'s syllabus`} title={active.name} onBack={() => openTracker()}
              text={`${plural(subjectsOf(active.topics).length, "subject")}, ${plural(active.topics.length, "topic")}`}
              note={active.library ? `Follows ${active.library.name} in the library` : active.copiedFrom ? `Copied from ${active.copiedFrom}` : ""}
            >
              {browseButton("Browse")}
            </Head>
            <SyllabusActions syllabus={active} owner={data.owner} access={data.access} staff={staff} put={put} patch={patch} drop={drop} notify={notify}>
              <button type="button" onClick={() => openTracker(active._id)} className={`${buttonSmall} bg-brand-blue! border-brand-blue! text-white! hover:bg-blue-700!`}><ListChecks size={15} />Track</button>
            </SyllabusActions>
            <div className="mt-3">
              <TopicEditor
                key={active._id} syllabus={active} api={syllabusTopics(active._id)} canEdit={canEdit} onChange={put} reload={reload} notify={notify}
                empty={canEdit && <p className="text-sm text-gray-600 bg-blue-50/60 border border-blue-100 rounded-2xl px-4 py-3 mt-3 mb-3">Type the first subject below, paste a list, or use <b>⋯ → Import topics</b> for Excel, a Google Sheet or photos.</p>}
              />
            </div>
            {makeNew(explore)}
          </>
        )}
      </main>

      {newLibrary && (
        <LibraryForm
          title="New library syllabus" action="Create" withTopics onClose={() => setNewLibrary(false)}
          onSave={async (fields, topics) => {
            const { syllabus } = await libraryApi.create({ ...fields, topics });
            await library.load();
            setEditLibrary(true);
            openLibrary(syllabus._id);
            notify(`${syllabus.name} is in the library now.`);
          }}
        />
      )}
      {alert && <Muialert message={alert.message} severity={alert.kind} onClose={() => setAlert(null)} />}
    </div>
  );
};

// A teacher who chooses something for a student can also give one of their own syllabuses
const useMine = (on: boolean) => {
  const [mine, setMine] = useState<Syllabus[] | null>(null);
  useEffect(() => {
    if (on) syllabusApi.list(myUsername()).then((r) => setMine(r.syllabuses)).catch(() => setMine([]));
  }, [on]);
  return on ? mine : null;
};

const BackButton = ({ onClick }: { onClick: () => void }) => (
  <button type="button" onClick={onClick} aria-label="Back" title="Back" className="w-10 h-10 rounded-full bg-gray-100 hover:bg-gray-200 flex items-center justify-center text-gray-700 shrink-0 transition"><ArrowLeft size={19} /></button>
);

const Head = ({ label, title, text, note, onBack, children }: { label?: string; title: string; text?: string; note?: string; onBack: () => void; children: ReactNode }) => (
  <div className="flex items-start gap-3 mb-4">
    <BackButton onClick={onBack} />
    <div className="min-w-0 flex-1">
      {label && <p className="text-[11px] font-bold text-gray-400 uppercase tracking-wider">{label}</p>}
      <h1 className="font-display text-xl md:text-3xl font-bold text-gray-900 leading-tight wrap-break-word">{title}</h1>
      {text && <p className="text-sm font-medium text-gray-500 mt-1">{text}{note && <span className="text-gray-400"> · {note}</span>}</p>}
    </div>
    {children}
  </div>
);

// Explorer › Engineering
const Path = ({ group, onBack, onExplore, onGroup, children }: { group?: string; onBack: () => void; onExplore: () => void; onGroup?: () => void; children: ReactNode }) => (
  <div className="flex items-center gap-3 mb-4">
    <BackButton onClick={onBack} />
    <nav className="flex-1 min-w-0 flex items-center gap-1.5 text-sm font-bold text-gray-500">
      <button type="button" onClick={onExplore} className="py-2 hover:text-brand-blue shrink-0">Explorer</button>
      {group && <><ChevronRight size={14} className="text-gray-300 shrink-0" />{onGroup ? <button type="button" onClick={onGroup} className="py-2 truncate hover:text-brand-blue">{group}</button> : <span className="truncate">{group}</span>}</>}
    </nav>
    {children}
  </div>
);

const Drawer = ({ onClose, children }: { onClose: () => void; children: ReactNode }) => {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, []);
  return createPortal(
    <div className="md:hidden fixed inset-0 z-10000 bg-slate-900/60 backdrop-blur-sm font-body" onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div role="dialog" aria-label="Explorer" className="relative h-full w-[86%] max-w-sm bg-slate-50 shadow-2xl overflow-y-auto overscroll-contain">
        <button type="button" onClick={onClose} aria-label="Close" className="absolute top-3 right-3 z-10 w-10 h-10 rounded-full bg-white border border-gray-200 text-gray-500 flex items-center justify-center"><X size={18} /></button>
        {children}
      </div>
    </div>,
    document.body,
  );
};

// ==========================================
// THE LIST ON THE LEFT: explore, mine, my students', the library
// ==========================================
const Browse = ({ me, owner, loading, list, students, library, have, active, canAdd, admin, onExplore, onPerson, onSyllabus, onLibrary, onNewLibrary }: {
  me: string; owner: Person; loading: boolean; list: Syllabus[]; students: Person[] | null; library: LibraryItem[] | null; have: Set<string>; active: string; canAdd: boolean; admin: boolean;
  onExplore: () => void; onPerson: (username: string) => void; onSyllabus: (id: string) => void; onLibrary: (id: string) => void; onNewLibrary: () => void;
}) => {
  const [openGroups, setOpenGroups] = useState(new Set<string>());
  const groups = useMemo(() => byCategory(library || []), [library]);
  const self = owner.username === me;
  const people = students || [];
  const visitor = !self && !people.some((s) => s.username === owner.username); // an admin or parent looking at someone

  // The person that is open shows their syllabuses under their name
  const theirs = (
    <div className="mt-1 mb-2 pl-3 space-y-1">
      {loading ? <p className="text-xs text-gray-400 px-3 py-2">Loading…</p> : list.map((s) => (
        <NavItem key={s._id} active={active === s._id} onClick={() => onSyllabus(s._id)} icon={<BookOpen size={15} />} label={s.name} hint={`${syllabusStats(s).percent}%`} />
      ))}
      {canAdd && <button type="button" onClick={onExplore} className="flex items-center gap-2 px-3 py-2 text-xs font-bold text-brand-blue hover:underline"><Plus size={14} strokeWidth={3} /> {self ? "Add a syllabus" : "Give a syllabus"}</button>}
    </div>
  );

  return (
    <div className="p-4 pb-24 rail:pb-8 md:pb-8 space-y-6">
      <section className="space-y-1">
        <h2 className="font-display font-bold text-xl text-brand-blue px-2 mb-3 flex items-center gap-2"><Globe size={22} /> Explorer</h2>
        <div className="pb-3"><NavItem active={active === "explore"} onClick={onExplore} icon={<Compass size={17} />} label="Everything to learn" /></div>
        <PersonRow open={self} onClick={() => onPerson(me)} icon={<UserCircle size={20} className="text-gray-500" />} name="My syllabuses" />
        {self && theirs}
        {visitor && <><PersonRow open onClick={() => onPerson(owner.username)} icon={<Avatar person={owner} size={22} />} name={owner.name} />{theirs}</>}
      </section>

      {students && (
        <section className="space-y-1">
          <Title>My students</Title>
          {!people.length && <p className="text-xs text-gray-400 px-2">Your students show here once you add them in My Students.</p>}
          {people.map((s) => (
            <div key={s.username}>
              <PersonRow open={s.username === owner.username} onClick={() => onPerson(s.username)} icon={<Avatar person={s} size={22} />} name={s.name} />
              {s.username === owner.username && theirs}
            </div>
          ))}
        </section>
      )}

      <section>
        <Title action={admin && <button type="button" onClick={onNewLibrary} className="inline-flex items-center gap-1 text-xs font-bold text-brand-blue hover:underline normal-case tracking-normal"><Plus size={13} strokeWidth={3} /> New</button>}>Library</Title>
        {!library && <p className="text-xs text-gray-400 px-2">Loading…</p>}
        {groups.map(([category, items]) => {
          const open = openGroups.has(category) || items.some((i) => i._id === active);
          return (
            <div key={category} className="mb-1">
              <button
                type="button" aria-expanded={open} className="w-full flex items-center gap-2 px-2 py-2.5 rounded-xl text-sm font-bold text-gray-700 hover:bg-white transition"
                onClick={() => setOpenGroups((now) => {
                  const next = new Set(now);
                  if (!next.delete(category)) next.add(category);
                  return next;
                })}
              >
                {open ? <ChevronDown size={16} className="text-gray-400" /> : <ChevronRight size={16} className="text-gray-400" />}
                <span className="flex-1 text-left">{category}</span><span className="text-xs text-gray-400">{items.length}</span>
              </button>
              {open && (
                <div className="pl-3 space-y-1 mb-2">
                  {items.map((item) => (
                    <NavItem key={item._id} dark active={active === item._id} onClick={() => onLibrary(item._id)} icon={<LibraryIcon size={15} />} label={item.name} hint={have.has(item._id) ? "Added" : ""} />
                  ))}
                </div>
              )}
            </div>
          );
        })}
      </section>
    </div>
  );
};

const Title = ({ children, action }: { children: ReactNode; action?: ReactNode }) => (
  <div className="flex items-center justify-between gap-2 px-2 mb-2"><h3 className="text-[11px] font-black text-gray-400 uppercase tracking-widest">{children}</h3>{action}</div>
);

const PersonRow = ({ open, onClick, icon, name }: { open: boolean; onClick: () => void; icon: ReactNode; name: string }) => (
  <button type="button" onClick={onClick} aria-current={open} className={`w-full flex items-center gap-2.5 px-2 py-2.5 rounded-xl text-left text-sm transition ${open ? "font-bold text-gray-900" : "font-medium text-gray-600 hover:bg-white"}`}>
    {icon}<span className="flex-1 min-w-0 truncate">{name}</span>{open ? <ChevronDown size={16} className="text-gray-400" /> : <ChevronRight size={16} className="text-gray-400" />}
  </button>
);

const NavItem = ({ active, onClick, icon, label, hint, dark = false }: { active: boolean; onClick: () => void; icon: ReactNode; label: string; hint?: string; dark?: boolean }) => (
  <button
    type="button" onClick={onClick} aria-current={active}
    className={`w-full flex items-center gap-2.5 px-3 py-2.5 rounded-xl text-left text-sm font-bold transition [&>svg]:shrink-0 ${active ? (dark ? "bg-slate-900 text-white" : "bg-brand-blue text-white shadow-md shadow-brand-blue/20") : "bg-white border border-gray-100 text-gray-600 hover:border-brand-blue hover:text-brand-blue"}`}
  >
    {icon}<span className="flex-1 min-w-0 leading-snug">{label}</span>
    {hint && <span className={`text-[11px] shrink-0 tabular-nums ${active ? "text-blue-100" : "text-gray-400"}`}>{hint}</span>}
  </button>
);

// ==========================================
// ONE SYLLABUS OF THE LIBRARY: look through it, add it, give it; admins change it for everyone
// ==========================================
const opened = new Map<string, LibrarySyllabus>(); // so Back shows it at once

// "Surprise me" opens a syllabus at any of its topics
const anyTopic = (topics: Topic[]) => {
  const inner = topics.filter((t) => t.parentId);
  return inner[Math.floor(Math.random() * inner.length)]?._id || "";
};

const LibraryPage = ({ id, topic, item, have, staff, editing, preview, browseButton, onEditing, onBack, onExplore, onFollow, onChanged }: {
  id: string; topic: string; item?: LibraryItem; have?: Syllabus; staff: Staff; editing: boolean; browseButton: ReactNode;
  preview: { person: Person; notify: Notify; onAdded: () => void; onTrack: (syllabusId: string) => void };
  onEditing: (on: boolean) => void; onBack: () => void; onExplore: (query: string) => void; onFollow: (query: string, topicId: string) => void; onChanged: () => void;
}) => {
  const { notify } = preview;
  const [syllabus, setSyllabus] = useState<LibrarySyllabus | null>(opened.get(id) || null);
  const [error, setError] = useState<{ message: string; gone: boolean } | null>(null);
  const [dialog, setDialog] = useState<"details" | "import" | "remove" | null>(null);
  const [giving, setGiving] = useState<string[] | null>(null); // the subjects to give
  const focus = useMemo(() => (topic === "any" ? anyTopic(syllabus?.topics || []) : topic), [Boolean(syllabus)]);

  const show = (next: LibrarySyllabus) => {
    opened.set(id, next);
    setSyllabus(next);
  };
  const load = async () => {
    setError(null);
    try {
      show((await libraryApi.open(id)).syllabus);
    } catch (err) {
      setError({ message: (err as Error).message, gone: statusOf(err) === 404 });
    }
  };
  useEffect(() => { load(); }, []);

  const change = (next: LibrarySyllabus) => {
    show(next);
    onChanged();
  };
  const close = () => setDialog(null);
  const category = syllabus?.category || item?.category;
  const path = (
    <Path group={category} onBack={onBack} onExplore={() => onExplore("?explore")} onGroup={() => onExplore(`?explore=${encodeURIComponent(category!)}`)}>{browseButton}</Path>
  );

  if (error?.gone || (error && !syllabus)) {
    return (
      <>
        {path}
        <EmptyState
          icon={error.gone ? <LibraryIcon /> : <RefreshCw />} title={error.gone ? "Not in the library any more" : "Couldn't load this syllabus"} text={error.message}
          action={!error.gone && <button type="button" onClick={load} className={buttonPrimary}>Try again</button>}
        />
      </>
    );
  }
  if (!syllabus) return <>{path}<Loading /></>;

  const student = preview.person.username !== myUsername();
  const editSwitch = staff.admin && (
    <button
      type="button" role="switch" aria-checked={editing} onClick={() => onEditing(!editing)}
      className={`${buttonSmall} ${editing ? "bg-brand-orange! border-brand-orange! text-white!" : ""}`}
    >
      <ShieldCheck size={15} />{editing ? "Editing for everyone" : "Edit for everyone"}
    </button>
  );
  return (
    <>
      {path}
      {editing ? (
        <>
          <h1 className="font-display text-xl md:text-3xl font-bold text-gray-900 leading-tight wrap-break-word mb-3">{syllabus.name}</h1>
          <div className="bg-orange-50 border border-orange-100 rounded-2xl px-4 py-3 flex flex-wrap items-center gap-x-4 gap-y-2">
            <p className="text-sm text-gray-700 flex-1 min-w-56">Changes here reach everyone who follows this syllabus. Their ticks and own topics stay.</p>
            <div className="flex flex-wrap gap-1.5">
              <button type="button" onClick={() => setDialog("details")} className={buttonSmall}><Pencil size={14} />Name and group</button>
              <button type="button" onClick={() => setDialog("import")} className={buttonSmall}><Upload size={14} />Import</button>
              <button type="button" onClick={() => setDialog("remove")} className={`${buttonSmall} text-red-500! hover:border-red-300!`}><Trash2 size={14} />Remove</button>
              {editSwitch}
            </div>
          </div>
          <div className="mt-2"><TopicEditor syllabus={syllabus} api={libraryTopics(id)} canEdit library onChange={change} reload={load} notify={notify} /></div>
        </>
      ) : (
        <SyllabusPreview
          source={{ libraryId: id }} name={syllabus.name} description={syllabus.description} topics={syllabus.topics} pickSubjects={syllabus.pickSubjects} have={have} focus={focus} {...preview}
          onGive={!student && (staff.teacher || staff.admin) ? setGiving : undefined}
          about={(node) => (
            <AlsoTaught
              title={node.title} not={id} onOpen={(libraryId, topicId) => onFollow(`?library=${libraryId}&topic=${topicId}`, node._id)}
              onAll={() => onFollow(`?find=${encodeURIComponent(node.title)}`, node._id)}
            />
          )}
          tools={<>
            {syllabus.topics.length > 0 && <DownloadMenu name={syllabus.name} tree={() => toTree(syllabus.topics)} notify={notify} />}
            {editSwitch}
          </>}
        />
      )}

      {giving && <GiveDialog name={syllabus.name} source={{ libraryId: id }} subjects={giving} onDone={notify} onClose={() => setGiving(null)} />}
      {dialog === "import" && <ImportDialog name={syllabus.name} api={libraryTopics(id)} onClose={close} onDone={(next, message) => { change(next); notify(message); }} />}
      {dialog === "details" && (
        <LibraryForm title="Name and group" action="Save" start={syllabus} onClose={close} onSave={async (fields) => { change((await libraryApi.update(id, fields)).syllabus); notify("Saved."); }} />
      )}
      {dialog === "remove" && (
        <ConfirmDialog
          title="Remove from the library?" action="Remove" danger icon={<Trash2 />} onClose={close}
          text={<><b>{syllabus.name}</b> can't be added any more. People who already have it keep it.</>}
          onConfirm={async () => { await libraryApi.remove(id); opened.delete(id); onChanged(); notify(`${syllabus.name} was removed from the library.`); onBack(); }}
        />
      )}
    </>
  );
};
