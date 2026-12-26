// "Add a syllabus" for yourself, or "Give a syllabus" when a teacher has a student open:
// from the library, from the teacher's own syllabuses, or a new one (typed, Excel, photos).
import { useEffect, useMemo, useState } from "react";
import { BookOpen, ChevronRight, PencilRuler } from "lucide-react";
import { libraryApi, myUsername, syllabusApi, type Outline, type Person, type Source, type Syllabus, type Topic } from "./api";
import { firstName, outlineSize, plural, subjectsOf, syllabusStats } from "./tree";
import { FoundTopics, TopicSource } from "./ImportTopics";
import { LibraryIcon, LibraryList, SubjectPicker } from "./Library";
import { buttonPrimary, Dialog, ErrorText, inputClass, labelClass, Loading, Spinner } from "./ui";

interface Opened { source: Source; name: string; description: string; topics: Topic[]; pickSubjects: boolean; have?: Syllabus }

export const AddSyllabus = ({ person, mine, start, onDone, onClose }: {
  person: Person; // who gets it: the signed-in person or their student
  mine: Syllabus[]; // what this person already has
  start?: { libraryId: string } | "own";
  onDone: (syllabusId: string, message: string) => void;
  onClose: () => void;
}) => {
  const student = person.username !== myUsername();
  const who = firstName(person.name);
  const [tab, setTab] = useState<"library" | "mine" | "own">(start === "own" ? "own" : "library");
  const [opened, setOpened] = useState<Opened | null>(null);
  const [opening, setOpening] = useState(typeof start === "object");
  const [picked, setPicked] = useState(new Set<string>());
  const [teacherList, setTeacherList] = useState<Syllabus[] | null>(null);
  const [name, setName] = useState("");
  const [topics, setTopics] = useState<Outline[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const have = useMemo(() => new Set(mine.map((s) => s.library?._id).filter(Boolean) as string[]), [mine]);
  const owned = useMemo(() => new Set((opened?.have?.topics || []).filter((t) => !t.parentId).map((t) => t._id)), [opened]);

  const open = (next: Opened) => {
    setOpened(next);
    const has = new Set((next.have?.topics || []).map((t) => t._id));
    setPicked(new Set(next.pickSubjects ? [] : subjectsOf(next.topics).filter((t) => !has.has(t._id)).map((t) => t._id)));
    setError("");
  };

  const openLibrary = async (libraryId: string) => {
    setOpening(true);
    setError("");
    try {
      const { syllabus } = await libraryApi.open(libraryId);
      open({ ...syllabus, source: { libraryId }, have: mine.find((s) => s.library?._id === libraryId) });
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setOpening(false);
    }
  };

  useEffect(() => { if (typeof start === "object") openLibrary(start.libraryId); }, []);
  useEffect(() => {
    if (tab === "mine" && !teacherList) syllabusApi.list(myUsername()).then((r) => setTeacherList(r.syllabuses)).catch((err) => setError(err.message));
  }, [tab]);

  const run = async (task: () => Promise<{ id: string; message: string }>) => {
    setBusy(true);
    setError("");
    try {
      const { id, message } = await task();
      onDone(id, message);
      onClose();
    } catch (err) {
      setError((err as Error).message);
      setBusy(false);
    }
  };

  const addOpened = () => run(async () => {
    const { source, name: title } = opened!;
    const subjects = [...picked];
    if (student) {
      const { results: [r] } = await syllabusApi.give(source, [person.username], subjects);
      return { id: r.syllabusId, message: r.result === "already" ? `${who} already has all of this.` : `${title} is now in ${who}'s tracker.` };
    }
    const r = await syllabusApi.add(source, subjects);
    return { id: r.syllabusId, message: r.result === "already" ? "You already have all of this." : `${r.name} is in your tracker.` };
  });

  const create = () => run(async () => {
    const { syllabus } = await syllabusApi.create(name.trim(), topics || [], student ? person.username : undefined);
    return { id: syllabus._id, message: student ? `${syllabus.name} is now in ${who}'s tracker.` : `${syllabus.name} is ready.` };
  });

  const missing = opened ? subjectsOf(opened.topics).filter((t) => !owned.has(t._id)).length : 0;
  const tabs = [
    { id: "library" as const, label: "Library", icon: LibraryIcon },
    ...(student ? [{ id: "mine" as const, label: "My syllabuses", icon: BookOpen }] : []),
    { id: "own" as const, label: student ? "Make a new one" : "Make my own", icon: PencilRuler },
  ];

  let footer = null;
  if (opened && missing > 0) {
    const few = missing > 1 && picked.size < missing && picked.size > 0;
    footer = (
      <button type="button" onClick={addOpened} disabled={busy || !picked.size} className={`${buttonPrimary} w-full sm:w-auto`}>
        {busy && <Spinner />}
        {!picked.size ? "Choose a subject" : `${student ? `Give ${who}` : "Add"} ${few || owned.size ? plural(picked.size, "subject") : student ? "this syllabus" : "to my syllabus"}`}
      </button>
    );
  } else if (opened?.have && !student) {
    footer = <button type="button" onClick={() => { onDone(opened.have!._id, ""); onClose(); }} className={`${buttonPrimary} w-full sm:w-auto`}>Open it</button>;
  } else if (!opened && tab === "own") {
    footer = (
      <button type="button" onClick={create} disabled={busy || !name.trim()} className={`${buttonPrimary} w-full sm:w-auto`}>
        {busy && <Spinner />}{topics ? `Create with ${plural(outlineSize(topics), "topic")}` : "Create"}
      </button>
    );
  }

  return (
    <Dialog
      title={opened ? opened.name : student ? `Give ${who} a syllabus` : "Add a syllabus"}
      subtitle={opened ? opened.description || undefined : student ? "It opens in their tracker straight away" : "Learning never stops"}
      icon={<LibraryIcon />} size="lg" tall onClose={onClose} busy={busy} footer={footer}
      onBack={opened ? () => { setOpened(null); setError(""); } : undefined}
    >
      {!opened && !opening && (
        <div className="flex gap-1 p-1 bg-slate-100 rounded-2xl mb-5" role="tablist">
          {tabs.map(({ id, label, icon: Icon }) => (
            <button
              key={id} type="button" role="tab" aria-selected={tab === id} onClick={() => { setTab(id); setError(""); }} disabled={busy}
              className={`flex-1 flex flex-col sm:flex-row items-center justify-center gap-1 sm:gap-2 px-2 py-2.5 rounded-xl text-xs sm:text-sm font-bold transition ${tab === id ? "bg-white text-brand-blue shadow-sm" : "text-gray-500 hover:text-gray-800"}`}
            >
              <Icon size={16} />{label}
            </button>
          ))}
        </div>
      )}

      {opening ? <Loading /> : opened ? (
        <>
          {owned.size > 0 && (
            <p className="text-sm text-gray-600 bg-green-50 border border-green-100 rounded-xl px-4 py-2.5 mb-4">
              {missing ? `${student ? `${who} already has` : "You already have"} ${plural(owned.size, "subject")} of this. Add more below.` : `${student ? `${who} already has` : "You already have"} every subject of this syllabus.`}
            </p>
          )}
          {!opened.topics.length && <p className="text-sm text-gray-500 text-center py-12">This syllabus is still empty.</p>}
          <SubjectPicker topics={opened.topics} owned={owned} picked={picked} onPick={setPicked} />
        </>
      ) : tab === "library" ? (
        <LibraryList have={have} onOpen={(item) => openLibrary(item._id)} />
      ) : tab === "mine" ? (
        !teacherList ? !error && <Loading /> : teacherList.length === 0 ? (
          <p className="text-sm text-gray-500 text-center py-12">You have no syllabus of your own yet.</p>
        ) : (
          <div className="grid sm:grid-cols-2 gap-2">
            {teacherList.map((s) => (
              <button
                key={s._id} type="button"
                onClick={() => open({ source: { syllabusId: s._id }, name: s.name, description: "", topics: s.topics, pickSubjects: false })}
                className="flex items-center gap-3 p-3 rounded-2xl border border-gray-200 bg-white text-left hover:border-brand-blue hover:bg-blue-50/40 transition min-w-0"
              >
                <span className="w-9 h-9 rounded-xl bg-blue-50 text-brand-blue flex items-center justify-center shrink-0"><BookOpen size={17} /></span>
                <span className="min-w-0 flex-1">
                  <span className="block text-sm font-bold text-gray-800 leading-snug">{s.name}</span>
                  <span className="block text-[11px] text-gray-500 mt-0.5">{plural(subjectsOf(s.topics).length, "subject")}, {plural(syllabusStats(s).total, "topic")}</span>
                </span>
                <ChevronRight size={16} className="text-gray-300 shrink-0" />
              </button>
            ))}
          </div>
        )
      ) : (
        <>
          <label className="block mb-5">
            <span className={labelClass}>Name</span>
            <input value={name} maxLength={100} onChange={(e) => setName(e.target.value)} placeholder="JEE Mains 2027, Class 8, Learn guitar…" className={inputClass} />
          </label>
          {topics ? <FoundTopics topics={topics} onChange={setTopics} onRestart={() => setTopics(null)} /> : (
            <>
              <p className={labelClass}>Topics <span className="normal-case tracking-normal font-medium">(or add them later)</span></p>
              <TopicSource onBusy={setBusy} onRead={(found, fileName) => { setTopics(found); setName((now) => now || fileName); }} />
            </>
          )}
        </>
      )}
      {error && <ErrorText>{error}</ErrorText>}
    </Dialog>
  );
};
