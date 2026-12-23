import React, { useState, useEffect } from 'react';
import { Target, ChevronRight, Zap, User, Loader2, HelpCircle } from 'lucide-react';
import { useNavigate } from 'react-router-dom';

// Overview card for the Syllabus Tracker.
// Students see their own course progress. Teachers see "Class insights" (the doubts their
// students marked) and can tap a student to see that student's progress.
// Numbers come from the same tracker nodes and counting as the Syllabus Tracker page.

type SubjectProgress = { title: string; total: number; completed: number; percent: number; doubts: number };
type CourseProgress = { course: string; total: number; completed: number; percent: number; subjects: SubjectProgress[]; doubts: { title: string; subject: string }[] };
type ClassDoubt = { title: string; subject: string; count: number; students: string[] };
type RosterStudent = { username: string; name: string; photo?: string };

const CircularProgress = ({ percentage, size = 64, strokeWidth = 7, color = "#1765a4" }: { percentage: number, size?: number, strokeWidth?: number, color?: string }) => {
  const radius = (size - strokeWidth) / 2;
  const circumference = radius * 2 * Math.PI;
  const offset = circumference - (percentage / 100) * circumference;

  return (
    <div className="relative flex items-center justify-center shrink-0" style={{ width: size, height: size }}>
      <svg width={size} height={size} className="transform -rotate-90">
        <circle cx={size / 2} cy={size / 2} r={radius} stroke="currentColor" strokeWidth={strokeWidth} fill="transparent" className="text-slate-100" />
        <circle
          cx={size / 2} cy={size / 2} r={radius} stroke={color} strokeWidth={strokeWidth} fill="transparent"
          strokeDasharray={circumference}
          style={{ strokeDashoffset: offset, transition: 'stroke-dashoffset 1s ease-in-out' }}
          strokeLinecap="round"
        />
      </svg>
      <span className="absolute text-xs font-black text-slate-700 tabular-nums">{percentage}%</span>
    </div>
  );
};

const Pill = ({ active, onClick, children }: { active: boolean, onClick: () => void, children: React.ReactNode }) => (
  <button
    onClick={onClick}
    className={`flex items-center gap-1.5 px-3 py-1.5 rounded-full text-[10px] font-bold whitespace-nowrap transition-all shrink-0 border ${
      active
        ? 'bg-brand-blue text-white border-brand-blue shadow-md shadow-blue-500/20'
        : 'bg-white text-slate-500 border-slate-200 hover:border-brand-blue/50 hover:bg-blue-50 hover:text-brand-blue'
    }`}
  >
    {children}
  </button>
);

const EmptyState = ({ icon, title, text }: { icon: React.ReactNode, title: string, text: string }) => (
  <div className="flex flex-col items-center justify-center text-slate-400 bg-slate-50 rounded-2xl border border-dashed border-slate-200 py-6 px-4 h-full min-h-40">
    <div className="opacity-30 mb-2 text-indigo-500">{icon}</div>
    <h4 className="text-xs font-bold text-slate-700 mb-1">{title}</h4>
    <p className="text-[10px] text-slate-500 text-center leading-relaxed max-w-60">{text}</p>
  </div>
);

// One course: overall ring, then a bar per subject
const CourseView = ({ courses, onOpen }: { courses: CourseProgress[], onOpen: () => void }) => {
  const [active, setActive] = useState(0);
  useEffect(() => setActive(0), [courses]);
  const course = courses[Math.min(active, courses.length - 1)];
  if (!course) return null;
  const doubtCount = course.subjects.reduce((n, s) => n + s.doubts, 0);

  // @container: on a wide card (2/3 or full width) the ring sits left of the subject bars
  return (
    <div className="@container flex flex-col gap-3 w-full">
      {courses.length > 1 && (
        <div className="flex items-center gap-2 overflow-x-auto custom-scrollbar pb-1" onWheel={(e) => { e.currentTarget.scrollLeft += e.deltaY; }}>
          {courses.map((c, i) => (
            <Pill key={c.course} active={i === active} onClick={() => setActive(i)}>{c.course}</Pill>
          ))}
        </div>
      )}

      <div className="flex flex-col @xl:flex-row @xl:items-start gap-3 @xl:gap-6">
      <button onClick={onOpen} className="flex items-center gap-4 p-3 rounded-2xl bg-slate-50 hover:bg-blue-50/60 transition-colors text-left w-full @xl:w-60 @xl:shrink-0">
        <CircularProgress percentage={course.percent} color={course.percent === 100 ? "#22c55e" : "#1765a4"} />
        <div className="min-w-0 flex-1">
          <p className="text-sm font-bold text-slate-800 truncate">{course.course}</p>
          <p className="text-[11px] text-slate-500 mt-0.5">{course.completed} of {course.total} topics done</p>
          {doubtCount > 0 && (
            <span className="inline-flex items-center gap-1 mt-1.5 px-2 py-0.5 rounded-full bg-amber-50 text-amber-700 border border-amber-100 text-[10px] font-bold">
              <HelpCircle size={11} /> {doubtCount} {doubtCount === 1 ? 'doubt' : 'doubts'}
            </span>
          )}
        </div>
      </button>

      <div className="flex flex-col gap-2.5 px-1 @xl:flex-1 @xl:min-w-0 @xl:pt-1">
        {course.subjects.map((s) => (
          <div key={s.title} className="min-w-0">
            <div className="flex items-baseline justify-between gap-2 mb-1">
              <span className="text-[11px] font-bold text-slate-700 truncate">{s.title}</span>
              <span className="text-[10px] font-bold text-slate-400 tabular-nums shrink-0">{s.completed}/{s.total} · {s.percent}%</span>
            </div>
            <div className="h-1.5 rounded-full bg-slate-100 overflow-hidden">
              <div className={`h-full rounded-full ${s.percent === 100 ? 'bg-green-500' : 'bg-brand-blue'}`} style={{ width: `${s.percent}%`, transition: 'width 1s ease-in-out' }} />
            </div>
          </div>
        ))}
      </div>
      </div>
    </div>
  );
};

interface SyllabusWidgetProps {
  data?: any;
  rawData?: any;
  user?: any;
}

const SyllabusWidget: React.FC<SyllabusWidgetProps> = ({ data, user }) => {
  const navigate = useNavigate();

  const role = String(user?.Role || user?.role || 'user').toLowerCase();
  const isTeacher = data?.mode === 'teacher' || (!data?.mode && role === 'teacher');

  const myCourses: CourseProgress[] = Array.isArray(data?.courses) ? data.courses : [];
  const students: RosterStudent[] = Array.isArray(data?.students) ? data.students : [];
  const classDoubts: ClassDoubt[] = Array.isArray(data?.doubts) ? data.doubts : [];

  const [activeStudent, setActiveStudent] = useState<string>(""); // empty = Class insights
  const [studentCourses, setStudentCourses] = useState<CourseProgress[]>([]);
  const [isLoading, setIsLoading] = useState(false);
  const [loadFailed, setLoadFailed] = useState(false);

  // A teacher taps a student: load that student's tracker progress
  useEffect(() => {
    if (!isTeacher || !activeStudent) return;
    let cancelled = false;
    (async () => {
      setIsLoading(true);
      setLoadFailed(false);
      try {
        const token = localStorage.getItem("jwtoken");
        const res = await fetch(`${import.meta.env.VITE_API}dashboard-overview/syllabus/${encodeURIComponent(activeStudent)}`, {
          headers: { "Authorization": `Bearer ${token}` }
        });
        if (!res.ok) throw new Error(String(res.status));
        const result = await res.json();
        if (!cancelled) setStudentCourses(Array.isArray(result.courses) ? result.courses : []);
      } catch (error) {
        console.error("Failed to load student progress:", error);
        if (!cancelled) { setStudentCourses([]); setLoadFailed(true); }
      } finally {
        if (!cancelled) setIsLoading(false);
      }
    })();
    return () => { cancelled = true; };
  }, [isTeacher, activeStudent]);

  const openTracker = () => {
    localStorage.setItem("currentView", "syllabus");
    localStorage.setItem("activeTab", "Syllabus Tracker");
    navigate('/dashboard', { state: { targetView: 'syllabus' } });
  };

  const showingInsights = isTeacher && !activeStudent;
  const activeName = students.find((s) => s.username === activeStudent)?.name?.split(' ')[0] || activeStudent;

  return (
    <div className="flex flex-col h-full">
      {/* HEADER */}
      <div className="flex items-center justify-between mb-4 relative z-10 gap-2 shrink-0">
        <div className="flex items-center gap-2 shrink-0">
          <div className="w-1.5 h-1.5 rounded-full bg-indigo-500 shadow-[0_0_8px_rgba(99,102,241,0.5)]" />
          <h3 className="text-[10px] font-black text-slate-400 uppercase tracking-[0.2em] whitespace-nowrap">
            {showingInsights ? 'Class Insights' : 'Course Progress'}
          </h3>
        </div>
        <button
          onClick={openTracker}
          className="text-[10px] font-bold text-brand-blue hover:underline flex items-center gap-1 transition-all whitespace-nowrap shrink-0"
        >
          View Tracker <ChevronRight size={10} className="mb-0.5" />
        </button>
      </div>

      {/* TEACHER: Class insights + one pill per student */}
      {isTeacher && students.length > 0 && (
        <div
          onWheel={(e) => { e.currentTarget.scrollLeft += e.deltaY; }}
          className="flex items-center gap-2 overflow-x-auto overscroll-x-contain custom-scrollbar pb-2 mb-2 relative z-10 w-full shrink-0"
        >
          <Pill active={!activeStudent} onClick={() => setActiveStudent("")}>
            <Zap size={12} /> Class Insights
          </Pill>
          <div className="w-px h-4 bg-slate-200 mx-1 shrink-0"></div>
          {students.map((student) => (
            <Pill key={student.username} active={activeStudent === student.username} onClick={() => setActiveStudent(student.username)}>
              {student.photo ? (
                <img src={student.photo} alt="" className="w-4 h-4 rounded-full object-cover shrink-0" />
              ) : (
                <span className={`w-4 h-4 rounded-full flex items-center justify-center text-[8px] shrink-0 ${activeStudent === student.username ? 'bg-white/20 text-white' : 'bg-slate-100 text-slate-500'}`}>
                  {(student.name || student.username).charAt(0).toUpperCase()}
                </span>
              )}
              {(student.name || student.username).split(' ')[0]}
            </Pill>
          ))}
        </div>
      )}

      {/* CONTENT */}
      <div className="flex-1 flex flex-col relative z-10">
        {isLoading ? (
          <div className="flex items-center justify-center h-full min-h-30">
            <Loader2 className="w-6 h-6 text-indigo-400 animate-spin" />
          </div>
        ) : showingInsights ? (
          students.length === 0 ? (
            <EmptyState icon={<User size={28} />} title="No students yet" text="Students assigned to you will show here with the doubts they mark in their tracker." />
          ) : classDoubts.length > 0 ? (
            <div className="flex flex-col gap-2 w-full">
              <p className="text-[9px] font-bold text-slate-400 uppercase tracking-widest mb-1 px-1">Doubts your students marked</p>
              {classDoubts.map((doubt, idx) => (
                <div key={idx} className="flex items-center justify-between gap-2 p-2.5 bg-red-50/50 border border-red-100 rounded-xl">
                  <div className="flex flex-col min-w-0">
                    <span className="text-xs font-bold text-slate-800 truncate">{doubt.title}</span>
                    <span className="text-[9px] font-bold text-slate-400 uppercase truncate">
                      {[doubt.subject, doubt.students.join(', ')].filter(Boolean).join(' · ')}
                    </span>
                  </div>
                  <div className="flex items-center gap-1.5 bg-white px-2 py-1 rounded-lg border border-red-100 shadow-sm shrink-0" title={`${doubt.count} ${doubt.count === 1 ? 'student' : 'students'}`}>
                    <User size={10} className="text-red-500" />
                    <span className="text-xs font-bold text-red-600">{doubt.count}</span>
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <EmptyState icon={<Zap size={28} />} title="Clear skies" text="No doubts marked by your students right now." />
          )
        ) : (() => {
          const courses = isTeacher ? studentCourses : myCourses;
          if (courses.length > 0) return <CourseView courses={courses} onOpen={openTracker} />;
          if (isTeacher && loadFailed) return <EmptyState icon={<Target size={28} />} title="Couldn't load" text={`${activeName}'s progress didn't load. Try again in a moment.`} />;
          return (
            <EmptyState
              icon={<Target size={28} />}
              title="No course yet"
              text={isTeacher ? `${activeName} has no course in the Syllabus Tracker yet.` : "Add a course in the Syllabus Tracker and tick topics as you finish them to see your progress here."}
            />
          );
        })()}
      </div>
    </div>
  );
};

export default SyllabusWidget;
