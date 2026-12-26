// The Explorer: look around in everything there is to learn before choosing any of it.
// Start with a subject, a class or an exam, or search for a topic to see everywhere it is taught.
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import {
  ArrowRight, Atom, BookOpen, BookOpenText, Brain, BriefcaseBusiness, Calculator, Check, ChevronRight, Cog, Dices, DoorOpen, FlaskConical, Globe, GraduationCap, Hourglass,
  Landmark, Languages, Laptop, Leaf, MapPinned, Mountain, Pi, Plane, Presentation, ReceiptIndianRupee, RefreshCw, School, Shapes, Shield, Stethoscope, TrendingUp, Trophy,
} from "lucide-react";
import EmptyState from "../EmptyState";
import type { FoundIn, LibraryItem, Syllabus } from "./api";
import { byCategory, sizeText, useTopicSearch } from "./library";
import { listed, plural, statsOf, subjectsOf } from "./tree";
import { buttonPrimary, buttonSmall, Chip, Loading, SearchBox, Spinner } from "./ui";

const SUBJECTS = [
  { name: "Maths", icon: Pi }, { name: "Physics", icon: Atom }, { name: "Chemistry", icon: FlaskConical }, { name: "Biology", icon: Leaf },
  { name: "Computers", icon: Laptop }, { name: "English", icon: BookOpenText }, { name: "Hindi", icon: Languages }, { name: "History", icon: Hourglass },
  { name: "Geography", icon: Mountain }, { name: "Economics", icon: TrendingUp }, { name: "Accounts", icon: ReceiptIndianRupee }, { name: "Psychology", icon: Brain },
];
const IDEAS = ["Photosynthesis", "Solar system", "Trigonometry", "World War 2", "Constitution", "Money"];
// Found through the descriptions in the library ("To become a doctor or dentist: ...")
const JOBS = ["Doctor", "Engineer", "Scientist", "Pilot", "Lawyer", "Teacher", "IAS officer", "Army officer", "Police officer", "Architect", "Designer", "Banker", "Chartered accountant", "Chef"];
const GROUP_ICONS: Record<string, typeof Globe> = {
  "NIOS": School, "Cambridge (IGCSE)": Globe, "School entrance": DoorOpen, "Olympiads": Trophy, "Engineering": Cog, "Medical and science": Stethoscope,
  "State entrance tests": MapPinned, "College entrance": GraduationCap, "Commerce": Calculator, "Study abroad": Plane, "Defence": Shield,
  "UPSC and state services": Landmark, "Government jobs": BriefcaseBusiness, "Teaching": Presentation,
};
const TINTS = ["bg-blue-50 text-brand-blue", "bg-orange-50 text-brand-orange", "bg-emerald-50 text-emerald-600", "bg-violet-50 text-violet-600", "bg-rose-50 text-rose-500"];
const grid = "grid gap-3 grid-cols-[repeat(auto-fill,minmax(min(100%,18rem),1fr))]";

export const syllabuses = (count: number) => plural(count, "syllabus", "syllabuses");

interface ExploreProps {
  items: LibraryItem[] | null; error: string; onRetry: () => void;
  who: string; // the student this is for; "" = the person looking
  have: Set<string>; // library syllabuses they already have
  mine: Syllabus[]; // a teacher's own, to give to the student
  group: string; find: string; // from the address
  onFind: (words: string) => void; onGroup: (name: string) => void;
  onOpen: (libraryId: string, topicId?: string) => void; onOpenMine: (syllabusId: string) => void;
  before: ReactNode; after: ReactNode; // buttons left and right of the search
}

export const Explore = ({ items, error, onRetry, find, onFind, before, after, ...rest }: ExploreProps) => {
  const [text, setText] = useState(find);
  const sent = useRef(find);
  const timer = useRef(0);

  // Back, or a tapped suggestion, changes the address first
  useEffect(() => {
    if (find === sent.current) return;
    window.clearTimeout(timer.current);
    sent.current = find;
    setText(find);
  }, [find]);
  useEffect(() => () => window.clearTimeout(timer.current), []);

  const type = (next: string) => {
    setText(next);
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => {
      const words = next.trim();
      if (words === sent.current) return;
      sent.current = words;
      onFind(words);
    }, next ? 300 : 0);
  };

  return (
    <>
      <div className="sticky -top-4 md:-top-7 z-30 bg-white -mx-4 px-4 md:-mx-8 md:px-8 -mt-3 md:-mt-4 py-3 mb-2 flex items-center gap-2 sm:gap-3">
        {before}
        {/* The search key on a phone's keyboard puts the keyboard away */}
        <form className="flex-1 min-w-0" onSubmit={(e) => { e.preventDefault(); (document.activeElement as HTMLElement)?.blur(); }}>
          <SearchBox value={text} onChange={type} placeholder="Topic, class or exam" className="[&_input]:rounded-full! [&_input]:py-3!" />
        </form>
        {after}
      </div>
      {!items ? (
        error ? <EmptyState icon={<RefreshCw />} title="Couldn't load the library" text={error} action={<button type="button" onClick={onRetry} className={buttonPrimary}>Try again</button>} /> : <Loading />
      ) : find ? <Results words={find} items={items} {...rest} />
        : rest.group ? <Group items={items} {...rest} />
          : <Home items={items} onFind={onFind} {...rest} />}
    </>
  );
};

type PageProps = Omit<ExploreProps, "items" | "error" | "onRetry" | "find" | "onFind" | "before" | "after"> & { items: LibraryItem[] };

const Title = ({ children }: { children: ReactNode }) => <h2 className="text-[11px] font-black text-gray-400 uppercase tracking-widest mb-3">{children}</h2>;

// ==========================================
// EVERYTHING
// ==========================================
const Home = ({ items, who, have, mine, onFind, onGroup, onOpen, onOpenMine }: PageProps & { onFind: (words: string) => void }) => {
  const groups = useMemo(() => byCategory(items), [items]);
  const total = items.reduce((sum, item) => sum + item.topics, 0);
  const surprise = () => {
    const full = items.filter((item) => item.topics);
    if (full.length) onOpen(full[Math.floor(Math.random() * full.length)]._id, "any");
  };
  return (
    <>
      <section className="rounded-3xl border border-gray-100 bg-linear-to-br from-blue-50 via-white to-orange-50 px-5 py-6 sm:px-8 sm:py-9">
        <h1 className="font-display text-2xl sm:text-4xl font-bold text-gray-900 leading-tight">{who ? `What should ${who} learn?` : "What do you want to learn?"}</h1>
        <p className="text-sm sm:text-base text-gray-600 mt-2">Look around first. {syllabuses(items.length)} with {plural(total, "topic")}, from LKG to civil services.</p>
        <div className="flex sm:flex-wrap gap-2 mt-5 overflow-x-auto sm:overflow-visible overscroll-x-contain scrollbar-hide -mx-5 px-5 sm:mx-0 sm:px-0">
          <Chip active={false} onClick={surprise}><Dices size={14} className="text-brand-orange" /> Surprise me</Chip>
          {IDEAS.map((idea) => <Chip key={idea} active={false} onClick={() => onFind(idea)}>{idea}</Chip>)}
        </div>
      </section>

      <section className="@container mt-8">
        <Title>By subject</Title>
        <div className="grid grid-cols-4 @lg:grid-cols-6 @4xl:grid-cols-12 gap-x-1 gap-y-3">
          {SUBJECTS.map(({ name, icon: Icon }, i) => (
            <button key={name} type="button" onClick={() => onFind(name)} className="group flex flex-col items-center gap-1.5 py-1">
              <span className={`w-12 h-12 sm:w-14 sm:h-14 rounded-2xl flex items-center justify-center transition group-hover:scale-105 ${TINTS[i % TINTS.length]}`}><Icon size={24} /></span>
              <span className="text-[11px] sm:text-xs font-bold text-gray-700">{name}</span>
            </button>
          ))}
        </div>
      </section>

      <section className="mt-8">
        <Title>By dream job</Title>
        <div className="flex sm:flex-wrap gap-2 overflow-x-auto sm:overflow-visible overscroll-x-contain scrollbar-hide -mx-4 px-4 pb-1 sm:mx-0 sm:px-0">
          {JOBS.map((job) => <Chip key={job} active={false} onClick={() => onFind(job)}>{job}</Chip>)}
        </div>
      </section>

      {mine.length > 0 && (
        <section className="mt-8">
          <Title>From my own syllabuses</Title>
          <div className={grid}>
            {mine.map((s) => <Card key={s._id} name={s.name} contents={subjectsOf(s.topics).map((t) => t.title)} size={plural(statsOf(s.topics).total, "topic")} onClick={() => onOpenMine(s._id)} />)}
          </div>
        </section>
      )}

      <section className="mt-8">
        <Title>By class or exam</Title>
        <div className={grid}>
          {groups.map(([name, list], i) => <GroupTile key={name} name={name} items={list} tint={TINTS[i % TINTS.length]} have={have} onGroup={onGroup} onOpen={onOpen} />)}
        </div>
      </section>
    </>
  );
};

// "NIOS Class 7" inside the NIOS group is just "Class 7"
const shortName = (item: LibraryItem) => {
  const rest = item.name.slice(item.category.split(" ")[0].length + 1);
  return /^(LKG|UKG|Class|Grade)\b/.test(rest) ? rest : item.name;
};

const NameChip = ({ item, name, have, onOpen }: { item: LibraryItem; name: string; have: Set<string>; onOpen: (libraryId: string) => void }) => (
  <button type="button" onClick={() => onOpen(item._id)} title={item.name} className="inline-flex items-center gap-1 max-w-full px-2.5 py-1.5 rounded-full bg-slate-50 border border-gray-100 text-xs font-bold text-gray-600 hover:border-brand-blue hover:text-brand-blue transition">
    {have.has(item._id) && <Check size={12} strokeWidth={4} className="text-green-500 shrink-0" />}<span className="truncate">{name}</span>
  </button>
);

const GroupTile = ({ name, items, tint, have, onGroup, onOpen }: {
  name: string; items: LibraryItem[]; tint: string; have: Set<string>; onGroup: (name: string) => void; onOpen: (libraryId: string) => void;
}) => {
  const Icon = GROUP_ICONS[name] || Shapes;
  // As many names as fit in a few lines
  let letters = 0;
  const shown = items.filter((item, i) => (letters += shortName(item).length + 4) < 150 || i < 3);
  return (
    <div className="rounded-3xl border border-gray-200 bg-white p-4 hover:border-gray-300 hover:shadow-sm transition">
      <button type="button" onClick={() => onGroup(name)} className="group w-full flex items-center gap-3 text-left">
        <span className={`w-11 h-11 rounded-2xl flex items-center justify-center shrink-0 ${tint}`}><Icon size={21} /></span>
        <span className="flex-1 min-w-0">
          <span className="block font-bold text-gray-900 leading-snug group-hover:text-brand-blue transition">{name}</span>
          <span className="block text-xs text-gray-500">{syllabuses(items.length)}</span>
        </span>
        <ArrowRight size={17} className="text-gray-300 group-hover:text-brand-blue shrink-0 transition" />
      </button>
      <div className="flex flex-wrap gap-1.5 mt-3.5">
        {shown.map((item) => <NameChip key={item._id} item={item} name={shortName(item)} have={have} onOpen={onOpen} />)}
        {shown.length < items.length && <button type="button" onClick={() => onGroup(name)} className="px-2 py-1.5 text-xs font-bold text-brand-blue hover:underline">+{items.length - shown.length} more</button>}
      </div>
    </div>
  );
};

// ==========================================
// ONE GROUP
// ==========================================
const Card = ({ name, text, contents, size, added = false, onClick }: { name: string; text?: string; contents: string[]; size: string; added?: boolean; onClick: () => void }) => (
  <button type="button" onClick={onClick} className="group flex flex-col items-start text-left rounded-3xl border border-gray-200 bg-white p-4 hover:border-brand-blue hover:shadow-sm transition min-w-0">
    <span className="w-full flex items-start gap-2">
      <span className="flex-1 min-w-0 font-bold text-gray-900 leading-snug group-hover:text-brand-blue transition wrap-break-word">{name}</span>
      {added ? <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-green-50 text-green-600 text-[10px] font-bold shrink-0"><Check size={11} strokeWidth={4} /> Added</span>
        : <ChevronRight size={17} className="text-gray-300 mt-0.5 shrink-0" />}
    </span>
    {text && <span className="text-xs text-gray-500 leading-relaxed mt-1">{text}</span>}
    {contents.length > 0 && <span className="text-xs font-medium text-gray-700 leading-relaxed mt-2 line-clamp-2">{listed(contents)}</span>}
    <span className="text-[11px] font-bold text-gray-400 mt-auto pt-2.5">{size}</span>
  </button>
);

const LibraryCard = ({ item, have, onOpen }: { item: LibraryItem; have: Set<string>; onOpen: (libraryId: string) => void }) => (
  <Card name={item.name} text={item.description} contents={item.contents} size={sizeText(item)} added={have.has(item._id)} onClick={() => onOpen(item._id)} />
);

const Group = ({ items, group, have, onOpen }: PageProps) => {
  const list = items.filter((item) => item.category === group);
  const Icon = GROUP_ICONS[group] || Shapes;
  return (
    <>
      <div className="flex items-center gap-4 mt-3 mb-6">
        <span className="w-14 h-14 rounded-2xl bg-orange-50 text-brand-orange flex items-center justify-center shrink-0"><Icon size={27} /></span>
        <div className="min-w-0">
          <h1 className="font-display text-xl md:text-3xl font-bold text-gray-900 leading-tight">{group}</h1>
          <p className="text-sm font-medium text-gray-500 mt-0.5">{syllabuses(list.length)}, {plural(list.reduce((sum, item) => sum + item.topics, 0), "topic")}</p>
        </div>
      </div>
      {list.length ? <div className={grid}>{list.map((item) => <LibraryCard key={item._id} item={item} have={have} onOpen={onOpen} />)}</div>
        : <p className="text-sm text-gray-500 text-center py-12">There is nothing in this group any more.</p>}
    </>
  );
};

// ==========================================
// A SEARCH: syllabuses with these words in their name, then topics
// ==========================================
const NAMES_SHOWN = 6;

const Results = ({ words, items, have, onOpen }: PageProps & { words: string }) => {
  const { data, error, busy } = useTopicSearch(words);
  const [category, setCategory] = useState("");
  const [allNames, setAllNames] = useState(false);
  useEffect(() => { setCategory(""); setAllNames(false); }, [words]);

  const named = useMemo(() => items.filter((item) => data?.named.includes(item._id)), [items, data]);
  const found = useMemo(() => data?.results || [], [data]);
  const categories = useMemo(() => {
    const counts = new Map<string, number>();
    found.forEach((r) => counts.set(r.category, (counts.get(r.category) || 0) + 1));
    return [...counts];
  }, [found]);
  const shown = category ? found.filter((r) => r.category === category) : found;

  if (!data && !error) return <Loading />;
  const first = allNames ? named : named.slice(0, NAMES_SHOWN);
  return (
    <div className={`transition-opacity ${busy && data ? "opacity-50" : ""}`}>
      {named.length > 0 && (
        <section className="mt-2 mb-8">
          <Title>Classes and exams</Title>
          {/* Someone who looks for a topic wants to see the topics first */}
          {data?.exact ? <div className="flex flex-wrap gap-1.5">{first.map((item) => <NameChip key={item._id} item={item} name={item.name} have={have} onOpen={onOpen} />)}</div>
            : <div className={grid}>{first.map((item) => <LibraryCard key={item._id} item={item} have={have} onOpen={onOpen} />)}</div>}
          {!allNames && named.length > NAMES_SHOWN && <button type="button" onClick={() => setAllNames(true)} className={`${buttonSmall} mt-3`}>Show all {named.length}</button>}
        </section>
      )}

      {!data ? <p className="text-sm text-gray-500 text-center py-12">{error}</p> : found.length > 0 ? (
        <section className="mt-2">
          <Title>{data.share < 1 ? "Closest topics" : `Taught in ${syllabuses(found.length)}`}</Title>
          {categories.length > 1 && (
            <div className="flex gap-2 mb-4 overflow-x-auto overscroll-x-contain scrollbar-hide -mx-4 px-4 pb-1 sm:mx-0 sm:px-0 sm:flex-wrap sm:overflow-visible">
              <Chip active={!category} onClick={() => setCategory("")}>All</Chip>
              {categories.map(([name, count]) => (
                <Chip key={name} active={category === name} onClick={() => setCategory(category === name ? "" : name)}>{name}<span className={category === name ? "text-slate-300" : "text-gray-400"}>{count}</span></Chip>
              ))}
            </div>
          )}
          <div className="grid gap-3 grid-cols-[repeat(auto-fill,minmax(min(100%,22rem),1fr))]">
            {shown.map((r) => <FoundCard key={r._id} found={r} added={have.has(r._id)} onOpen={onOpen} />)}
          </div>
        </section>
      ) : !named.length && (
        <EmptyState icon={<BookOpen />} title={`Nothing found for "${words}"`} text="Try another word, or make your own syllabus for it." />
      )}
    </div>
  );
};

const TOPICS_SHOWN = 3;

const FoundCard = ({ found, added, onOpen }: { found: FoundIn; added: boolean; onOpen: (libraryId: string, topicId?: string) => void }) => {
  const [all, setAll] = useState(false);
  const topics = all ? found.topics : found.topics.slice(0, TOPICS_SHOWN);
  const hidden = found.count - topics.length;
  return (
    <div className="rounded-2xl border border-gray-200 bg-white overflow-hidden">
      <button type="button" onClick={() => onOpen(found._id)} className="group w-full flex items-center gap-2 px-4 py-2.5 bg-slate-50 text-left">
        <span className="flex-1 min-w-0 text-sm font-bold text-gray-900 leading-snug group-hover:text-brand-blue transition">{found.name}</span>
        {added && <Check size={14} strokeWidth={4} className="text-green-500 shrink-0" />}
        <span className="text-[11px] text-gray-400 shrink-0 max-w-28 truncate">{found.category}</span>
      </button>
      {topics.map((topic) => (
        <button key={topic._id} type="button" onClick={() => onOpen(found._id, topic._id)} className="group w-full flex items-center gap-2 px-4 py-2.5 border-t border-gray-100 text-left hover:bg-blue-50/50 transition">
          <span className="flex-1 min-w-0">
            <span className="block text-sm font-bold text-gray-700 leading-snug group-hover:text-brand-blue transition wrap-break-word">{topic.title}</span>
            <span className="block text-xs text-gray-400 mt-0.5 wrap-break-word">
              {[topic.path.length ? topic.path.join(" › ") : "Whole subject", topic.inside > 0 && plural(topic.inside, "topic")].filter(Boolean).join(" · ")}
            </span>
            {topic.contents.length > 0 && <span className="text-xs text-gray-600 leading-relaxed mt-1 line-clamp-2">{listed(topic.contents)}</span>}
          </span>
          <ChevronRight size={15} className="text-gray-300 shrink-0" />
        </button>
      ))}
      {hidden > 0 && (
        <button type="button" onClick={() => (all || topics.length === found.topics.length ? onOpen(found._id) : setAll(true))} className="w-full px-4 py-2.5 border-t border-gray-100 text-left text-xs font-bold text-brand-blue hover:bg-blue-50/50 transition">
          {hidden} more
        </button>
      )}
    </div>
  );
};

// ==========================================
// WHERE ELSE IS THIS TOPIC TAUGHT? (under a topic, inside a syllabus)
// ==========================================
const ALSO_SHOWN = 5;

export const AlsoTaught = ({ title, not, onOpen, onAll }: {
  title: string; not: string; onOpen: (libraryId: string, topicId: string) => void; onAll: () => void;
}) => {
  const { data, error } = useTopicSearch(title, not);
  // Only half of the words is a different topic
  const found = data && data.share > 0.6 ? data.results : [];
  return (
    <div className="px-4 py-3 bg-blue-50/60 border-y border-blue-100">
      {!data ? <p className="text-xs font-medium text-gray-500 flex items-center gap-2">{error || <><Spinner size={14} className="text-brand-blue" /> Looking in the whole library…</>}</p>
        : !found.length ? <p className="text-xs font-medium text-gray-500">Only taught here.</p> : (
          <>
            <p className="text-[11px] font-black text-gray-400 uppercase tracking-widest mb-1.5">Also taught in</p>
            {found.slice(0, ALSO_SHOWN).map((r) => (
              <button key={r._id} type="button" onClick={() => onOpen(r._id, r.topics[0]._id)} className="group w-full flex items-center gap-2 py-1.5 text-left">
                <span className="flex-1 min-w-0">
                  <span className="block text-sm font-bold text-brand-blue leading-snug group-hover:underline">{r.name}</span>
                  <span className="block text-xs text-gray-500 wrap-break-word">{[...r.topics[0].path, r.topics[0].title].join(" › ")}</span>
                </span>
                <ChevronRight size={15} className="text-gray-300 shrink-0" />
              </button>
            ))}
            {found.length > ALSO_SHOWN && <button type="button" onClick={onAll} className="mt-1 text-xs font-bold text-brand-blue hover:underline">All {syllabuses(found.length)}</button>}
          </>
        )}
    </div>
  );
};
