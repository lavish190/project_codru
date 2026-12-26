// What a teacher sees first: each student's progress, and the doubts several students share, so
// one class can clear them for everybody.
import { useEffect, useMemo, useState } from "react";
import { useMatch, useNavigate } from "react-router-dom";
import { CalendarPlus, CheckCircle, Compass, GraduationCap, HelpCircle, RefreshCw, Users, Zap } from "lucide-react";
import { planEvent } from "../../utils/plannedEvent";
import EmptyState from "../EmptyState";
import Muialert from "../Muialert";
import PageHeader, { headerButtonPrimary, headerButtonSecondary } from "../PageHeader";
import { myUsername, syllabusApi, type ClassDoubt, type ClassStudent, type Insights } from "./api";
import { firstName, plural } from "./tree";
import { Avatar, buttonPrimary, buttonSecondary, CheckMark, Chip, ConfirmDialog, Loading, ProgressBar } from "./ui";

const seen = new Map<string, Insights>();

const ago = (date: string) => {
  const days = Math.floor((Date.now() - new Date(date).getTime()) / 86400000);
  return days < 1 ? "today" : days === 1 ? "yesterday" : days < 14 ? `${days} days ago` : new Date(date).toLocaleDateString(undefined, { day: "numeric", month: "short" });
};
const placeOf = (doubt: ClassDoubt) => [doubt.subject, doubt.chapter].filter(Boolean).join(" › ");

export const ClassInsights = ({ onOpenStudent }: { onOpenStudent: (username: string) => void }) => {
  const navigate = useNavigate();
  const [data, setData] = useState<Insights | null>(seen.get(myUsername()) || null);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [picked, setPicked] = useState(new Set<string>());
  const [subject, setSubject] = useState("");
  const [sharedOnly, setSharedOnly] = useState(false);
  const [solving, setSolving] = useState(false);

  const load = async () => {
    setError("");
    try {
      const next = await syllabusApi.insights();
      seen.set(myUsername(), next);
      setData(next);
    } catch (err) {
      setError((err as Error).message);
    }
  };
  // Again when the Explorer over this page closes: something may be added for a student
  const exploring = Boolean(useMatch("/edit-syllabus/*"));
  useEffect(() => { if (!exploring) load(); }, [exploring]);

  const doubts = data?.doubts || [];
  const subjects = useMemo(() => [...new Set(doubts.map((d) => d.subject || d.title))], [doubts]);
  const sharedCount = doubts.filter((d) => d.count > 1).length;
  const shown = doubts.filter((d) => (!sharedOnly || d.count > 1) && (!subject || (d.subject || d.title) === subject));
  const chosen = doubts.filter((d) => picked.has(d.key));
  const people = new Map(chosen.flatMap((d) => d.students).map((s) => [s.username, s]));
  const allShown = shown.length > 0 && shown.every((d) => picked.has(d.key));

  const toggle = (key: string) => setPicked((now) => {
    const next = new Set(now);
    if (!next.delete(key)) next.add(key);
    return next;
  });

  const planClass = () => {
    const about = [...new Set(chosen.map((d) => (d.subject || d.title).replace(/\s*\(.*?\)/g, "")))]; // without the book names
    const titles = chosen.map((d) => d.title);
    planEvent({
      title: about.length === 1 && titles.length <= 3 ? `${titles.join(", ")}${chosen[0].subject ? ` (${about[0]})` : ""}` : `Doubt class: ${about.slice(0, 3).join(", ")}`,
      guests: [...people.keys()],
      description: `Doubts to clear:\n${chosen.map((d) => `• ${d.title}${placeOf(d) ? ` (${placeOf(d)})` : ""}: ${d.students.map((s) => firstName(s.name)).join(", ")}`).join("\n")}`,
      addMeet: true,
    });
    navigate("/dashboard", { state: { targetView: "schedule" } });
  };

  const solve = async () => {
    await syllabusApi.solve(chosen.flatMap((d) => d.students.flatMap((s) => s.marks)));
    setMessage(`${plural(chosen.length, "doubt")} marked as solved.`);
    setPicked(new Set());
    await load();
  };

  return (
    <div>
      <PageHeader
        icon={<Zap />} title="Class Insights" subtitle="Progress and common doubts"
        actions={<>
          <button type="button" onClick={load} className={headerButtonSecondary}><RefreshCw size={16} /> Refresh</button>
          <button type="button" onClick={() => navigate("/edit-syllabus?explore", { state: { depth: 1 } })} className={headerButtonPrimary}><Compass size={16} /> Explore</button>
        </>}
      />
      {!data ? (
        error
          ? <EmptyState icon={<RefreshCw />} title="Couldn't load the insights" text={error} action={<button type="button" onClick={load} className={buttonPrimary}>Try again</button>} />
          : <Loading />
      ) : !data.students.length ? (
        <EmptyState
          icon={<Users />} title="No students yet" text="Add your students to see their progress and the doubts they share."
          action={<button type="button" onClick={() => navigate("/dashboard", { state: { targetView: "management" } })} className={buttonPrimary}><GraduationCap size={16} /> My Students</button>}
        />
      ) : (
        <>
          <div className="grid grid-cols-[repeat(auto-fill,minmax(min(100%,15rem),1fr))] gap-3 mb-8">
            {data.students.map((s) => <StudentCard key={s.username} student={s} onOpen={() => onOpenStudent(s.username)} />)}
          </div>

          <div className="flex flex-wrap items-center gap-x-4 gap-y-3 mb-3">
            <h3 className="font-display text-lg font-bold text-gray-900 flex items-center gap-2"><HelpCircle size={19} className="text-red-500" /> Common doubts</h3>
            {doubts.length > 0 && (
              <div className="flex gap-1.5 overflow-x-auto overscroll-x-contain scrollbar-hide max-w-full">
                <Chip active={!sharedOnly && !subject} onClick={() => { setSharedOnly(false); setSubject(""); }}>All <span className="text-gray-400">{doubts.length}</span></Chip>
                {sharedCount > 0 && <Chip active={sharedOnly} onClick={() => setSharedOnly(!sharedOnly)}><Users size={13} /> 2 or more <span className="text-gray-400">{sharedCount}</span></Chip>}
                {subjects.length > 1 && subjects.map((name) => <Chip key={name} active={subject === name} onClick={() => setSubject(subject === name ? "" : name)}>{name}</Chip>)}
              </div>
            )}
          </div>

          {!doubts.length ? (
            <EmptyState icon={<CheckCircle />} title="All clear" text="Nobody in your class has an open doubt right now." />
          ) : (
            <>
              <p className="text-sm text-gray-500 mb-3">Choose the ones to cover, then plan one class for everyone who is stuck.</p>
              {shown.length > 1 && (
                <button
                  type="button" role="checkbox" aria-checked={allShown} className="flex items-center gap-3 px-4 py-2 text-sm font-bold text-gray-600"
                  onClick={() => setPicked((now) => {
                    const next = new Set(now);
                    shown.forEach((d) => (allShown ? next.delete(d.key) : next.add(d.key)));
                    return next;
                  })}
                >
                  <CheckMark on={allShown} part={shown.some((d) => picked.has(d.key))} /> Choose all
                </button>
              )}
              <div className="space-y-2">
                {shown.map((doubt) => <DoubtRow key={doubt.key} doubt={doubt} on={picked.has(doubt.key)} onToggle={() => toggle(doubt.key)} />)}
              </div>
            </>
          )}

          {chosen.length > 0 && (
            <div className="sticky bottom-3 z-20 mt-4 flex flex-wrap items-center gap-3 bg-white border border-gray-200 shadow-xl rounded-3xl px-4 py-3">
              <p className="text-sm font-bold text-gray-800 mr-auto">{plural(chosen.length, "doubt")}, {plural(people.size, "student")}</p>
              <button type="button" onClick={() => setSolving(true)} className={buttonSecondary}><CheckCircle size={16} /> Mark solved</button>
              <button type="button" onClick={planClass} className={buttonPrimary}><CalendarPlus size={16} /> Plan a class</button>
            </div>
          )}
        </>
      )}
      {solving && (
        <ConfirmDialog
          title="Mark as solved?" action="Mark solved" icon={<CheckCircle />} onClose={() => setSolving(false)} onConfirm={solve}
          text={<>This clears {plural(chosen.length, "doubt")} for {[...people.values()].map((s) => firstName(s.name)).join(", ")}. They get a message.</>}
        />
      )}
      {message && <Muialert message={message} severity="success" onClose={() => setMessage("")} />}
    </div>
  );
};

const StudentCard = ({ student, onOpen }: { student: ClassStudent; onOpen: () => void }) => (
  <button type="button" onClick={onOpen} className="text-left bg-white border border-gray-200 rounded-2xl p-4 hover:border-brand-blue hover:shadow-md transition min-w-0">
    <span className="flex items-center gap-3">
      <Avatar person={student} size={40} />
      <span className="min-w-0 flex-1">
        <span className="block text-sm font-bold text-gray-800 truncate">{student.name}</span>
        <span className="block text-xs text-gray-400 truncate">{student.lastActivity ? `Active ${ago(student.lastActivity)}` : !student.syllabuses.length ? "No syllabus yet" : student.completed ? `${student.completed} of ${plural(student.total, "topic")} done` : "Not started"}</span>
      </span>
      {student.openDoubts > 0 && <span className="inline-flex items-center gap-1 px-2 py-1 rounded-full bg-red-50 text-red-500 text-xs font-bold shrink-0"><HelpCircle size={13} />{student.openDoubts}</span>}
    </span>
    {student.syllabuses.length > 0 && (
      <span className="block mt-3 space-y-2">
        {student.syllabuses.slice(0, 3).map((s) => (
          <span key={s._id} className="block">
            <span className="flex justify-between gap-2 text-[11px] font-bold mb-1"><span className="text-gray-600 truncate">{s.name}</span><span className="text-gray-400 tabular-nums">{s.percent}%</span></span>
            <ProgressBar percent={s.percent} className="h-1.5" />
          </span>
        ))}
        {student.syllabuses.length > 3 && <span className="block text-[11px] text-gray-400">+{student.syllabuses.length - 3} more</span>}
      </span>
    )}
  </button>
);

const DoubtRow = ({ doubt, on, onToggle }: { doubt: ClassDoubt; on: boolean; onToggle: () => void }) => {
  const since = doubt.students.map((s) => s.since).filter(Boolean).sort()[0];
  return (
    <button
      type="button" role="checkbox" aria-checked={on} onClick={onToggle}
      className={`w-full flex items-center gap-3 text-left p-3 sm:px-4 rounded-2xl border transition ${on ? "border-brand-blue bg-blue-50/50" : "border-red-100 bg-red-50/40 hover:border-red-200"}`}
    >
      <CheckMark on={on} />
      <span className="min-w-0 flex-1">
        <span className="block text-sm font-bold text-gray-800 leading-snug wrap-break-word">{doubt.title}</span>
        <span className="block text-xs text-gray-500 mt-0.5 wrap-break-word">{[placeOf(doubt), since && `since ${ago(since)}`].filter(Boolean).join(" · ")}</span>
        <span className="block text-xs text-gray-400 mt-0.5">{doubt.students.map((s) => firstName(s.name)).join(", ")}</span>
      </span>
      <span className="hidden sm:flex -space-x-2 shrink-0">
        {doubt.students.slice(0, 4).map((s) => <span key={s.username} className="rounded-full ring-2 ring-white"><Avatar person={s} size={28} /></span>)}
      </span>
      <span className="flex items-center gap-1.5 bg-white px-2.5 py-1.5 rounded-lg border border-red-100 text-red-600 font-black text-sm shrink-0" title={plural(doubt.count, "student")}><Users size={14} />{doubt.count}</span>
    </button>
  );
};
