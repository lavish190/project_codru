// The Explorer's pages to look around in everything there is to learn, before choosing any of it:
// the start page in Habu's classroom (subjects on the whiteboard, classes on the bookshelf, dream
// jobs on a string, questions on sticky notes), one group, and a search that shows everywhere a
// topic is taught.
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { BookOpen, Check, ChevronRight, RefreshCw } from "lucide-react";
import habu from "../../assets/habu-teacher.svg";
import { wheelScrollX } from "../../utils/wheelScrollX";
import EmptyState from "../EmptyState";
import type { FoundIn, LibraryItem, Syllabus } from "./api";
import { byCategory, sizeText, useTopicSearch } from "./library";
import { CLASSES, Doodle, groupLook, JOBS, QUESTIONS, SUBJECTS, syllabusLook, TASTERS, tileFor, type Look } from "./looks";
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
      <SearchBox value={text} onChange={type} placeholder="Topic, class or exam" className="[&_input]:rounded-full! [&_input]:bg-white! [&_input]:border-ink/15! short:[&_input]:py-1.5!" />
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
  <h2 className="font-display text-[1.375rem] sm:text-3xl font-bold leading-tight text-brand-blue mb-5 sm:mb-7">{children} {more && <span className="inline-block font-hand text-lg sm:text-2xl text-brand-orange">{more}</span>}</h2>
);

// Phones: rows that go on to the side, out to the edges of the screen
const sideways = "overflow-x-auto overscroll-x-contain scrollbar-hide -mx-5 px-5";
const lift = "transition duration-300 ease-out motion-safe:hover:-translate-y-1 motion-safe:active:translate-y-0 active:scale-95";
const outline = "border-[2.5px] border-ink"; // the black outline of Habu's drawings
export const grid = "grid gap-4 sm:gap-5 grid-cols-[repeat(auto-fill,minmax(min(100%,18rem),1fr))]";

// The whiteboard Habu teaches on
const Board = ({ children, className = "" }: { children: ReactNode; className?: string }) => (
  <div className={`rounded-[1.75rem] @2xl:rounded-4xl border-8 @2xl:border-[14px] border-slate-600 bg-white outline-[2.5px] outline-ink shadow-[0_14px_0_-2px_rgb(43_35_32/0.08)] ${className}`}>{children}</div>
);

const Home = ({ items, who, have, mine, onFind, onGroup, onOpen, onOpenMine }: PageProps) => {
  const groups = useMemo(() => byCategory(items), [items]);
  const total = items.reduce((sum, item) => sum + item.topics, 0);
  const surprise = () => {
    const full = items.filter((item) => item.topics);
    if (full.length) onOpen(full[Math.floor(Math.random() * full.length)]._id, "any");
  };
  return (
    <div className="@container space-y-14 sm:space-y-18 pt-2">
      <section className="relative @4xl:pr-46">
        <Board>
          <div className="flex items-center justify-center gap-2 h-7 @2xl:h-9 rounded-t-[1.1rem] bg-[#a9c6de] text-red-900 text-[10px] @2xl:text-xs font-bold tracking-widest"><span className="w-2.5 h-2.5 rounded-full bg-red-600" /> CLASS WITH HABU</div>
          <div className="px-3 pt-4 pb-7 @2xl:px-6 @2xl:pt-5 @4xl:pr-28 @4xl:pb-6">
            <h1 className="font-hand text-[1.7rem] @2xl:text-4xl leading-tight text-center text-brand-blue text-balance">What {who ? "should" : "do"} <span className="text-brand-orange">{who || "you"}</span> {who ? "" : "want to "}learn?</h1>
            <p className="mt-1 @2xl:mt-2 text-xs @2xl:text-base text-gray-500 text-center text-balance">{syllabuses(items.length)} with {plural(total, "topic")}, from LKG to civil services.</p>
            <div className="mt-5 @2xl:mt-7 grid grid-cols-3 @lg:grid-cols-4 gap-x-1 gap-y-5 @2xl:gap-y-7">
              {SUBJECTS.map((idea) => (
                <button key={idea.name} type="button" onClick={() => onFind(idea.find || idea.name)} className={`group flex flex-col items-center gap-1 @2xl:gap-2 min-w-0 font-hand text-sm @2xl:text-xl ${idea.color} ${lift}`}>
                  <Doodle look={idea} className="w-14 @2xl:w-20 transition-transform duration-300 motion-safe:group-hover:-rotate-6 motion-safe:group-hover:scale-110" />
                  {idea.name}
                </button>
              ))}
            </div>
            <div className="mt-6 @2xl:mt-8 pt-4 @2xl:pt-5 border-t-2 border-dashed border-gray-200 flex flex-wrap justify-center gap-x-4 gap-y-2 @2xl:gap-x-6">
              {TASTERS.map((idea) => (
                <button key={idea.name} type="button" onClick={() => onFind(idea.name)} className={`inline-flex items-center gap-1.5 py-1 text-sm font-bold text-gray-600 hover:text-brand-blue ${lift}`}><Doodle look={idea} className="w-6" />{idea.name}</button>
              ))}
            </div>
          </div>
        </Board>
        {/* Habu stands in front of the board */}
        <button type="button" onClick={surprise} className="group relative z-10 -mt-5 mx-auto flex items-center gap-5 text-left @4xl:absolute @4xl:right-0 @4xl:-bottom-4 @4xl:mt-0 @4xl:w-72 @4xl:flex-col-reverse @4xl:gap-7">
          <img src={habu} alt="" width={937} height={1162} className="w-28 @2xl:w-36 @4xl:w-full h-auto transition-transform duration-300 origin-bottom motion-safe:group-hover:-rotate-3 motion-safe:group-active:scale-95" />
          <span className={`relative ${outline} rounded-3xl bg-white px-4 py-3 @4xl:px-5 font-hand text-sm @2xl:text-lg leading-snug text-ink @4xl:text-center before:absolute before:w-4 before:h-4 before:bg-white before:border-ink before:border-l-[2.5px] before:border-b-[2.5px] before:-left-[9.5px] before:top-1/2 before:-mt-2 before:rotate-45 @4xl:before:left-1/2 @4xl:before:-ml-2 @4xl:before:top-auto @4xl:before:-bottom-[9.5px] @4xl:before:-rotate-45`}>
            Can't choose?<br /><span className="text-brand-orange group-hover:underline">Surprise me!</span>
          </span>
        </button>
      </section>

      <section>
        <SectionTitle more="Pull out a book!">Pick your class</SectionTitle>
        <div className={`${outline} rounded-2xl bg-[#a5673f] p-2.5 @2xl:p-4 grid gap-2.5 @4xl:grid-cols-2 @4xl:gap-4`}>
          {[CLASSES.slice(0, 7), CLASSES.slice(7)].map((shelf) => (
            <div key={shelf[0].name} className="border-[2.5px] border-[#3a2317] bg-[#6d4128] h-36 @2xl:h-60 flex items-end gap-1 @2xl:gap-1.5 px-2 @2xl:px-4 overflow-hidden">
              {shelf.map(({ name, short, book }) => (
                <button key={name} type="button" onClick={() => onFind(name)} aria-label={name} className={`flex-1 min-w-0 ${book} border-2 @2xl:border-[2.5px] border-b-0 border-ink rounded-t-md flex flex-col items-center justify-between py-2.5 @2xl:py-4 font-display font-bold before:content-[''] before:w-full before:h-1.5 before:bg-white/40 after:content-[''] after:w-full after:h-1.5 after:bg-white/40 translate-y-1 transition-transform duration-300 motion-safe:hover:-translate-y-2 active:translate-y-0`}>
                  <span className={short.length > 2 ? "text-xs @2xl:text-xl" : "text-2xl @2xl:text-4xl"}>{short}</span>
                </button>
              ))}
            </div>
          ))}
        </div>
      </section>

      <section>
        <SectionTitle more="See what takes you there.">What do you dream of becoming?</SectionTitle>
        <div ref={wheelScrollX} className={`${sideways} pb-3 space-y-2`}>
          {[JOBS.slice(0, 7), JOBS.slice(7)].map((string) => (
            <div key={string[0].name} className="relative w-max min-w-full flex gap-3 @2xl:gap-4 px-1 pb-3">
              <svg viewBox="0 0 100 40" preserveAspectRatio="none" className="absolute inset-x-0 top-0 w-full h-10" aria-hidden="true"><path d="M0 4 Q50 56 100 4" fill="none" stroke="#8a5a35" strokeWidth={4} vectorEffect="non-scaling-stroke" /></svg>
              {string.map(({ name, icon: Icon, color }, i) => (
                <button
                  key={name} type="button" onClick={() => onFind(name)} style={{ marginTop: 6 + hang(i, string.length) }}
                  className={`group relative flex-1 min-w-28 h-34 @2xl:h-40 ${outline} rounded-xl bg-white px-1.5 pt-6 flex flex-col items-center gap-2 origin-top ${i % 2 ? "rotate-2" : "-rotate-2"} transition duration-300 motion-safe:hover:rotate-0 active:scale-95`}
                >
                  <span className="absolute -top-3.5 left-1/2 -ml-1.5 w-3 h-7 rounded-sm border-2 border-ink bg-[#f0b67f]" />
                  <Icon className={`w-14 h-14 @2xl:w-16 @2xl:h-16 shrink-0 ${color} transition-transform duration-300 motion-safe:group-hover:scale-110`} />
                  <span className="font-hand text-[13px] @2xl:text-[15px] leading-tight text-center text-ink">{name}</span>
                </button>
              ))}
            </div>
          ))}
        </div>
      </section>

      <section>
        <SectionTitle more="Find the answer.">Ever wondered?</SectionTitle>
        <div ref={wheelScrollX} className={`${sideways} py-2`}>
          <div className="w-max @2xl:w-auto grid grid-rows-2 grid-flow-col auto-cols-[11.5rem] @2xl:grid-rows-none @2xl:grid-flow-row @2xl:auto-cols-auto @2xl:grid-cols-4 gap-4 @2xl:gap-5">
            {QUESTIONS.map((idea, i) => (
              <button key={idea.name} type="button" onClick={() => onFind(idea.name)} className={`relative flex flex-col items-start text-left p-4 @4xl:p-5 rounded-sm rounded-br-4xl shadow-md shadow-ink/15 ${NOTES[i % NOTES.length]} transition duration-300 motion-safe:hover:rotate-0 motion-safe:hover:-translate-y-1 active:scale-95`}>
                <Doodle look={idea} className="w-11 @4xl:w-14" />
                <span className="mt-3 font-hand text-[15px] @4xl:text-lg leading-snug text-ink">{idea.question}</span>
                <span className="mt-auto pt-2 text-xs @4xl:text-sm font-bold text-ink/60">{idea.name}</span>
              </button>
            ))}
          </div>
        </div>
      </section>

      {mine.length > 0 && (
        <section>
          <SectionTitle more={`Give one to ${who}.`}>My own syllabuses</SectionTitle>
          <div className={grid}>
            {mine.map((s) => <Card key={s._id} look={syllabusLook({ name: s.name, category: s.library?.category || "" })} name={s.name} text={listed(subjectsOf(s.topics).map((t) => t.title))} size={plural(statsOf(s.topics).total, "topic")} onClick={() => onOpenMine(s._id)} />)}
          </div>
        </section>
      )}

      <section>
        <SectionTitle more="All classes and exams.">Everything</SectionTitle>
        <div className={grid}>
          {groups.map(([name, list]) => (
            <Card key={name} look={groupLook(name)} name={name} size={syllabuses(list.length)} text={listed(list.map(shortName))} added={list.some((item) => have.has(item._id))} onClick={() => onGroup(name)} />
          ))}
        </div>
      </section>
    </div>
  );
};

// How far the string hangs down at this card: the middle hangs lowest
const hang = (i: number, count: number) => {
  const at = (i + 0.5) / count;
  return Math.round(104 * at * (1 - at));
};

const NOTES = ["bg-[#fff1b8] -rotate-1", "bg-[#d9eaf7] rotate-1", "bg-[#fde0c5] -rotate-1", "bg-[#dcefd5] rotate-1", "bg-[#d9eaf7] rotate-1", "bg-[#fde0c5] -rotate-1", "bg-[#dcefd5] rotate-1", "bg-[#fff1b8] -rotate-1"];

// "NIOS Class 7" inside the NIOS group is just "Class 7"
const shortName = (item: LibraryItem) => {
  const rest = item.name.slice(item.category.split(" ")[0].length + 1);
  return /^(LKG|UKG|Class|Grade)\b/.test(rest) ? rest : item.name;
};

// ==========================================
// ONE GROUP
// ==========================================
export const Card = ({ look, name, text, size, added = false, onClick }: { look: Look; name: string; text?: string; size: string; added?: boolean; onClick: () => void }) => (
  <button type="button" onClick={onClick} className={`group flex ${text ? "items-start" : "items-center"} gap-4 text-left rounded-2xl bg-white border-2 border-ink/80 p-4 sm:p-5 min-w-0 hover:shadow-[0_5px_0_rgb(43_35_32/0.85)] ${lift}`}>
    <Doodle look={look} className="w-13" />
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
  <div className="@container flex justify-center pt-1 sm:pt-4 mb-10 sm:mb-14">
    <Board className="flex items-center gap-4 sm:gap-8 px-5 py-4 sm:px-10 sm:py-7">
      <Doodle look={look} className="w-16 sm:w-28" />
      <div className="min-w-0">
        <h1 className="font-hand text-2xl sm:text-5xl leading-tight text-brand-blue wrap-break-word text-balance">{title}</h1>
        <p className="text-sm sm:text-lg text-gray-500 mt-1 text-balance">{text}</p>
      </div>
    </Board>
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
  <button type="button" onClick={() => onOpen(item._id)} className="inline-flex items-center gap-2 max-w-full pl-1.5 pr-4 py-1.5 rounded-full bg-white border-2 border-ink/80 text-sm font-bold text-gray-700 hover:border-brand-blue hover:text-brand-blue transition">
    <Doodle look={syllabusLook(item)} className="w-6 ml-1.5" /><span className="truncate">{item.name}</span>
    {have.has(item._id) && <Check size={14} strokeWidth={4} className="text-green-500 shrink-0" />}
  </button>
);

const TOPICS_SHOWN = 3;

const FoundCard = ({ found, added, onOpen }: { found: FoundIn; added: boolean; onOpen: (libraryId: string, topicId?: string) => void }) => {
  const [all, setAll] = useState(false);
  const topics = all ? found.topics : found.topics.slice(0, TOPICS_SHOWN);
  const hidden = found.count - topics.length;
  return (
    <div className="rounded-2xl border-2 border-ink/80 bg-white overflow-hidden">
      <button type="button" onClick={() => onOpen(found._id)} className="group w-full flex items-center gap-3 px-4 pt-4 pb-3 text-left">
        <Doodle look={syllabusLook(found)} className="w-10" />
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
