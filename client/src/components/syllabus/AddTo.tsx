// Adding a syllabus to a tracker. Children and parents add only for themselves, so they get one
// plain button. Teachers and admins get the same button with a list of people beside it: they
// choose themselves, one student or as many as they like, without leaving the page they are on.
import { useEffect, useMemo, useRef, useState, type ReactNode, type RefObject } from "react";
import { Check, ChevronDown, CloudDownload, CopyPlus, ListChecks, Users } from "lucide-react";
import { ROSTER_CHANGED_EVENT } from "../../utils/apiCache";
import { myUsername, syllabusApi, type GiveResult, type Person, type Source } from "./api";
import type { Notify } from "./SyllabusActions";
import { firstName, matcher, plural } from "./tree";
import { gotSyllabus } from "./useSyllabuses";
import { Avatar, buttonSmall, Popover, SearchBox, Spinner } from "./ui";

export interface Staff { teacher: boolean; admin: boolean } // a verified teacher, an admin

// ==========================================
// WHO IT CAN BE FOR
// ==========================================
let loaded: { of: string; students: Person[] } | null = null; // so the names are there at once next time

// The students of the teacher who is signed in; null until they are loaded
const useRoster = (on: boolean) => {
  const [students, setStudents] = useState(loaded?.of === myUsername() ? loaded.students : null);
  useEffect(() => {
    if (!on) return;
    const load = async () => {
      try {
        const res = await fetch(`${import.meta.env.VITE_API}my-students/${encodeURIComponent(myUsername())}`);
        const list: Person[] = res.ok ? await res.json() : [];
        const next = list.map((s) => ({ username: s.username, name: s.name || s.username, photo: s.photo || "" }));
        if (res.ok) loaded = { of: myUsername(), students: next };
        setStudents(next);
      } catch {
        setStudents((now) => now || []);
      }
    };
    load();
    window.addEventListener(ROSTER_CHANGED_EVENT, load);
    return () => window.removeEventListener(ROSTER_CHANGED_EVENT, load);
  }, [on]);
  return on ? students : null;
};

export interface People { list: Person[]; students: Person[]; ready: boolean } // list: also yourself

/**
 * Everyone a teacher or admin can add for: themselves, whoever's page is open, their students.
 * Null for people who add only for themselves, also an admin without students.
 */
export const usePeople = ({ teacher, admin }: Staff, owner?: Person): People | null => {
  const roster = useRoster(teacher || admin);
  return useMemo(() => {
    if (!teacher && !admin) return null;
    const me: Person = { username: myUsername(), name: "Me", photo: localStorage.getItem("Photo") || "" };
    const students = roster || [];
    const visited = owner && ![me, ...students].some((p) => p.username === owner.username) ? [owner] : [];
    const list = [me, ...visited, ...students];
    return teacher || list.length > 1 ? { list, students, ready: Boolean(roster) } : null;
  }, [teacher, admin, roster, owner?.username, owner?.name]);
};

/** The same people without some of them, e.g. the one a copy is made from */
export const without = (people: People, username: string): People => {
  const others = (list: Person[]) => list.filter((p) => p.username !== username);
  return { ...people, list: others(people.list), students: others(people.students) };
};

// ==========================================
// ADDING
// ==========================================
export interface Added { results: GiveResult[]; error: string } // error: it worked for some, not for everyone

export const addTo = async (source: Source, usernames: string[], subjects?: string[]): Promise<Added> => {
  const me = myUsername();
  const students = usernames.filter((username) => username !== me);
  const results: GiveResult[] = [];
  let error = "";
  const run = async (add: () => Promise<GiveResult[]>) => {
    try {
      results.push(...(await add()));
    } catch (err) {
      error = (err as Error).message;
    }
  };
  if (usernames.includes(me)) await run(async () => [{ ...(await syllabusApi.add(source, subjects)), username: me }]);
  if (students.length) await run(async () => (await syllabusApi.give(source, students, subjects)).results);
  if (!results.length) throw new Error(error);
  gotSyllabus(results.map((r) => r.username));
  return { results, error };
};

// "you, Ited and Riya", "you and 5 students"
const namesOf = (results: GiveResult[]) => {
  const me = myUsername();
  const students = results.filter((r) => r.username !== me).map((r) => firstName(r.name));
  const names = [...(students.length < results.length ? ["you"] : []), ...(students.length > 3 ? [plural(students.length, "student")] : students)];
  return names.length > 1 ? `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}` : names[0];
};

export const addedText = (syllabus: string, { results, error }: Added) => {
  const mine = (r: GiveResult) => r.username === myUsername();
  const got = results.filter((r) => r.result !== "already");
  const had = results.filter((r) => r.result === "already");
  const who = had.length ? namesOf(had) : "";
  return [
    got.length === 1 ? `${syllabus} is ${mine(got[0]) ? "in your" : `now in ${firstName(got[0].name)}'s`} tracker.` : got.length > 1 && `Added for ${namesOf(got)}.`,
    had.length > 0 && `${who[0].toUpperCase()}${who.slice(1)} already ${had.length === 1 && !mine(had[0]) ? "has" : "have"} it.`,
    error && `It didn't work for everyone: ${error}`,
  ].filter(Boolean).join(" ");
};

// ==========================================
// THE LIST OF PEOPLE
// ==========================================
const nameFor = (username: string, people: People) =>
  (username === myUsername() ? "My Tracker" : firstName(people.list.find((p) => p.username === username)?.name || username));

// "My Tracker", "Ited", "2 students", "3 people" (when you are one of them)
const placeText = (usernames: string[], people: People) =>
  (usernames.length === 1 ? nameFor(usernames[0], people) : usernames.includes(myUsername()) ? `${usernames.length} people` : `${usernames.length} students`);

const Option = ({ on, icon, name, hint, one, onClick }: { on: boolean; icon: ReactNode; name: string; hint?: ReactNode; one?: boolean; onClick: () => void }) => (
  <button type="button" role={one ? "radio" : "checkbox"} aria-checked={on} onClick={onClick} className={`w-full flex items-center gap-3 px-2.5 py-2 rounded-2xl text-left transition ${on ? "bg-blue-50" : "hover:bg-slate-50 active:bg-slate-100"}`}>
    {icon}
    <span className="flex-1 min-w-0">
      <span className="block text-[15px] font-bold text-gray-800 truncate">{name}</span>
      {hint && <span className="block text-xs text-gray-400 truncate">{hint}</span>}
    </span>
    <span className={`w-6 h-6 rounded-full border-2 flex items-center justify-center shrink-0 transition ${on ? "bg-brand-blue border-brand-blue text-white" : "border-gray-300"}`}>{on && <Check size={14} strokeWidth={4} />}</span>
  </button>
);

/** `one`: only one person can be chosen, and choosing closes the list */
export const PeopleList = ({ title, subtitle, anchor, people, picked, has, one = false, action, onPick, onDone, onClose }: {
  title: string; subtitle?: string; anchor: RefObject<HTMLElement | null>; people: People; picked: string[]; has?: Set<string>; one?: boolean;
  action?: (place: string) => ReactNode; onPick: (usernames: string[]) => void; onDone?: (usernames: string[]) => void; onClose: () => void;
}) => {
  const [query, setQuery] = useState("");
  const matches = matcher(query);
  const { list, students, ready } = people;
  const shown = list.filter((p) => matches(p.name, p.username));
  const all = students.every((s) => picked.includes(s.username));
  const pick = (username: string) => {
    if (!one) return onPick(picked.includes(username) ? picked.filter((p) => p !== username) : [...picked, username]);
    onPick([username]);
    onClose();
  };
  const pickAll = () => {
    const names = students.map((s) => s.username);
    onPick([...picked.filter((p) => !names.includes(p)), ...(all ? [] : names)]);
  };
  const option = (p: Person) => (
    <Option
      key={p.username} one={one} on={picked.includes(p.username)} icon={<Avatar person={p} size={36} />} name={p.name} onClick={() => pick(p.username)}
      // Two children can have the same name
      hint={[list.some((other) => other !== p && other.name === p.name) && `@${p.username}`, has?.has(p.username) && `Already in ${p.username === myUsername() ? "your" : "their"} tracker`].filter(Boolean).join(" · ")}
    />
  );
  return (
    <Popover
      title={title} subtitle={subtitle} anchor={anchor} onClose={onClose}
      footer={action && (
        <button type="button" onClick={() => onDone?.(picked)} disabled={!picked.length} className="w-full inline-flex items-center justify-center gap-2 px-5 py-3 rounded-full bg-brand-orange text-white text-sm font-bold hover:brightness-95 transition active:scale-[0.98] disabled:bg-gray-100 disabled:text-gray-400 disabled:pointer-events-none">
          {picked.length ? action(placeText(picked, people)) : "Choose who"}
        </button>
      )}
    >
      {list.length > 7 && <SearchBox value={query} onChange={setQuery} placeholder="Search students" className="mb-2" />}
      <div role={one ? "radiogroup" : "group"} aria-label={title} className="space-y-0.5">
        {shown.filter((p) => !students.includes(p)).map(option)}
        {!one && students.length > 1 && !query.trim() && (
          <Option
            on={all} name="All my students" hint={plural(students.length, "student")} onClick={pickAll}
            icon={<span className="w-9 h-9 rounded-full bg-orange-50 text-brand-orange flex items-center justify-center shrink-0"><Users size={18} /></span>}
          />
        )}
        {shown.filter((p) => students.includes(p)).map(option)}
      </div>
      {!ready ? <div className="flex justify-center py-4"><Spinner size={20} className="text-brand-orange" /></div>
        : list.length < 2 ? <p className="text-xs text-gray-500 px-2.5 pt-2 pb-1">Your students show here once you add them in My Students.</p>
          : !shown.length && <p className="text-sm text-gray-500 text-center py-6">Nobody with this name.</p>}
    </Popover>
  );
};

// ==========================================
// THE BUTTONS
// ==========================================
const LOOKS = {
  orange: "bg-brand-orange text-white divide-white/30 shadow-md shadow-black/15",
  blue: "bg-brand-blue text-white divide-white/25 shadow-md shadow-brand-blue/20",
  white: "bg-white text-gray-900 divide-gray-200 shadow-md shadow-black/10",
};

/**
 * "Add to My Tracker ▾". The name on the button is always who gets it. A tap on ▾ chooses other
 * people; they stay chosen for the next syllabus.
 */
export const AddToButton = ({ people, start, to, onTo, has, syllabus, verb = "Add", look = "orange", busy = false, done = false, onAdd, onOpen, className = "" }: {
  people: People; start: string; // who it is for until someone else is chosen
  to: string[] | null; onTo: (usernames: string[]) => void; // null = nobody was chosen yet
  has?: Set<string>; syllabus: string; verb?: "Add" | "Copy"; look?: "orange" | "blue"; busy?: boolean; done?: boolean;
  onAdd: (usernames: string[]) => void;
  onOpen?: () => void; // the person it is for has all of it: opens their tracker instead
  className?: string;
}) => {
  const [choosing, setChoosing] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const known = to?.filter((username) => people.list.some((p) => p.username === username)) || [];
  const target = known.length ? known : [start];
  const open = target.length === 1 && target[0] === start && onOpen;
  const part = "inline-flex items-center justify-center gap-2 text-sm font-bold whitespace-nowrap transition hover:brightness-95 active:brightness-90 disabled:pointer-events-none";
  if (done) return <span role="status" className={`${part} min-h-11 px-6 rounded-full bg-green-500 text-white ${className}`}><Check size={17} strokeWidth={3} /> Added</span>;
  return (
    <div ref={box} className={`inline-flex items-stretch min-h-11 rounded-full divide-x ${LOOKS[open ? "white" : look]} ${className}`}>
      <button type="button" onClick={() => (open ? open() : onAdd(target))} disabled={busy} className={`${part} flex-1 min-w-0 pl-5 pr-4 rounded-l-full bg-inherit`}>
        {busy ? <Spinner size={17} /> : open ? <ListChecks size={17} className="shrink-0" /> : verb === "Copy" ? <CopyPlus size={17} className="shrink-0" /> : <CloudDownload size={17} className="shrink-0" />}
        <span className="truncate max-w-56">{open ? "Open in tracker" : `${verb} to ${placeText(target, people)}`}</span>
      </button>
      <button
        type="button" onClick={() => setChoosing(!choosing)} disabled={busy} aria-haspopup="dialog" aria-expanded={choosing} title="Choose who gets it" aria-label="Choose who gets it"
        className={`${part} pl-2.5 pr-3.5 rounded-r-full bg-inherit`}
      >
        <ChevronDown size={18} strokeWidth={2.5} className={`transition-transform ${choosing ? "rotate-180" : ""}`} />
      </button>
      {choosing && (
        <PeopleList
          title={`${verb} to`} subtitle={syllabus} anchor={box} people={people} has={has} onClose={() => setChoosing(false)}
          // Nobody is ticked for a teacher at their own page: they open the list to choose someone else
          picked={to ? known : start === myUsername() ? [] : [start]} onPick={onTo}
          action={(place) => `${verb} to ${place}`} onDone={(usernames) => { setChoosing(false); onAdd(usernames); }}
        />
      )}
    </div>
  );
};

/** "Copy to ▾" for a syllabus that is in someone's tracker already */
export const CopyToButton = ({ source, syllabus, people, notify }: {
  source: Source; syllabus: string; people: People; notify: Notify;
}) => {
  const [choosing, setChoosing] = useState(false);
  const [picked, setPicked] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const button = useRef<HTMLButtonElement>(null);
  const copy = async (usernames: string[]) => {
    setChoosing(false);
    setBusy(true);
    try {
      const added = await addTo(source, usernames);
      notify(addedText(syllabus, added), added.error ? "error" : "success");
      setPicked([]);
    } catch (err) {
      notify((err as Error).message, "error");
    } finally {
      setBusy(false);
    }
  };
  return (
    <>
      <button ref={button} type="button" onClick={() => setChoosing(!choosing)} disabled={busy} aria-haspopup="dialog" aria-expanded={choosing} className={buttonSmall}>
        {busy ? <Spinner size={15} /> : <CopyPlus size={15} />}Copy to<ChevronDown size={14} strokeWidth={2.5} className="-mr-0.5" />
      </button>
      {choosing && (
        <PeopleList
          title="Copy to" subtitle={syllabus} anchor={button} people={people} picked={picked} onPick={setPicked} onClose={() => setChoosing(false)}
          action={(place) => `Copy to ${place}`} onDone={copy}
        />
      )}
    </>
  );
};
