import { useEffect, useMemo, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { useNavigate, useParams, useSearchParams } from "react-router-dom";
import {
  ArrowLeft, BookOpen, ChevronDown, ChevronRight, ListChecks, ListTree, Lock, Pencil, PenLine, Plus, RefreshCw, Send, ShieldCheck, Trash2, Upload, UserCircle, X,
} from "lucide-react";
import type { UserData } from "../App";
import { comeBackHere } from "../utils/afterSignIn";
import EmptyState from "./EmptyState";
import Muialert from "./Muialert";
import { AddSyllabus } from "./syllabus/AddSyllabus";
import { libraryApi, libraryTopics, myUsername, statusOf, syllabusTopics, type LibraryItem, type LibrarySyllabus, type Person, type Syllabus } from "./syllabus/api";
import { ImportDialog } from "./syllabus/ImportTopics";
import { byCategory, LibraryIcon, searchLibrary, sizeText, useLibrary } from "./syllabus/Library";
import { LibraryForm } from "./syllabus/LibraryForm";
import { SharedBy } from "./syllabus/SharedBy";
import { GiveDialog, useRoster } from "./syllabus/Sharing";
import { DownloadMenu, SyllabusActions, type Notify, type Staff } from "./syllabus/SyllabusActions";
import { TopicEditor } from "./syllabus/TopicEditor";
import { TopicList } from "./syllabus/TopicList";
import { firstName, plural, subjectsOf, syllabusStats, toTree } from "./syllabus/tree";
import { Avatar, buttonPrimary, buttonSecondary, buttonSmall, ConfirmDialog, Loading, SearchBox } from "./syllabus/ui";
import { lastOpened, rememberOpened, useSyllabuses } from "./syllabus/useSyllabuses";

// The Syllabus Builder: change the topics of your own syllabuses and your students', look through
// the library and, for admins, change it. What is open is in the address, so it can be linked:
// /edit-syllabus[/<username>][?syllabus=<id> | ?library=<id>]
// Anyone else's address shows the syllabuses that person shares.

const SyllabusExplorer = ({ userData }: { userData: UserData }) => {
  const { username } = useParams();
  if (!localStorage.getItem("jwtoken")) return username ? <SharedBy username={username} /> : <SignInFirst />;
  const staff: Staff = { teacher: userData.Role === "Teacher" && userData.isVerifiedStaff, admin: userData.isAdmin };
  return <Builder owner={username || myUsername()} staff={staff} />;
};

export default SyllabusExplorer;

const SignInFirst = () => {
  const navigate = useNavigate();
  return (
    <div className="min-h-[calc(100dvh-5rem)] flex items-center justify-center bg-slate-50 p-6 font-body">
      <EmptyState
        icon={<Lock />} title="Sign in to continue" text="Build your own syllabus, copy ones others share and track what you have learnt."
        action={<button type="button" onClick={() => { comeBackHere(); navigate("/signin"); }} className={buttonPrimary}>Sign in or sign up</button>}
      />
    </div>
  );
};

// ==========================================
// THE BUILDER
// ==========================================
const Builder = ({ owner, staff }: { owner: string; staff: Staff }) => {
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const me = myUsername();
  const self = owner === me;
  const [alert, setAlert] = useState<{ message: string; kind: "success" | "error" } | null>(null);
  const notify: Notify = (message, kind = "success") => setAlert({ message, kind });
  const { data, error, denied, reload, put, patch, drop } = useSyllabuses(owner, (message) => notify(message, "error"));
  const library = useLibrary();
  const students = useRoster(staff.teacher);
  const [browsing, setBrowsing] = useState(false); // phones: the list on the left is a drawer
  const [adding, setAdding] = useState<{ libraryId: string } | "own" | "library" | null>(null);
  const [newLibrary, setNewLibrary] = useState(false);
  const [editLibrary, setEditLibrary] = useState(false);

  const list = data?.syllabuses || [];
  const libraryId = params.get("library");
  const wanted = params.get("syllabus") || lastOpened(owner);
  const active = libraryId ? null : list.find((s) => s._id === wanted) || list[0] || null;
  const who = data ? firstName(data.owner.name) : owner;

  // Replaces the address, so Back leaves the builder instead of stepping through every syllabus
  const go = (person: string, query = "") => {
    navigate(`/edit-syllabus${person === me ? "" : `/${encodeURIComponent(person)}`}${query}`, { replace: true });
    setBrowsing(false);
  };
  const open = (id: string, person = owner) => {
    rememberOpened(person, id);
    go(person, `?syllabus=${id}`);
  };
  const openLibrary = (id: string) => go(owner, `?library=${id}`);
  const openTracker = () => navigate("/dashboard", { state: { targetView: "syllabus", student: owner } });

  if (denied) return <SharedBy username={owner} />;

  const browse = (
    <Browse
      me={me} owner={data?.owner || { username: owner, name: owner }} loading={!data && !error} list={list} students={students} library={library.items} active={active?._id || libraryId || ""}
      canAdd={Boolean(data?.access.edit)} admin={staff.admin} onPerson={go} onSyllabus={open} onLibrary={openLibrary}
      onAdd={() => { setBrowsing(false); setAdding("library"); }} onNewLibrary={() => { setBrowsing(false); setNewLibrary(true); }}
    />
  );

  return (
    <div className="flex bg-white font-body h-[calc(100dvh-5rem)] short:h-[calc(100dvh-3.5rem)] overflow-hidden">
      <aside className="hidden md:block w-72 lg:w-80 shrink-0 border-r border-gray-200 bg-slate-50 overflow-y-auto overscroll-contain">{browse}</aside>
      {browsing && <Drawer onClose={() => setBrowsing(false)}>{browse}</Drawer>}

      <main className="flex-1 min-w-0 overflow-y-auto overscroll-contain px-4 md:px-8 pt-4 md:pt-7 pb-24 rail:pb-10 md:pb-12">
        {libraryId ? (
          <LibraryPage
            key={libraryId} id={libraryId} staff={staff} editing={staff.admin && editLibrary} onEditing={setEditLibrary} item={library.items?.find((i) => i._id === libraryId)}
            onBrowse={() => setBrowsing(true)} onBack={() => go(owner)} onAdd={() => setAdding({ libraryId })} onOpenMine={(id) => open(id, me)}
            onChanged={library.load} notify={notify}
          />
        ) : !data ? (
          error ? <EmptyState icon={<RefreshCw />} title="Couldn't load the syllabus" text={error} action={<button type="button" onClick={reload} className={buttonPrimary}>Try again</button>} /> : <Loading />
        ) : !active ? (
          <>
            <Head title={self ? "My syllabus" : `${who}'s syllabus`} onBack={openTracker} onBrowse={() => setBrowsing(true)} />
            <EmptyState
              icon={<BookOpen />} title={self ? "What do you want to learn?" : `${who} has no syllabus yet`}
              text={data.access.edit ? "Start from the library, or make one with your own topics." : "It shows here once there is one."}
              action={data.access.edit && <AddButtons self={self} onAdd={setAdding} />}
            />
          </>
        ) : (
          <>
            <Head
              label={self ? "My syllabus" : `${who}'s syllabus`} title={active.name} onBack={openTracker} onBrowse={() => setBrowsing(true)}
              text={`${plural(subjectsOf(active.topics).length, "subject")}, ${plural(active.topics.length, "topic")}`}
              note={active.library ? `Follows ${active.library.name} in the library` : active.copiedFrom ? `Copied from ${active.copiedFrom}` : ""}
            />
            <SyllabusActions syllabus={active} owner={data.owner} access={data.access} staff={staff} put={put} patch={patch} drop={drop} notify={notify}>
              <button type="button" onClick={() => { rememberOpened(owner, active._id); openTracker(); }} className={`${buttonSmall} bg-brand-blue! border-brand-blue! text-white! hover:bg-blue-700!`}><ListChecks size={15} />Track</button>
            </SyllabusActions>
            <div className="mt-3">
              <TopicEditor
                key={active._id} syllabus={active} api={syllabusTopics(active._id)} canEdit={data.access.edit} onChange={put} reload={reload} notify={notify}
                empty={data.access.edit && <p className="text-sm text-gray-600 bg-blue-50/60 border border-blue-100 rounded-2xl px-4 py-3 mt-3 mb-3">Type the first subject below, paste a list, or use <b>⋯ → Import topics</b> for Excel, a Google Sheet or photos.</p>}
              />
            </div>
            {data.access.edit && (
              <div className="mt-10 border-2 border-dashed border-gray-200 rounded-3xl px-5 py-7 text-center">
                <p className="text-sm font-bold text-gray-700 mb-4">{self ? "Something else to learn?" : `Give ${who} something else to learn`}</p>
                <AddButtons self={self} onAdd={setAdding} />
              </div>
            )}
          </>
        )}
      </main>

      {adding && data && (
        <AddSyllabus
          person={typeof adding === "object" && !self ? { username: me, name: me } : data.owner} mine={typeof adding === "object" && !self ? [] : list} start={adding === "library" ? undefined : adding}
          onClose={() => setAdding(null)}
          onDone={async (id, message) => {
            library.load();
            const person = typeof adding === "object" ? me : owner; // "Add to my syllabus" in the library is always for yourself
            if (person === owner) await reload();
            open(id, person);
            if (message) notify(message);
          }}
        />
      )}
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

const AddButtons = ({ self, onAdd }: { self: boolean; onAdd: (what: "library" | "own") => void }) => (
  <div className="flex flex-wrap justify-center gap-2">
    <button type="button" onClick={() => onAdd("library")} className={buttonPrimary}><LibraryIcon size={16} /> Browse the library</button>
    <button type="button" onClick={() => onAdd("own")} className={buttonSecondary}><PenLine size={16} /> {self ? "Make my own" : "Make a new one"}</button>
  </div>
);

const Head = ({ label, title, text, note, onBack, onBrowse }: { label?: string; title: string; text?: string; note?: string; onBack: () => void; onBrowse: () => void }) => (
  <div className="flex items-start gap-3 mb-4">
    <button type="button" onClick={onBack} aria-label="Back" title="Back" className="w-10 h-10 rounded-full bg-gray-100 hover:bg-gray-200 flex items-center justify-center text-gray-700 shrink-0 transition"><ArrowLeft size={19} /></button>
    <div className="min-w-0 flex-1">
      {label && <p className="text-[11px] font-bold text-gray-400 uppercase tracking-wider">{label}</p>}
      <h1 className="font-display text-xl md:text-3xl font-bold text-gray-900 leading-tight wrap-break-word">{title}</h1>
      {text && <p className="text-sm font-medium text-gray-500 mt-1">{text}{note && <span className="text-gray-400"> · {note}</span>}</p>}
    </div>
    <button type="button" onClick={onBrowse} className={`md:hidden ${buttonSmall} shrink-0`}><ListTree size={15} /> Browse</button>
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
      <div role="dialog" aria-label="Browse syllabuses" className="relative h-full w-[86%] max-w-sm bg-slate-50 shadow-2xl overflow-y-auto overscroll-contain">
        <button type="button" onClick={onClose} aria-label="Close" className="absolute top-3 right-3 z-10 w-10 h-10 rounded-full bg-white border border-gray-200 text-gray-500 flex items-center justify-center"><X size={18} /></button>
        {children}
      </div>
    </div>,
    document.body,
  );
};

// ==========================================
// THE LIST ON THE LEFT: mine, my students', the library
// ==========================================
const Browse = ({ me, owner, loading, list, students, library, active, canAdd, admin, onPerson, onSyllabus, onLibrary, onAdd, onNewLibrary }: {
  me: string; owner: Person; loading: boolean; list: Syllabus[]; students: Person[] | null; library: LibraryItem[] | null; active: string; canAdd: boolean; admin: boolean;
  onPerson: (username: string) => void; onSyllabus: (id: string) => void; onLibrary: (id: string) => void; onAdd: () => void; onNewLibrary: () => void;
}) => {
  const [query, setQuery] = useState("");
  const [openGroups, setOpenGroups] = useState(new Set<string>());
  const groups = useMemo(() => byCategory(searchLibrary(library || [], query)), [library, query]);
  const self = owner.username === me;
  const people = students || [];
  const visitor = !self && !people.some((s) => s.username === owner.username); // an admin or parent looking at someone

  // The person that is open shows their syllabuses under their name
  const theirs = (
    <div className="mt-1 mb-2 pl-3 space-y-1">
      {loading ? <p className="text-xs text-gray-400 px-3 py-2">Loading…</p> : list.map((s) => (
        <NavItem key={s._id} active={active === s._id} onClick={() => onSyllabus(s._id)} icon={<BookOpen size={15} />} label={s.name} hint={`${syllabusStats(s).percent}%`} />
      ))}
      {canAdd && <button type="button" onClick={onAdd} className="flex items-center gap-2 px-3 py-2 text-xs font-bold text-brand-blue hover:underline"><Plus size={14} strokeWidth={3} /> {self ? "Add a syllabus" : "Give a syllabus"}</button>}
    </div>
  );

  return (
    <div className="p-4 pb-24 rail:pb-8 md:pb-8 space-y-6">
      <section className="space-y-1">
        <h2 className="font-display font-bold text-lg text-gray-900 px-2 mb-3 flex items-center gap-2"><ListTree size={20} className="text-brand-orange" /> Syllabus Builder</h2>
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
        <SearchBox value={query} onChange={setQuery} placeholder="Search a class or exam" className="mb-3 [&_input]:bg-white" />
        {!library ? <p className="text-xs text-gray-400 px-2">Loading…</p> : !groups.length && <p className="text-xs text-gray-400 px-2">Nothing found.</p>}
        {groups.map(([category, items]) => {
          const open = Boolean(query.trim()) || openGroups.has(category) || items.some((i) => i._id === active);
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
                    <NavItem key={item._id} active={active === item._id} onClick={() => onLibrary(item._id)} icon={<LibraryIcon size={15} />} label={item.name} hint={item.mine ? "Added" : ""} />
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

const NavItem = ({ active, onClick, icon, label, hint }: { active: boolean; onClick: () => void; icon: ReactNode; label: string; hint?: string }) => (
  <button
    type="button" onClick={onClick} aria-current={active}
    className={`w-full flex items-center gap-2.5 px-3 py-2.5 rounded-xl text-left text-sm font-bold transition [&>svg]:shrink-0 ${active ? "bg-brand-blue text-white shadow-md shadow-brand-blue/20" : "bg-white border border-gray-100 text-gray-600 hover:border-brand-blue hover:text-brand-blue"}`}
  >
    {icon}<span className="flex-1 min-w-0 leading-snug">{label}</span>
    {hint && <span className={`text-[11px] shrink-0 tabular-nums ${active ? "text-blue-100" : "text-gray-400"}`}>{hint}</span>}
  </button>
);

// ==========================================
// ONE LIBRARY SYLLABUS: look, add, give; admins change it for everyone
// ==========================================
const LibraryPage = ({ id, item, staff, editing, onEditing, onBrowse, onBack, onAdd, onOpenMine, onChanged, notify }: {
  id: string; item?: LibraryItem; staff: Staff; editing: boolean; onEditing: (on: boolean) => void; onBrowse: () => void; onBack: () => void;
  onAdd: () => void; onOpenMine: (id: string) => void; onChanged: () => void; notify: Notify;
}) => {
  const [syllabus, setSyllabus] = useState<LibrarySyllabus | null>(null);
  const [error, setError] = useState<{ message: string; gone: boolean } | null>(null);
  const [dialog, setDialog] = useState<"give" | "details" | "import" | "remove" | null>(null);
  const roots = useMemo(() => toTree(syllabus?.topics || []), [syllabus]);

  const load = async () => {
    setError(null);
    try {
      setSyllabus((await libraryApi.open(id)).syllabus);
    } catch (err) {
      setError({ message: (err as Error).message, gone: statusOf(err) === 404 });
    }
  };
  useEffect(() => { load(); }, []);

  const change = (next: LibrarySyllabus) => {
    setSyllabus(next);
    onChanged();
  };
  const close = () => setDialog(null);

  if (!syllabus) {
    return error ? (
      <>
        <Head title={item?.name || "Library"} onBack={onBack} onBrowse={onBrowse} />
        <EmptyState
          icon={error.gone ? <LibraryIcon /> : <RefreshCw />} title={error.gone ? "Not in the library any more" : "Couldn't load this syllabus"} text={error.message}
          action={!error.gone && <button type="button" onClick={load} className={buttonPrimary}>Try again</button>}
        />
      </>
    ) : <Loading />;
  }

  const size = { subjects: subjectsOf(syllabus.topics).length, topics: syllabus.topics.length };
  return (
    <>
      <Head label={`Library · ${syllabus.category}`} title={syllabus.name} text={sizeText(size)} note={syllabus.description} onBack={onBack} onBrowse={onBrowse} />
      <div className="flex flex-wrap items-center gap-1.5 sm:gap-2">
        {item?.mine
          ? <button type="button" onClick={() => onOpenMine(item.mine!)} className={`${buttonSmall} text-green-600! border-green-200!`}><BookOpen size={15} />Open mine</button>
          : null}
        <button type="button" onClick={onAdd} disabled={!size.topics} className={`${buttonSmall} ${item?.mine ? "" : "bg-brand-blue! border-brand-blue! text-white! hover:bg-blue-700!"}`}><Plus size={15} />{item?.mine ? "Add more subjects" : "Add to my syllabus"}</button>
        {(staff.teacher || staff.admin) && <button type="button" onClick={() => setDialog("give")} disabled={!size.topics} className={buttonSmall}><Send size={15} />Give</button>}
        {size.topics > 0 && <DownloadMenu name={syllabus.name} tree={() => roots} notify={notify} />}
        {staff.admin && (
          <button
            type="button" role="switch" aria-checked={editing} onClick={() => onEditing(!editing)}
            className={`${buttonSmall} ${editing ? "bg-brand-orange! border-brand-orange! text-white!" : ""}`}
          >
            <ShieldCheck size={15} />{editing ? "Editing for everyone" : "Edit for everyone"}
          </button>
        )}
      </div>

      {editing ? (
        <>
          <div className="mt-4 bg-orange-50 border border-orange-100 rounded-2xl px-4 py-3 flex flex-wrap items-center gap-x-4 gap-y-2">
            <p className="text-sm text-gray-700 flex-1 min-w-56">Changes here reach everyone who follows this syllabus. Their ticks and own topics stay.</p>
            <div className="flex flex-wrap gap-1.5">
              <button type="button" onClick={() => setDialog("details")} className={buttonSmall}><Pencil size={14} />Name and group</button>
              <button type="button" onClick={() => setDialog("import")} className={buttonSmall}><Upload size={14} />Import</button>
              <button type="button" onClick={() => setDialog("remove")} className={`${buttonSmall} text-red-500! hover:border-red-300!`}><Trash2 size={14} />Remove</button>
            </div>
          </div>
          <div className="mt-2"><TopicEditor syllabus={syllabus} api={libraryTopics(id)} canEdit library onChange={change} reload={load} notify={notify} /></div>
        </>
      ) : roots.length ? (
        <div className="mt-5"><TopicList roots={roots} /></div>
      ) : <p className="text-sm text-gray-500 text-center py-16">This syllabus is still empty.</p>}

      {dialog === "give" && <GiveDialog name={syllabus.name} source={{ libraryId: id }} onDone={notify} onClose={close} />}
      {dialog === "import" && <ImportDialog name={syllabus.name} api={libraryTopics(id)} onClose={close} onDone={(next, message) => { change(next); notify(message); }} />}
      {dialog === "details" && (
        <LibraryForm title="Name and group" action="Save" start={syllabus} onClose={close} onSave={async (fields) => { change((await libraryApi.update(id, fields)).syllabus); notify("Saved."); }} />
      )}
      {dialog === "remove" && (
        <ConfirmDialog
          title="Remove from the library?" action="Remove" danger icon={<Trash2 />} onClose={close}
          text={<><b>{syllabus.name}</b> can't be added any more. People who already have it keep it.</>}
          onConfirm={async () => { await libraryApi.remove(id); onChanged(); notify(`${syllabus.name} was removed from the library.`); onBack(); }}
        />
      )}
    </>
  );
};
