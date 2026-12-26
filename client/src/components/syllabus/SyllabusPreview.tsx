// One syllabus in the Explorer: look through all its topics, choose subjects, and add it to the
// tracker with one button (or give it, when a teacher has a student open)
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Check, CloudDownload, Globe, ListChecks, Send } from "lucide-react";
import { myUsername, syllabusApi, type Person, type Source, type Syllabus, type Topic } from "./api";
import { sizeText } from "./library";
import type { Notify } from "./SyllabusActions";
import { TopicList } from "./TopicList";
import { firstName, plural, subjectsOf, toTree, type TopicNode } from "./tree";
import { buttonSmall, Spinner } from "./ui";

const TIME_TO_READ = 1300; // the message, before the tracker opens

export const SyllabusPreview = ({ source, name, description, topics, pickSubjects = false, person, have, focus, tools, about, onGive, onAdded, onTrack, notify }: {
  source: Source; name: string; description?: string; topics: Topic[];
  pickSubjects?: boolean; // each student takes only some of the subjects: nothing is chosen for them
  person: Person; have?: Syllabus; // who it is for, and their copy when they already have one
  focus: string; tools?: ReactNode; about?: (topic: TopicNode) => ReactNode;
  onGive?: (subjects: string[]) => void; // a teacher at their own page: to several students at once
  onAdded: () => void; onTrack: (syllabusId: string) => void; notify: Notify;
}) => {
  const student = person.username !== myUsername();
  const who = firstName(person.name);
  const roots = useMemo(() => toTree(topics), [topics]);
  const owned = useMemo(() => new Set(subjectsOf(have?.topics || []).map((t) => t._id)), [have]);
  const missing = useMemo(() => roots.filter((r) => !owned.has(r._id)).map((r) => r._id), [roots, owned]);
  const canGive = Boolean(onGive);
  const boxes = useMemo(() => (canGive ? roots.map((r) => r._id) : missing), [canGive, roots, missing]);
  const [picked, setPicked] = useState(new Set<string>());
  const [step, setStep] = useState<"look" | "busy" | "done">("look");
  const leaving = useRef(0);
  const adding = missing.filter((id) => picked.has(id));

  useEffect(() => { setPicked(new Set(pickSubjects && boxes.length > 1 ? [] : boxes)); }, [boxes, pickSubjects]);
  useEffect(() => () => window.clearTimeout(leaving.current), []);

  const add = async () => {
    setStep("busy");
    try {
      const { result, syllabusId } = student
        ? (await syllabusApi.give(source, [person.username], adding)).results[0]
        : await syllabusApi.add(source, adding);
      onAdded();
      if (result === "already") {
        notify(`${student ? `${who} already has` : "You already have"} all of this.`);
        return setStep("look");
      }
      notify(`${name} is ${student ? `now in ${who}'s` : "in your"} tracker.`);
      setStep("done");
      leaving.current = window.setTimeout(() => onTrack(syllabusId), TIME_TO_READ);
    } catch (err) {
      notify((err as Error).message, "error");
      setStep("look");
    }
  };

  const some = adding.length < missing.length || owned.size > 0;
  const orange = "bg-brand-orange text-white hover:brightness-95 shadow-md shadow-black/20";
  const look = "inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-full text-sm font-bold whitespace-nowrap transition active:scale-[0.98] disabled:pointer-events-none";
  const button = !roots.length ? null
    : step === "done" ? <span role="status" className={`${look} bg-green-500 text-white`}><Check size={17} strokeWidth={3} /> Added</span>
      : !missing.length && have ? <button type="button" onClick={() => onTrack(have._id)} className={`${look} bg-white text-gray-900 hover:bg-blue-50`}><ListChecks size={17} /> Open in tracker</button>
        : !adding.length ? <span className={`${look} bg-white/10 text-slate-300`}>Choose subjects</span> : (
          <button type="button" onClick={add} disabled={step === "busy"} className={`${look} ${orange}`}>
            {step === "busy" ? <Spinner size={17} /> : <CloudDownload size={17} />}
            {student ? `Give ${some ? `${who} ${plural(adding.length, "subject")}` : `to ${who}`}` : `Add ${some ? plural(adding.length, "subject") : "to My Tracker"}`}
          </button>
        );
  const size = sizeText({ subjects: roots.length, topics: topics.length });

  return (
    <>
      <div className="md:sticky md:-top-7 z-20 bg-white">
        <div className="rounded-t-3xl bg-slate-900 text-white px-5 py-4 md:px-6 flex items-center gap-3 md:gap-4">
          <Globe size={22} className="text-brand-orange shrink-0" />
          <div className="flex-1 min-w-0">
            <h1 className="font-display text-lg md:text-xl font-bold leading-tight wrap-break-word">{name}</h1>
            <p className="text-xs text-slate-300 mt-0.5">{size}</p>
          </div>
          <div className="hidden md:block shrink-0">{button}</div>
        </div>
      </div>
      <div className="border border-t-0 border-gray-200 rounded-b-3xl p-4 md:p-6">
        {description && <p className="text-sm text-gray-600 leading-relaxed mb-4">{description}</p>}
        {roots.length ? (
          <TopicList
            roots={roots} picked={boxes.length > 1 && step !== "done" ? picked : undefined} onPick={setPicked} owned={owned} locked={canGive ? undefined : owned} focus={focus} about={about}
            tools={<>
              {onGive && <button type="button" onClick={() => onGive([...picked])} disabled={!picked.size} title="Give the chosen subjects to your students" className={buttonSmall}><Send size={15} />Give</button>}
              {tools}
            </>}
          />
        ) : <p className="text-sm text-gray-500 text-center py-12">This syllabus is still empty.</p>}
      </div>
      {/* Phones: always in reach, above the app's own bottom bar */}
      {button && (
        <div className="md:hidden sticky -bottom-3 rail:bottom-0 z-20 mt-4">
          <div className="rounded-full bg-slate-900 text-white shadow-2xl pl-5 pr-1.5 py-1.5 flex items-center gap-3">
            <span className="flex-1 min-w-0 text-xs font-medium text-slate-300 truncate">{missing.length > 1 && adding.length < missing.length ? `${adding.length} of ${missing.length} chosen` : size}</span>
            {button}
          </div>
        </div>
      )}
    </>
  );
};
