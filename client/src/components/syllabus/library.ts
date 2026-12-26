// The library everyone can add from: a searchable list, and one syllabus opened to choose subjects
import { useEffect, useMemo, useState } from "react";
import { BookOpen, Check, ChevronRight, Library as LibraryIcon } from "lucide-react";
import { libraryApi, type LibraryItem, type Topic } from "./api";
import { matcher, plural, toTree, type TopicNode } from "./tree";
import { TopicList } from "./TopicList";
import { buttonSmall, Chip, ErrorText, Loading, SearchBox } from "./ui";

let seen: LibraryItem[] | null = null;

export const useLibrary = () => {
  const [items, setItems] = useState<LibraryItem[] | null>(seen);
  const [error, setError] = useState("");
  const load = async () => {
    setError("");
    try {
      seen = (await libraryApi.list()).syllabuses;
      setItems(seen);
    } catch (err) {
      if (!seen) setError((err as Error).message);
    }
  };
  useEffect(() => { load(); }, []);
  return { items, error, load };
};

// In the order the library gives them: NIOS, Cambridge, exams...
export const byCategory = (items: LibraryItem[]) => {
  const groups = new Map<string, LibraryItem[]>();
  items.forEach((item) => groups.set(item.category, [...(groups.get(item.category) || []), item]));
  return [...groups];
};

export const searchLibrary = (items: LibraryItem[], query: string) => {
  const matches = matcher(query);
  return items.filter((item) => matches(item.name, item.category, item.description));
};

export const sizeText = (item: Pick<LibraryItem, "subjects" | "topics">) =>
  item.topics ? `${plural(item.subjects, "subject")}, ${plural(item.topics, "topic")}` : "Empty so far";

/** `have`: ids of the library syllabuses this person already tracks */
export const LibraryList = ({ have, onOpen }: { have: Set<string>; onOpen: (item: LibraryItem) => void }) => {
  const { items, error, load } = useLibrary();
  const [query, setQuery] = useState("");
  const [category, setCategory] = useState("");
  const categories = useMemo(() => [...new Set((items || []).map((i) => i.category))], [items]);
  const shown = useMemo(() => searchLibrary(items || [], query).filter((i) => !category || i.category === category), [items, query, category]);

  if (error) return <div className="text-center"><ErrorText>{error}</ErrorText><button type="button" onClick={load} className={`${buttonSmall} mt-4`}>Try again</button></div>;
  if (!items) return <Loading />;
  return (
    <div>
      <SearchBox value={query} onChange={setQuery} placeholder="Search a class, board or exam" />
      {categories.length > 1 && (
        <div className="flex gap-2 mt-3 overflow-x-auto overscroll-x-contain scrollbar-hide -mx-1 px-1 pb-1">
          <Chip active={!category} onClick={() => setCategory("")}>All</Chip>
          {categories.map((name) => <Chip key={name} active={category === name} onClick={() => setCategory(category === name ? "" : name)}>{name}</Chip>)}
        </div>
      )}
      {!shown.length && <p className="text-sm text-gray-500 text-center py-12">Nothing found. You can also make your own syllabus.</p>}
      {byCategory(shown).map(([name, group]) => (
        <section key={name} className="mt-5">
          <h4 className="text-[11px] font-black text-gray-400 uppercase tracking-widest mb-2">{name}</h4>
          <div className="grid sm:grid-cols-2 gap-2">
            {group.map((item) => (
              <button
                key={item._id} type="button" onClick={() => onOpen(item)}
                className="flex items-center gap-3 p-3 rounded-2xl border border-gray-200 bg-white text-left hover:border-brand-blue hover:bg-blue-50/40 transition min-w-0"
              >
                <span className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 ${have.has(item._id) ? "bg-green-50 text-green-600" : "bg-blue-50 text-brand-blue"}`}>
                  {have.has(item._id) ? <Check size={17} strokeWidth={3} /> : <BookOpen size={17} />}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block text-sm font-bold text-gray-800 leading-snug">{item.name}</span>
                  <span className="block text-[11px] text-gray-500 mt-0.5">{have.has(item._id) ? "Already added" : sizeText(item)}</span>
                </span>
                <ChevronRight size={16} className="text-gray-300 shrink-0" />
              </button>
            ))}
          </div>
        </section>
      ))}
    </div>
  );
};

/** Subjects to choose from. `owned` are subjects this person already has: only the others are offered. */
export const SubjectPicker = ({ topics, owned, picked, onPick }: {
  topics: Topic[]; owned?: Set<string>; picked: Set<string>; onPick: (next: Set<string>) => void;
}) => {
  const roots: TopicNode[] = useMemo(() => toTree(topics).filter((r) => !owned?.has(r._id)), [topics, owned]);
  const all = roots.length > 0 && roots.every((r) => picked.has(r._id));
  if (!roots.length) return null;
  return (
    <div>
      <div className="flex items-center justify-between gap-3 mb-2">
        <p className="text-xs font-bold text-gray-500 uppercase tracking-wider">{roots.length > 1 ? "Choose subjects" : "Topics"}</p>
        {roots.length > 1 && (
          <button type="button" onClick={() => onPick(new Set(all ? [] : roots.map((r) => r._id)))} className="text-xs font-bold text-brand-blue hover:underline py-1">
            {all ? "Clear all" : "Choose all"}
          </button>
        )}
      </div>
      <TopicList roots={roots} picked={picked} onPick={onPick} />
    </div>
  );
};

export { LibraryIcon };
