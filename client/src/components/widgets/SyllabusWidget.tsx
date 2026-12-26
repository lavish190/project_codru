// Overview card for the Syllabus Tracker: how far each syllabus is, as circles or as bars.
// Everyone sees their own. A teacher also gets the doubts of the class and every student, a
// parent their child. The numbers are counted the same way as on the Syllabus Tracker page.
import { useEffect, useState, type ReactNode } from 'react';
import { useNavigate } from 'react-router-dom';
import { BookOpen, ChartBar, ChevronRight, CircleGauge, Compass, HelpCircle, Loader2, RefreshCw, User, UserCircle, Zap } from 'lucide-react';
import { wheelScrollX } from '../../utils/wheelScrollX';
import { myUsername, type Person } from '../syllabus/api';
import { useExplorerReady } from '../syllabus/library';
import { firstName, plural } from '../syllabus/tree';
import { Avatar, ProgressBar, ProgressRing } from '../syllabus/ui';

interface Subject { _id: string; title: string; total: number; completed: number; percent: number }
interface Course { _id: string; course: string; total: number; completed: number; percent: number; openDoubts: number; subjects: Subject[] }
interface Doubt { title: string; subject: string; count: number; students: string[] }
type View = 'circle' | 'bar';

interface SyllabusWidgetProps {
  data?: { mode: 'student' | 'teacher'; courses: Course[]; students?: Person[]; doubts?: Doubt[]; child?: Person };
  view?: View;
  onView: (view: View) => void;
  onOpenSyllabus: (username: string | null) => void; // null = a teacher's Class Insights
}

const INSIGHTS = 'class-insights';

const SyllabusWidget = ({ data, view = 'circle', onView, onOpenSyllabus }: SyllabusWidgetProps) => {
  const navigate = useNavigate();
  const me = myUsername();
  const teacher = data?.mode === 'teacher';
  const others = [...(data?.child ? [data.child] : []), ...(data?.students || [])];
  const tabs = [
    ...(teacher ? [{ id: INSIGHTS, label: 'Class Insights', icon: <Zap size={12} /> }] : []),
    ...(data?.child ? [{ id: data.child.username, label: firstName(data.child.name), icon: <Avatar person={data.child} size={16} /> }] : []),
    { id: me, label: 'My syllabus', icon: <UserCircle size={12} /> },
    ...(data?.students || []).map((s) => ({ id: s.username, label: firstName(s.name), icon: <Avatar person={s} size={16} /> })),
  ];
  const [chosen, setChosen] = useState('');
  const active = tabs.some((t) => t.id === chosen) ? chosen : tabs[0].id;
  const [loaded, setLoaded] = useState<Record<string, Course[]>>({ [me]: data?.courses || [] });
  const [failed, setFailed] = useState('');
  const [courseId, setCourseId] = useState('');

  useEffect(() => { setLoaded((now) => ({ ...now, [me]: data?.courses || [] })); }, [data]);

  // Someone else's progress loads when their name is tapped
  useEffect(() => {
    if (active === INSIGHTS || active === me) return;
    let left = false;
    setFailed('');
    fetch(`${import.meta.env.VITE_API}dashboard-overview/syllabus/${encodeURIComponent(active)}`)
      .then((res) => (res.ok ? res.json() : Promise.reject(new Error(String(res.status)))))
      .then((result) => { if (!left) setLoaded((now) => ({ ...now, [active]: result.courses || [] })); })
      .catch(() => { if (!left) setFailed(active); });
    return () => { left = true; };
  }, [active, data]);

  const courses = loaded[active];
  const course = courses?.find((c) => c._id === courseId) || courses?.[0];
  const who = firstName(others.find((p) => p.username === active)?.name || active);
  const open = () => onOpenSyllabus(active === INSIGHTS ? null : active);
  useExplorerReady(active === me && Boolean(courses) && !course);

  return (
    <div className="@container flex flex-col h-full">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2 mb-4 shrink-0">
        <div className="flex items-center gap-2 mr-auto">
          <div className="w-1.5 h-1.5 rounded-full bg-indigo-500 shadow-[0_0_8px_rgba(99,102,241,0.5)]" />
          <h3 className="text-[10px] font-black text-slate-400 uppercase tracking-[0.2em] whitespace-nowrap">{active === INSIGHTS ? 'Class Insights' : 'Syllabus'}</h3>
        </div>
        {course && active !== INSIGHTS && (
          <div className="flex p-0.5 rounded-full bg-slate-100 shrink-0" role="group" aria-label="Show progress as">
            {([['circle', CircleGauge, 'Circles'], ['bar', ChartBar, 'Bars']] as const).map(([id, Icon, label]) => (
              <button
                key={id} type="button" title={label} aria-label={label} aria-pressed={view === id} onClick={() => onView(id)}
                className={`p-2 rounded-full transition ${view === id ? 'bg-white text-brand-blue shadow-sm' : 'text-slate-400 hover:text-slate-600'}`}
              >
                <Icon size={14} />
              </button>
            ))}
          </div>
        )}
        <button type="button" onClick={open} className="text-[10px] font-bold text-brand-blue hover:underline flex items-center gap-1 whitespace-nowrap shrink-0">
          View Tracker <ChevronRight size={10} />
        </button>
      </div>

      {tabs.length > 1 && (
        <Pills>
          {tabs.map((t) => <Pill key={t.id} active={active === t.id} onClick={() => { setChosen(t.id); setCourseId(''); }}>{t.icon}{t.label}</Pill>)}
        </Pills>
      )}

      {active === INSIGHTS ? (
        !data?.students?.length ? <Empty icon={<User size={28} />} title="No students yet" text="Your students show here with the doubts they mark in their tracker." />
          : !data.doubts?.length ? <Empty icon={<Zap size={28} />} title="All clear" text="Nobody in your class has an open doubt right now." />
            : <Doubts doubts={data.doubts} onOpen={open} />
      ) : failed === active && !courses ? (
        <Empty icon={<RefreshCw size={28} />} title="Couldn't load" text={`${who}'s progress didn't load. Please try again in a moment.`} />
      ) : !courses ? (
        <div className="flex-1 flex items-center justify-center min-h-30"><Loader2 className="w-6 h-6 text-indigo-400 animate-spin" /></div>
      ) : !course ? (
        <Empty
          icon={<BookOpen size={28} />}
          title={active === me ? 'What do you want to learn?' : 'No syllabus yet'}
          text={active === me ? 'Look through every class and exam, add what you like, and see here how far you are.' : `${who} has nothing in the Syllabus Tracker yet.`}
          action={active === me && <button type="button" onClick={() => navigate('/edit-syllabus?explore', { state: { depth: 1 } })} className="mt-3 inline-flex items-center gap-1.5 px-4 py-2 rounded-full bg-brand-blue text-white text-xs font-bold hover:bg-blue-700 transition"><Compass size={14} /> Explore</button>}
        />
      ) : (
        <>
          {courses.length > 1 && (
            <Pills>{courses.map((c) => <Pill key={c._id} active={c._id === course._id} onClick={() => setCourseId(c._id)}>{c.course}</Pill>)}</Pills>
          )}
          {view === 'bar' ? <Bars course={course} onOpen={open} /> : <Circles course={course} onOpen={open} />}
        </>
      )}
    </div>
  );
};

const Summary = ({ course }: { course: Course }) => (
  <span className="block flex-1 @xl:flex-none min-w-[min(100%,7rem)]">
    <span className="block text-sm font-bold text-slate-800 leading-snug wrap-break-word">{course.course}</span>
    <span className="block text-[11px] text-slate-500 mt-0.5">{course.completed.toLocaleString()} of {plural(course.total, 'topic')} done</span>
    {course.openDoubts > 0 && (
      <span className="inline-flex items-center gap-1 mt-1.5 px-2 py-0.5 rounded-full bg-red-50 text-red-600 border border-red-100 text-[10px] font-bold"><HelpCircle size={11} /> {plural(course.openDoubts, 'doubt')}</span>
    )}
  </span>
);

// On a wide card (2/3 or full width) the whole syllabus sits left of its subjects
const Circles = ({ course, onOpen }: { course: Course; onOpen: () => void }) => (
  <div className="flex flex-col @xl:flex-row gap-5 @xl:gap-8">
    <button type="button" onClick={onOpen} className="flex flex-wrap @xl:flex-col items-center gap-x-4 gap-y-2 @xl:gap-3 p-3 @xl:p-5 rounded-2xl bg-slate-50 hover:bg-blue-50/60 transition text-left @xl:text-center @xl:w-48 @xl:shrink-0">
      <ProgressRing percent={course.percent} size={84} stroke={9} textClass="text-lg" />
      <Summary course={course} />
    </button>
    <div className="flex-1 min-w-0 grid grid-cols-2 @[12rem]:grid-cols-3 @md:grid-cols-4 @3xl:grid-cols-5 gap-x-2 gap-y-4 content-start">
      {course.subjects.map((s) => (
        <div key={s._id} className="flex flex-col items-center text-center min-w-0" title={`${s.title}: ${s.completed} of ${s.total}`}>
          <ProgressRing percent={s.percent} size={54} stroke={6} textClass="text-[11px]" />
          <span className="mt-1.5 w-full text-[10px] font-bold text-slate-700 leading-tight line-clamp-2 wrap-break-word">{s.title}</span>
          <span className="text-[10px] text-slate-400 tabular-nums">{s.completed}/{s.total}</span>
        </div>
      ))}
    </div>
  </div>
);

const Bars = ({ course, onOpen }: { course: Course; onOpen: () => void }) => (
  <div className="flex flex-col @xl:flex-row gap-5 @xl:gap-8">
    <button type="button" onClick={onOpen} className="block p-4 rounded-2xl bg-slate-50 hover:bg-blue-50/60 transition text-left @xl:w-64 @xl:shrink-0 @xl:self-start">
      <span className="flex flex-wrap items-start justify-between gap-x-3 gap-y-2 mb-3">
        <Summary course={course} />
        <span className="text-2xl font-black text-slate-800 leading-none tabular-nums">{course.percent}%</span>
      </span>
      <ProgressBar percent={course.percent} className="h-3 bg-slate-200!" />
    </button>
    <div className="flex-1 min-w-0 flex flex-col gap-3 px-1">
      {course.subjects.map((s) => (
        <div key={s._id} className="min-w-0">
          <div className="flex items-baseline justify-between gap-2 mb-1">
            <span className="text-[11px] font-bold text-slate-700 truncate">{s.title}</span>
            <span className="text-[10px] font-bold text-slate-400 tabular-nums shrink-0">{s.completed}/{s.total} · {s.percent}%</span>
          </div>
          <ProgressBar percent={s.percent} />
        </div>
      ))}
    </div>
  </div>
);

const Doubts = ({ doubts, onOpen }: { doubts: Doubt[]; onOpen: () => void }) => (
  <div className="flex flex-col gap-2 w-full">
    {doubts.map((doubt, i) => (
      <button key={i} type="button" onClick={onOpen} className="flex items-center justify-between gap-2 p-2.5 text-left bg-red-50/50 border border-red-100 rounded-xl hover:border-red-200 transition">
        <span className="min-w-0">
          <span className="block text-xs font-bold text-slate-800 truncate">{doubt.title}</span>
          <span className="block text-[9px] font-bold text-slate-400 uppercase truncate">{[doubt.subject, doubt.students.join(', ')].filter(Boolean).join(' · ')}</span>
        </span>
        <span className="flex items-center gap-1.5 bg-white px-2 py-1 rounded-lg border border-red-100 shadow-sm shrink-0" title={plural(doubt.count, 'student')}>
          <User size={10} className="text-red-500" /><span className="text-xs font-bold text-red-600">{doubt.count}</span>
        </span>
      </button>
    ))}
  </div>
);

const Pills = ({ children }: { children: ReactNode }) => (
  <div ref={wheelScrollX} className="flex items-center gap-2 overflow-x-auto overscroll-x-contain scrollbar-hide pb-3 w-full shrink-0">{children}</div>
);

const Pill = ({ active, onClick, children }: { active: boolean; onClick: () => void; children: ReactNode }) => (
  <button
    type="button" onClick={onClick} aria-pressed={active}
    className={`flex items-center gap-1.5 px-3 py-1.5 rounded-full text-[10px] font-bold whitespace-nowrap transition-all shrink-0 border ${
      active
        ? 'bg-brand-blue text-white border-brand-blue shadow-md shadow-blue-500/20'
        : 'bg-white text-slate-500 border-slate-200 hover:border-brand-blue/50 hover:bg-blue-50 hover:text-brand-blue'
    }`}
  >
    {children}
  </button>
);

const Empty = ({ icon, title, text, action }: { icon: ReactNode; title: string; text: string; action?: ReactNode }) => (
  <div className="flex-1 flex flex-col items-center justify-center text-slate-400 bg-slate-50 rounded-2xl border border-dashed border-slate-200 py-6 px-4 min-h-40">
    <div className="opacity-30 mb-2 text-indigo-500">{icon}</div>
    <h4 className="text-xs font-bold text-slate-700 mb-1">{title}</h4>
    <p className="text-[10px] text-slate-500 text-center leading-relaxed max-w-60">{text}</p>
    {action}
  </div>
);

export default SyllabusWidget;
