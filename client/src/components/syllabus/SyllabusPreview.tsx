// One syllabus in the Explorer: look through all its topics, choose subjects, and add it to the
// tracker with one button. Teachers and admins choose on that button who gets it (AddTo.tsx).
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Check, CloudDownload, ListChecks } from "lucide-react";
import { addedText, addTo, AddToButton, type People } from "./AddTo";
import { myUsername, type Person, type Source, type Syllabus, type Topic } from "./api";
import { sizeText } from "./library";
import { Doodle, syllabusLook } from "./looks";
import type { Notify } from "./SyllabusActions";
import { TopicList } from "./TopicList";
import { subjectsOf, toTree, type TopicNode } from "./tree";
import { Spinner } from "./ui";

const TIME_TO_READ = 1300; // the message, before the tracker opens

export const SyllabusPreview = ({ source, name, category, description, topics, pickSubjects = false, person, people, to, onTo, has, have, focus, tools, about, onAdded, onTrack, notify }: {
  source: Source; name: string; category: string; description?: string; topics: Topic[];
  pickSubjects?: boolean; // each student takes only some of the subjects: nothing is chosen for them
  person: Person; have?: Syllabus; // whose page this is, and their copy when they already have one
  people: People | null; to: string[] | null; onTo: (usernames: string[]) => void; // teachers and admins: who gets it
  has?: Set<string>; // people who already have it
  focus: string; tools?: ReactNode; about?: (topic: TopicNode) => ReactNode;
  onAdded?: (usernames: string[]) => void; onTrack: (syllabusId: string) => void; notify: Notify;
}) => {
  const roots = useMemo(() => toTree(topics), [topics]);
  const owned = useMemo(() => new Set(subjectsOf(have?.topics || []).map((t) => t._id)), [have]);
  const missing = useMemo(() => roots.filter((r) => !owned.has(r._id)).map((r) => r._id), [roots, owned]);
  // A teacher can choose every subject: the next student may not have it yet
  const canGive = Boolean(people);
  const boxes = useMemo(() => (canGive ? roots.map((r) => r._id) : missing), [canGive, roots, missing]);
  const start = () => new Set(pickSubjects && boxes.length > 1 ? [] : boxes);
  const [picked, setPicked] = useState(start);
  const [step, setStep] = useState<"look" | "busy" | "done">("look");
  const timer = useRef(0);
  const chosen = boxes.filter((id) => picked.has(id));
  const complete = Boolean(have) && !missing.length;

  // What a teacher chose stays chosen for the next student
  useEffect(() => { setPicked(start()); }, [boxes.join(), pickSubjects]);
  useEffect(() => () => window.clearTimeout(timer.current), []);

  const add = async (usernames: string[]) => {
    setStep("busy");
    try {
      const added = await addTo(source, usernames, chosen.length < roots.length ? chosen : undefined);
      notify(addedText(name, added), added.error ? "error" : "success");
      onAdded?.(added.results.map((r) => r.username));
      if (added.results.every((r) => r.result === "already")) return setStep("look");
      setStep("done");
      // A teacher stays here, to add it for someone else or to look for the next one
      timer.current = window.setTimeout(() => (canGive ? setStep("look") : onTrack(added.results[0].syllabusId)), TIME_TO_READ);
    } catch (err) {
      notify((err as Error).message, "error");
      setStep("look");
    }
  };

  const look = "inline-flex items-center justify-center gap-2 min-h-11 px-5 rounded-full text-sm font-bold whitespace-nowrap transition active:scale-[0.98] disabled:pointer-events-none";
  const button = !roots.length ? null
    : !canGive && complete && step === "look" ? <button type="button" onClick={() => onTrack(have!._id)} className={`${look} bg-brand-blue text-white hover:bg-blue-700`}><ListChecks size={17} /> Open in tracker</button>
      : step === "look" && !chosen.length ? <span className={`${look} bg-gray-200 text-gray-600`}>Choose subjects</span>
        : people ? (
          <AddToButton
            people={people} start={person.username} to={to} onTo={onTo} has={has} syllabus={name} busy={step === "busy"} done={step === "done"}
            onAdd={add} onOpen={complete ? () => onTrack(have!._id) : undefined}
          />
        ) : step === "done" ? <span role="status" className={`${look} bg-green-500 text-white`}><Check size={17} strokeWidth={3} /> Added</span> : (
          <button type="button" onClick={() => add([myUsername()])} disabled={step === "busy"} className={`${look} bg-brand-orange text-white hover:brightness-95 shadow-md shadow-black/20`}>
            {step === "busy" ? <Spinner size={17} /> : <CloudDownload size={17} />} Add to My Tracker
          </button>
        );
  const size = sizeText({ subjects: roots.length, topics: topics.length });
  const part = chosen.length < boxes.length ? `${chosen.length} of ${boxes.length} subjects chosen` : "";

  return (
    <>
      <div className="md:sticky md:top-0 z-20 bg-paper">
        <div className="rounded-t-3xl border-[2.5px] border-ink bg-white px-4 py-3.5 md:px-6 flex items-center gap-3 md:gap-5">
          <Doodle look={syllabusLook({ name, category })} className="w-12 md:w-16" />
          <div className="flex-1 min-w-0">
            <h1 className="font-hand text-lg md:text-3xl leading-tight text-brand-blue wrap-break-word">{name}</h1>
            <p className="text-xs md:text-sm text-gray-500 mt-0.5">{size}{part && <span className="hidden md:inline"> · {part}</span>}</p>
          </div>
          <div className="hidden md:block shrink-0">{button}</div>
        </div>
      </div>
      <div className="border-[2.5px] border-t-0 border-ink bg-white rounded-b-3xl p-4 md:p-6">
        {description && <p className="text-sm md:text-base text-gray-600 leading-relaxed mb-4">{description}</p>}
        {roots.length ? (
          <TopicList
            roots={roots} picked={boxes.length > 1 && (canGive || step !== "done") ? picked : undefined} onPick={setPicked} owned={owned} locked={canGive ? undefined : owned} focus={focus} about={about} tools={tools}
          />
        ) : <p className="text-sm text-gray-500 text-center py-12">This syllabus is still empty.</p>}
      </div>
      {/* Phones: always in reach */}
      {button && (
        <div className="md:hidden sticky bottom-3 z-20 mt-4">
          <div className="rounded-full bg-white border-[2.5px] border-ink shadow-xl shadow-ink/20 pl-5 pr-1.5 py-1.5 flex items-center gap-3">
            <span className="flex-1 min-w-0 text-xs font-medium text-gray-500 line-clamp-2">{part || size}</span>
            {button}
          </div>
        </div>
      )}
    </>
  );
};
