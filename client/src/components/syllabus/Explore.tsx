// The Explorer's pages to look around in everything there is to learn, before choosing any of it:
// the start page with subjects, classes, dream jobs and questions, one group, and a search that
// shows everywhere a topic is taught.
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { BookOpen, Check, ChevronRight, Dices, RefreshCw } from "lucide-react";
import { wheelScrollX } from "../../utils/wheelScrollX";
import EmptyState from "../EmptyState";
import type { FoundIn, LibraryItem, Syllabus } from "./api";
import { byCategory, sizeText, useTopicSearch } from "./library";
import { AppIcon, CLASSES, groupLook, JOBS, QUESTIONS, SUBJECTS, syllabusLook, TASTERS, tileFor, type Look } from "./looks";
import { listed, plural, statsOf, subjectsOf } from "./tree";
import { buttonPrimary, buttonSmall, Chip, Loading, SearchBox, Spinner } from "./ui";

export const syllabuses = (count: number) => plural(count, "syllabus", "syllabuses");

// The search box at the top of all these pages
export const ExploreSearch = ({ find, onFind }: { find: string; onFind: (words: string) => void }) => {
  const [text, setText] = useState(find);
  const sent = useRef(find);
  const timer = useRef(0);

  // Back, or something that was tapped, changes the address first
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
    // The search key on a phone's keyboard puts the keyboard away
    <form className="flex-1 min-w-0 max-w-2xl" onSubmit={(e) => { e.preventDefault(); (document.activeElement as HTMLElement)?.blur(); }}>
      <SearchBox value={text} onChange={type} placeholder="Topic, class or exam" className="[&_input]:rounded-full! short:[&_input]:py-1.5!" />
    </form>
  );
};

interface PageProps {
  items: LibraryItem[];
  who: string; // the student this is for; "" = the person looking
  have: Set<string>; // library syllabuses they already have
  mine: Syllabus[]; // a teacher's own, to give to the student
  onFind: (words: string) => void; onGroup: (name: string) => void;
  onOpen: (libraryId: string, topicId?: string) => void; onOpenMine: (syllabusId: string) => void;
}

export const Explore = ({ items, error, onRetry, group, find, ...rest }: Omit<PageProps, "items"> & {
  items: LibraryItem[] | null; error: string; onRetry: () => void; group: string; find: string; // from the address
}) => {
  if (!items) {
    return error ? <EmptyState icon={<RefreshCw />} title="Couldn't load the library" text={error} action={<button type="button" onClick={onRetry} className={buttonPrimary}>Try again</button>} /> : <Loading />;
  }
  return find ? <Results words={find} items={items} {...rest} /> : group ? <Group group={group} items={items} {...rest} /> : <Home items={items} {...rest} />;
};

// ==========================================
// THE START PAGE
// ==========================================
export const SectionTitle = ({ children, more }: { children: ReactNode; more?: ReactNode }) => (
  <h2 className="font-display text-[1.375rem] sm:text-3xl font-bold leading-tight text-gray-900 mb-5 sm:mb-8">{children} {more && <span className="inline-block text-gray-400">{more}</span>}</h2>
);

// Phones: rows that go on to the side, out to the edges of the screen
const sideways = "grid grid-flow-col gap-3 overflow-x-auto overscroll-x-contain scrollbar-hide snap-x scroll-px-5 -mx-5 px-5 pt-1 pb-6 -mb-6 @2xl:m-0 @2xl:p-0 @2xl:overflow-visible @2xl:grid-flow-row @2xl:auto-cols-auto";
const lift = "transition duration-300 ease-out motion-safe:hover:-translate-y-1 motion-safe:active:translate-y-0 active:scale-95";
export const grid = "grid gap-4 sm:gap-5 grid-cols-[repeat(auto-fill,minmax(min(100%,18rem),1fr))]";

const FAN = ["-rotate-15 translate-y-5", "-rotate-10 translate-y-2", "-rotate-5", "-translate-y-1", "rotate-5", "rotate-10 translate-y-2", "rotate-15 translate-y-5"];

const Home = ({ items, who, have, mine, onFind, onGroup, onOpen, onOpenMine }: PageProps) => {
  const groups = useMemo(() => byCategory(items), [items]);
  const total = items.reduce((sum, item) => sum + item.topics, 0);
  const surprise = () => {
    const full = items.filter((item) => item.topics);
    if (full.length) onOpen(full[Math.floor(Math.random() * full.length)]._id, "any");
  };
  return (
    <div className="@container space-y-14 sm:space-y-20">
      <section className="text-center pt-6 sm:pt-10">
        <div className="flex justify-center gap-1.5 sm:gap-3 mb-8 sm:mb-10">
          {TASTERS.map((idea, i) => (
            <span key={idea.name} className={`flex-1 max-w-11 @2xl:max-w-17 ${FAN[i]}`}>
              <button type="button" onClick={() => onFind(idea.name)} title={idea.name} aria-label={idea.name} className={`block w-full ${lift}`}><AppIcon look={idea} className="w-full" /></button>
            </span>
          ))}
        </div>
        <h1 className="font-display text-[2.125rem] sm:text-6xl font-bold leading-[1.1] tracking-tight text-gray-900 text-balance">{who ? `What should ${who} learn?` : "What do you want to learn?"}</h1>
        <p className="mt-3 sm:mt-5 text-base sm:text-xl text-gray-500 text-balance">{syllabuses(items.length)} with {plural(total, "topic")}, from LKG to civil services.</p>
        <button type="button" onClick={surprise} className="group mt-6 sm:mt-8 inline-flex items-center gap-2.5 px-7 py-3.5 rounded-full bg-slate-900 text-white text-base font-bold shadow-xl shadow-slate-900/20 hover:bg-slate-800 transition active:scale-95">
          <Dices size={21} className="transition-transform duration-500 motion-safe:group-hover:rotate-180" /> Surprise me
        </button>
      </section>

      <section>
        <SectionTitle more="Pick one you like.">Subjects.</SectionTitle>
        <div className="grid grid-cols-4 @2xl:grid-cols-6 gap-x-1 gap-y-6 @2xl:gap-y-10">
          {SUBJECTS.map((idea) => (
            <button key={idea.name} type="button" onClick={() => onFind(idea.find || idea.name)} className={`flex flex-col items-center gap-2.5 @2xl:gap-3.5 ${lift}`}>
              <AppIcon look={idea} className="w-16 @2xl:w-24" />
              <span className="text-xs @2xl:text-base font-bold text-gray-700">{idea.name}</span>
            </button>
          ))}
        </div>
      </section>

      <section>
        <SectionTitle more="From LKG to Class 12.">Classes.</SectionTitle>
        <div className="grid grid-cols-5 @2xl:grid-cols-7 @5xl:grid-cols-14 gap-x-1 gap-y-4 justify-items-center">
          {CLASSES.map((idea) => (
            <button key={idea.name} type="button" onClick={() => onFind(idea.name)} aria-label={idea.name} className={lift}><AppIcon look={idea} className="w-14 @2xl:w-16 rounded-full!" /></button>
          ))}
        </div>
      </section>

      <section>
        <SectionTitle more="See what takes you there.">Dream jobs.</SectionTitle>
        <div ref={wheelScrollX} className={`${sideways} grid-rows-2 auto-cols-[8.75rem] @2xl:grid-rows-none @2xl:grid-cols-4 @4xl:grid-cols-7 @2xl:gap-4`}>
          {JOBS.map(({ name, icon: Icon, color }) => (
            <button key={name} type="button" onClick={() => onFind(name)} className={`group snap-start h-32 @2xl:h-40 rounded-3xl ${color} p-4 flex flex-col items-start justify-between text-left shadow-lg shadow-slate-900/10 ${lift}`}>
              <Icon strokeWidth={1.6} className="w-12 h-12 @2xl:w-16 @2xl:h-16 -m-0.5 transition-transform duration-500 motion-safe:group-hover:scale-110 motion-safe:group-hover:-rotate-6" />
              <span className="font-bold leading-tight text-[15px] @2xl:text-lg">{name}</span>
            </button>
          ))}
        </div>
      </section>

      <section>
        <SectionTitle more="Find the answer.">Ever wondered?</SectionTitle>
        <div ref={wheelScrollX} className={`${sideways} auto-cols-[13rem] @2xl:grid-cols-2 @4xl:grid-cols-4 @2xl:gap-5`}>
          {QUESTIONS.map((idea) => (
            <button key={idea.name} type="button" onClick={() => onFind(idea.name)} className={`snap-start flex flex-col items-start text-left rounded-3xl bg-slate-50 hover:bg-slate-100 p-5 @2xl:p-6 ${lift}`}>
              <AppIcon look={idea} className="w-12" />
              <span className="mt-5 font-display text-lg @2xl:text-xl font-bold leading-snug text-gray-900">{idea.question}</span>
              <span className="mt-1.5 text-sm font-medium text-gray-500">{idea.name}</span>
            </button>
          ))}
        </div>
      </section>

      {mine.length > 0 && (
        <section>
          <SectionTitle more={`Give one to ${who}.`}>My own syllabuses.</SectionTitle>
          <div className={grid}>
            {mine.map((s) => <Card key={s._id} look={syllabusLook({ name: s.name, category: s.library?.category || "" })} name={s.name} text={listed(subjectsOf(s.topics).map((t) => t.title))} size={plural(statsOf(s.topics).total, "topic")} onClick={() => onOpenMine(s._id)} />)}
          </div>
        </section>
      )}

      <section>
        <SectionTitle more="All classes and exams.">Everything.</SectionTitle>
        <div className={grid}>
          {groups.map(([name, list]) => (
            <Card key={name} look={groupLook(name)} name={name} size={syllabuses(list.length)} text={listed(list.map(shortName))} added={list.some((item) => have.has(item._id))} onClick={() => onGroup(name)} />
          ))}
        </div>
      </section>
    </div>
  );
};

// "NIOS Class 7" inside the NIOS group is just "Class 7"
const shortName = (item: LibraryItem) => {
  const rest = item.name.slice(item.category.split(" ")[0].length + 1);
  return /^(LKG|UKG|Class|Grade)\b/.test(rest) ? rest : item.name;
};

// ==========================================
// ONE GROUP
// ==========================================
export const Card = ({ look, name, text, size, added = false, onClick }: { look: Look; name: string; text?: string; size: string; added?: boolean; onClick: () => void }) => (
  <button type="button" onClick={onClick} className={`group flex ${text ? "items-start" : "items-center"} gap-4 text-left rounded-3xl bg-white border border-gray-200/80 p-4 sm:p-5 min-w-0 hover:border-transparent hover:shadow-xl hover:shadow-slate-900/10 ${lift}`}>
    <AppIcon look={look} className="w-13" />
    <span className="flex-1 min-w-0">
      <span className="flex items-start gap-2">
        <span className="flex-1 min-w-0 text-base font-bold leading-snug text-gray-900 wrap-break-word">{name}</span>
        {added && <span title="In the tracker" className="w-5 h-5 mt-0.5 rounded-full bg-green-500 text-white flex items-center justify-center shrink-0"><Check size={12} strokeWidth={4} aria-label="In the tracker" /></span>}
      </span>
      <span className="block text-xs font-medium text-gray-400 mt-0.5">{size}</span>
      {text && <span className="text-[13px] text-gray-500 leading-relaxed mt-2 line-clamp-2">{text}</span>}
    </span>
  </button>
);

const LibraryCard = ({ item, have, onOpen }: { item: LibraryItem; have: Set<string>; onOpen: (libraryId: string) => void }) => (
  <Card look={syllabusLook(item)} name={item.name} text={item.description || listed(item.contents)} size={sizeText(item)} added={have.has(item._id)} onClick={() => onOpen(item._id)} />
);

const Heading = ({ look, title, text }: { look: Look; title: string; text: string }) => (
  <div className="flex flex-col items-center text-center pt-3 sm:pt-6 mb-9 sm:mb-14">
    <AppIcon look={look} className="w-20 sm:w-24" />
    <h1 className="font-display text-3xl sm:text-5xl font-bold tracking-tight leading-tight text-gray-900 mt-5 text-balance">{title}</h1>
    <p className="text-base sm:text-lg text-gray-500 mt-2 text-balance">{text}</p>
  </div>
);

const Group = ({ items, group, have, onOpen }: PageProps & { group: string }) => {
  const list = items.filter((item) => item.category === group);
  return (
    <>
      <Heading look={groupLook(group)} title={group} text={`${syllabuses(list.length)}, ${plural(list.reduce((sum, item) => sum + item.topics, 0), "topic")}`} />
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
  const tile = tileFor(words);

  const heading = tile && <Heading look={tile} title={tile.title} text={tile.text} />;
  if (!data && !error) return <>{heading}<Loading /></>;
  const first = allNames ? named : named.slice(0, NAMES_SHOWN);
  return (
    <div className={`transition-opacity ${busy && data ? "opacity-50" : ""}`}>
      {heading}
      {named.length > 0 && (
        <section className="mb-10 sm:mb-14">
          <SectionTitle>Classes and exams</SectionTitle>
          {/* Someone who looks for a topic wants to see the topics first */}
          {data?.exact ? <div className="flex flex-wrap gap-2">{first.map((item) => <NameChip key={item._id} item={item} have={have} onOpen={onOpen} />)}</div>
            : <div className={grid}>{first.map((item) => <LibraryCard key={item._id} item={item} have={have} onOpen={onOpen} />)}</div>}
          {!allNames && named.length > NAMES_SHOWN && <button type="button" onClick={() => setAllNames(true)} className={`${buttonSmall} mt-4`}>Show all {named.length}</button>}
        </section>
      )}

      {!data ? <p className="text-sm text-gray-500 text-center py-12">{error}</p> : found.length > 0 ? (
        <section>
          <SectionTitle>{data.share < 1 ? "Closest topics" : `Taught in ${syllabuses(found.length)}`}</SectionTitle>
          {categories.length > 1 && (
            <div className="flex gap-2 mb-5 overflow-x-auto overscroll-x-contain scrollbar-hide -mx-5 px-5 pb-1 sm:mx-0 sm:px-0 sm:flex-wrap sm:overflow-visible">
              <Chip active={!category} onClick={() => setCategory("")}>All</Chip>
              {categories.map(([name, count]) => (
                <Chip key={name} active={category === name} onClick={() => setCategory(category === name ? "" : name)}>{name}<span className={category === name ? "text-slate-300" : "text-gray-400"}>{count}</span></Chip>
              ))}
            </div>
          )}
          <div className="grid gap-4 grid-cols-[repeat(auto-fill,minmax(min(100%,22rem),1fr))]">
            {shown.map((r) => <FoundCard key={r._id} found={r} added={have.has(r._id)} onOpen={onOpen} />)}
          </div>
        </section>
      ) : !named.length && (
        <EmptyState icon={<BookOpen />} title={`Nothing found for "${words}"`} text="Try another word, or make your own syllabus for it." />
      )}
    </div>
  );
};

const NameChip = ({ item, have, onOpen }: { item: LibraryItem; have: Set<string>; onOpen: (libraryId: string) => void }) => (
  <button type="button" onClick={() => onOpen(item._id)} className="inline-flex items-center gap-2 max-w-full pl-1.5 pr-4 py-1.5 rounded-full bg-white border border-gray-200 text-sm font-bold text-gray-700 hover:border-brand-blue hover:text-brand-blue transition">
    <AppIcon look={syllabusLook(item)} className="w-7 rounded-full!" /><span className="truncate">{item.name}</span>
    {have.has(item._id) && <Check size={14} strokeWidth={4} className="text-green-500 shrink-0" />}
  </button>
);

const TOPICS_SHOWN = 3;

const FoundCard = ({ found, added, onOpen }: { found: FoundIn; added: boolean; onOpen: (libraryId: string, topicId?: string) => void }) => {
  const [all, setAll] = useState(false);
  const topics = all ? found.topics : found.topics.slice(0, TOPICS_SHOWN);
  const hidden = found.count - topics.length;
  return (
    <div className="rounded-3xl border border-gray-200/80 bg-white overflow-hidden">
      <button type="button" onClick={() => onOpen(found._id)} className="group w-full flex items-center gap-3 px-4 pt-4 pb-3 text-left">
        <AppIcon look={syllabusLook(found)} className="w-10" />
        <span className="flex-1 min-w-0">
          <span className="block text-[15px] font-bold text-gray-900 leading-snug group-hover:text-brand-blue transition">{found.name}</span>
          <span className="block text-xs text-gray-400">{found.category}</span>
        </span>
        {added && <Check size={16} strokeWidth={4} className="text-green-500 shrink-0" />}
      </button>
      {topics.map((topic) => (
        <button key={topic._id} type="button" onClick={() => onOpen(found._id, topic._id)} className="group w-full flex items-center gap-2 px-4 py-3 border-t border-gray-100 text-left hover:bg-blue-50/50 transition">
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
        <button type="button" onClick={() => (all || topics.length === found.topics.length ? onOpen(found._id) : setAll(true))} className="w-full px-4 py-3 border-t border-gray-100 text-left text-xs font-bold text-brand-blue hover:bg-blue-50/50 transition">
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
