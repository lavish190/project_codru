import { useEffect, useState, type ReactNode } from "react";
import {
  Sprout, ListChecks, HelpCircle, Backpack, CalendarClock, TrendingUp, Loader2,
  MessageCircle, Video, CheckCircle2, StickyNote, RefreshCw,
} from "lucide-react";
import PageHeader, { headerButtonPrimary, headerButtonSecondary } from "./PageHeader";
import EmptyState from "./EmptyState";
import { openCommunicationPortal } from "../utils/notificationLinks";

// A parent's view of their child's progress. Shown only when the parent's admission has a
// child linked (the Dashboard hides the page otherwise). Read only: the child and the
// teacher change things in their own pages.

interface Subject { title: string; total: number; completed: number; doubts: number; percent: number }
interface Doubt { title: string; subject: string; chapter: string }
interface SyllabusCourse { course: string; total: number; completed: number; percent: number; subjects: Subject[]; doubts: Doubt[] }
interface Course {
  _id: string; courseName: string; level: string; projectName: string; milestone: string;
  mentorNote: string; status: string; mentor: string; portfolioCount: number;
}
interface ReportItem { week: string; problem: string; solution: string; link: string }
interface ClassItem { _id: string; title: string; date: string; type: string; meetLink: string }
interface ChildProgressData {
  child: { name: string; firstName: string; username: string; photo: string; classSemester: string; schoolCollege: string };
  teacher: { name: string; username: string; photo: string; chatId: string | null } | null;
  syllabus: SyllabusCourse[];
  courses: Course[];
  report: { total: number; latest: ReportItem[] };
  classes: { upcoming: ClassItem[]; attended: number; induction: { total: number; completed: number } | null };
}

const MILESTONES = ["Ideation", "Prototyping", "Building", "Polishing", "Completed"];

const card = "bg-white rounded-3xl border border-gray-100 shadow-sm p-5 md:p-6 min-w-0";
const cardTitle = "flex items-center gap-2 text-base font-display font-bold text-gray-900 mb-4 [&>svg]:w-5 [&>svg]:h-5 [&>svg]:text-brand-orange";

const Bar = ({ percent, done }: { percent: number; done?: boolean }) => (
  <div className="h-2 w-full bg-slate-100 rounded-full overflow-hidden">
    <div className={`h-full rounded-full transition-all duration-700 ${done ? "bg-emerald-500" : "bg-brand-blue"}`} style={{ width: `${percent}%` }} />
  </div>
);

const Stat = ({ icon, label, value, sub }: { icon: ReactNode; label: string; value: ReactNode; sub?: string }) => (
  <div className="bg-white rounded-3xl border border-gray-100 shadow-sm p-4 md:p-5 min-w-0">
    <div className="flex items-center gap-2 text-[11px] font-black uppercase tracking-widest text-gray-400 [&>svg]:w-4 [&>svg]:h-4 [&>svg]:text-brand-orange">
      {icon}<span className="truncate">{label}</span>
    </div>
    <div className="mt-2 text-2xl md:text-3xl font-black text-brand-blue tabular-nums leading-none">{value}</div>
    {sub && <div className="mt-1.5 text-xs text-gray-500 line-clamp-2">{sub}</div>}
  </div>
);

const when = (iso: string) =>
  new Date(iso).toLocaleString(undefined, { weekday: "short", day: "numeric", month: "short", hour: "numeric", minute: "2-digit" });

const isToday = (iso: string) => new Date(iso).toDateString() === new Date().toDateString();

const ChildProgress = () => {
  const [data, setData] = useState<ChildProgressData | null>(null);
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);

  const load = async () => {
    setLoading(true);
    setFailed(false);
    try {
      const res = await fetch(`${import.meta.env.VITE_API}api/parent/child-progress`, {
        headers: { Authorization: `Bearer ${localStorage.getItem("jwtoken")}` },
      });
      if (!res.ok) throw new Error(String(res.status));
      setData(await res.json());
    } catch {
      setFailed(true);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { load(); }, []);

  if (loading && !data) {
    return (
      <div className="flex justify-center items-center h-64">
        <Loader2 className="w-10 h-10 animate-spin text-brand-orange" />
      </div>
    );
  }

  if (failed || !data) {
    return (
      <>
        <PageHeader icon={<Sprout />} title="Your child's progress" />
        <EmptyState
          icon={<RefreshCw />}
          title="Couldn't load the progress"
          text="Please check your connection and try again."
          action={<button onClick={load} className={headerButtonPrimary}>Try again</button>}
        />
      </>
    );
  }

  const { child, teacher, syllabus, courses, report, classes } = data;
  const kid = child.firstName || "Your child";
  const doubts = syllabus.flatMap((s) => s.doubts);
  const mainSyllabus = syllabus[0];
  const activeCourses = courses.filter((c) => c.status !== "graduated");
  const nextClass = classes.upcoming[0];

  return (
    <>
      <PageHeader
        icon={<Sprout />}
        title={`${kid}'s progress`}
        subtitle={[child.classSemester, teacher ? `Teacher: ${teacher.name || teacher.username}` : ""].filter(Boolean).join(" · ")}
        actions={teacher?.chatId ? (
          <button onClick={() => openCommunicationPortal(teacher.chatId)} className={headerButtonSecondary}>
            <MessageCircle size={16} /> Message {teacher.name ? teacher.name.split(" ")[0] : "the teacher"}
          </button>
        ) : undefined}
      />

      {/* Quick numbers */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 md:gap-4 mb-4 md:mb-6">
        <Stat
          icon={<ListChecks />} label="Syllabus done"
          value={mainSyllabus ? `${mainSyllabus.percent}%` : "—"}
          sub={mainSyllabus ? `${mainSyllabus.completed} of ${mainSyllabus.total} topics` : "Not set up yet"}
        />
        <Stat icon={<HelpCircle />} label="Open doubts" value={doubts.length} sub={doubts.length ? "Marked to ask in class" : "None right now"} />
        <Stat
          icon={<Backpack />} label="Skill courses" value={activeCourses.length}
          sub={courses.length > activeCourses.length ? `${courses.length - activeCourses.length} finished` : courses.length ? "In progress" : "None yet"}
        />
        <Stat
          icon={<CalendarClock />} label="Classes so far" value={classes.attended}
          sub={nextClass ? `Next: ${isToday(nextClass.date) ? "today" : when(nextClass.date)}` : "No class booked"}
        />
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4 md:gap-6 mb-4 md:mb-6">
        {/* Syllabus by subject + doubts */}
        <div className={`${card} lg:col-span-2`}>
          <h3 className={cardTitle}>
            <ListChecks /> Syllabus
            {syllabus.length === 1 && <span className="ml-auto text-xs font-bold text-gray-400 font-body truncate">{syllabus[0].course}</span>}
          </h3>
          {syllabus.length === 0 ? (
            <p className="text-sm text-gray-500">The syllabus appears here once {kid}'s teacher sets it up.</p>
          ) : (
            <div className="space-y-6">
              {syllabus.map((course) => (
                <div key={course.course}>
                  {syllabus.length > 1 && <p className="text-xs font-black uppercase tracking-widest text-gray-400 mb-3">{course.course} · {course.percent}%</p>}
                  <div className="space-y-3.5">
                    {course.subjects.map((s) => (
                      <div key={s.title}>
                        <div className="flex items-baseline justify-between gap-3 mb-1.5">
                          <span className="text-sm font-bold text-gray-800 truncate">{s.title}</span>
                          <span className="text-xs font-bold text-gray-500 tabular-nums shrink-0">
                            {s.doubts > 0 && <span className="text-amber-600 mr-2">{s.doubts} doubt{s.doubts === 1 ? "" : "s"}</span>}
                            {s.completed}/{s.total}
                          </span>
                        </div>
                        <Bar percent={s.percent} done={s.percent === 100} />
                      </div>
                    ))}
                  </div>
                </div>
              ))}
              {doubts.length > 0 && (
                <div className="pt-5 border-t border-gray-100">
                  <p className="flex items-center gap-1.5 text-xs font-black uppercase tracking-widest text-amber-600 mb-3">
                    <HelpCircle size={14} /> Doubts {kid} marked
                  </p>
                  <ul className="space-y-2">
                    {doubts.map((d, i) => (
                      <li key={`${d.subject}-${d.title}-${i}`} className="flex items-start gap-2 text-sm">
                        <span className="mt-1.5 w-1.5 h-1.5 rounded-full bg-amber-400 shrink-0" />
                        <span className="min-w-0">
                          <span className="font-semibold text-gray-800">{d.title}</span>
                          <span className="text-gray-500"> · {d.subject}{d.chapter ? `, ${d.chapter}` : ""}</span>
                        </span>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </div>
          )}
        </div>

        {/* Upcoming classes */}
        <div className={card}>
          <h3 className={cardTitle}><CalendarClock /> Upcoming classes</h3>
          {classes.induction && (
            <div className="mb-4">
              <div className="flex items-baseline justify-between mb-1.5">
                <span className="text-xs font-bold text-gray-600">First {classes.induction.total} classes</span>
                <span className="text-xs font-bold text-gray-500 tabular-nums">{classes.induction.completed}/{classes.induction.total} done</span>
              </div>
              <Bar percent={Math.round((classes.induction.completed / classes.induction.total) * 100)} done={classes.induction.completed === classes.induction.total} />
            </div>
          )}
          {classes.upcoming.length === 0 ? (
            <p className="text-sm text-gray-500">No classes booked right now.</p>
          ) : (
            <ul className="space-y-3">
              {classes.upcoming.map((c) => (
                <li key={c._id} className="flex items-start gap-3">
                  <div className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 ${isToday(c.date) ? "bg-orange-50 text-brand-orange" : "bg-blue-50 text-brand-blue"}`}>
                    <Video size={16} />
                  </div>
                  <div className="min-w-0">
                    <p className="text-sm font-bold text-gray-800 line-clamp-2">{c.title}</p>
                    <p className="text-xs text-gray-500 mt-0.5">{isToday(c.date) ? `Today, ${new Date(c.date).toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" })}` : when(c.date)}</p>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>

      <div className="grid grid-cols-1 gap-4 md:gap-6">
        {/* Skill courses */}
        <div className={card}>
          <h3 className={cardTitle}><Backpack /> Skill courses</h3>
          {courses.length === 0 ? (
            <p className="text-sm text-gray-500">{kid} hasn't started a skill course yet.</p>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-4">
              {courses.map((c) => {
                const step = Math.max(0, MILESTONES.indexOf(c.milestone));
                const finished = c.milestone === "Completed" || c.status === "graduated";
                return (
                  <div key={c._id} className="rounded-2xl border border-gray-100 bg-slate-50/60 p-4 min-w-0">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <p className="text-sm font-black text-brand-blue truncate">{c.courseName}</p>
                        <p className="text-xs text-gray-500 truncate">{c.level}{c.mentor ? ` · ${c.mentor}` : ""}</p>
                      </div>
                      {finished && <span className="flex items-center gap-1 text-[10px] font-black uppercase tracking-wider text-emerald-600 shrink-0"><CheckCircle2 size={12} /> Done</span>}
                    </div>
                    <p className="text-sm font-semibold text-gray-800 mt-3">Project: {c.projectName}</p>
                    <div className="flex gap-1 mt-2" aria-label={`Stage: ${c.milestone}`}>
                      {MILESTONES.map((m, i) => (
                        <div key={m} className={`h-1.5 flex-1 rounded-full ${i <= step ? (finished ? "bg-emerald-500" : "bg-brand-orange") : "bg-slate-200"}`} />
                      ))}
                    </div>
                    <p className="text-[11px] font-bold text-gray-500 mt-1.5">{c.milestone}{c.portfolioCount ? ` · ${c.portfolioCount} work sample${c.portfolioCount === 1 ? "" : "s"}` : ""}</p>
                    {c.mentorNote && (
                      <p className="flex items-start gap-1.5 text-xs text-gray-600 mt-3 bg-white rounded-xl border border-gray-100 p-2.5">
                        <StickyNote size={13} className="text-amber-500 shrink-0 mt-0.5" />
                        <span className="line-clamp-3">{c.mentorNote}</span>
                      </p>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Report: problems faced and what the child figured out */}
        <div className={card}>
          <h3 className={cardTitle}><TrendingUp /> Report</h3>
          {report.latest.length === 0 ? (
            <p className="text-sm text-gray-500">{kid}'s report fills in as the teacher adds what {kid} worked through.</p>
          ) : (
            <ul className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-x-6 gap-y-5">
              {report.latest.map((r) => (
                <li key={r.week} className="min-w-0">
                  <p className="text-[11px] font-black uppercase tracking-widest text-brand-orange">Planet {r.week}</p>
                  <p className="text-sm text-gray-800 mt-1"><span className="font-bold">Problem:</span> {r.problem}</p>
                  {r.solution && <p className="text-sm text-gray-600 mt-0.5"><span className="font-bold text-gray-800">Figured out:</span> {r.solution}</p>}
                </li>
              ))}
            </ul>
          )}
          {report.total > report.latest.length && (
            <p className="text-xs text-gray-400 mt-4">Showing the latest {report.latest.length} of {report.total}.</p>
          )}
        </div>
      </div>
    </>
  );
};

export default ChildProgress;
