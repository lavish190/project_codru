import { useEffect, useMemo, useState } from "react";
import {
  Lightbulb, Plus, Edit, Trash2, Loader2, Search, Star, Eye, Heart, TrendingUp, ArrowLeft, ExternalLink, FileText,
} from "lucide-react";
import Muialert from "./Muialert";

// "Problems we solve" on the website: one hub page (/problems-we-solve) and one page per
// problem (/problems/<slug>). Saving here rebuilds the site about a minute later.
const SITE = "https://curiousteamlearning.com";
const AGE_OPTIONS = [
  { value: "4-6", label: "Ages 4–6" },
  { value: "7-14", label: "Ages 7–14" },
  { value: "15-19", label: "Ages 15–19" },
];

interface ProblemLink { label: string; url: string }
interface Problem {
  _id: string;
  slug: string;
  title: string;
  quote: string;
  summary: string;
  category: string;
  ages: string[];
  signs: string[];
  why: string;
  howWeHelp: string[];
  tryAtHome: string[];
  tags: string[];
  links: ProblemLink[];
  pinned: boolean;
  status: "draft" | "published";
  trend: number;
  meToo: number;
  totalViews: number;
  views7: number;
  updated: string | null;
}

// The editor keeps lists as one item per line, the way people type them.
interface FormState {
  title: string; quote: string; summary: string; category: string; ages: string[];
  signs: string; why: string; howWeHelp: string; tryAtHome: string; tags: string; links: string; pinned: boolean;
}
const emptyForm: FormState = {
  title: "", quote: "", summary: "", category: "", ages: [], signs: "", why: "", howWeHelp: "", tryAtHome: "", tags: "", links: "", pinned: false,
};
const toForm = (p: Problem): FormState => ({
  title: p.title, quote: p.quote, summary: p.summary, category: p.category, ages: p.ages || [],
  signs: (p.signs || []).join("\n"), why: p.why, howWeHelp: (p.howWeHelp || []).join("\n"),
  tryAtHome: (p.tryAtHome || []).join("\n"), tags: (p.tags || []).join(", "),
  links: (p.links || []).map((l) => `${l.label} | ${l.url}`).join("\n"), pinned: !!p.pinned,
});
const lines = (s: string) => s.split("\n").map((x) => x.trim()).filter(Boolean);
const toPayload = (f: FormState, status: "draft" | "published") => ({
  title: f.title, quote: f.quote, summary: f.summary, category: f.category, ages: f.ages,
  signs: lines(f.signs), why: f.why, howWeHelp: lines(f.howWeHelp), tryAtHome: lines(f.tryAtHome),
  tags: f.tags, pinned: f.pinned, status,
  links: lines(f.links).map((l) => {
    const i = l.lastIndexOf("|");
    return i === -1 ? { label: l, url: l } : { label: l.slice(0, i).trim(), url: l.slice(i + 1).trim() };
  }),
});

type Filter = "all" | "published" | "draft";

const api = (path: string, init: RequestInit = {}) =>
  fetch(`${import.meta.env.VITE_API}${path}`, {
    ...init,
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${localStorage.getItem("jwtoken")}`, ...(init.headers || {}) },
  });

const inputCls = "w-full rounded-xl border border-gray-200 bg-white px-3.5 py-2.5 text-sm text-gray-900 placeholder:text-gray-400 focus:border-brand-blue focus:ring-2 focus:ring-brand-blue/15 outline-none transition";
const labelCls = "block text-[11px] font-black uppercase tracking-widest text-gray-400 mb-1.5";

const ManageProblems = () => {
  const [problems, setProblems] = useState<Problem[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [filter, setFilter] = useState<Filter>("all");
  const [query, setQuery] = useState("");
  const [editing, setEditing] = useState<Problem | "new" | null>(null);
  const [form, setForm] = useState<FormState>(emptyForm);
  const [isSaving, setIsSaving] = useState(false);
  const [alert, setAlert] = useState<{ message: string; type: "success" | "error" } | null>(null);

  const load = async () => {
    try {
      const res = await api("problems/admin");
      if (res.ok) setProblems(await res.json());
    } catch (err) {
      console.error("Failed to load problems", err);
    } finally {
      setIsLoading(false);
    }
  };
  useEffect(() => { load(); }, []);

  const categories = useMemo(
    () => Array.from(new Set(problems.map((p) => p.category).filter(Boolean))).sort(),
    [problems]
  );

  const shown = useMemo(() => {
    const q = query.trim().toLowerCase();
    return problems
      .filter((p) => filter === "all" || p.status === filter)
      .filter((p) => !q || [p.title, p.summary, p.category, ...(p.tags || [])].join(" ").toLowerCase().includes(q))
      .sort((a, b) => Number(b.pinned) - Number(a.pinned) || b.trend - a.trend);
  }, [problems, filter, query]);

  const openEditor = (p: Problem | "new") => {
    setEditing(p);
    setForm(p === "new" ? emptyForm : toForm(p));
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  const save = async (status: "draft" | "published") => {
    if (!form.title.trim()) {
      setAlert({ message: "Add a title first.", type: "error" });
      return;
    }
    setIsSaving(true);
    try {
      const isNew = editing === "new";
      const res = await api(isNew ? "problems" : `problems/${(editing as Problem)._id}`, {
        method: isNew ? "POST" : "PUT",
        body: JSON.stringify(toPayload(form, status)),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || "Could not save");
      setAlert({
        message: status === "published" ? "Saved. The website updates in a few minutes." : "Saved as a draft. It isn't on the website.",
        type: "success",
      });
      setEditing(null);
      load();
    } catch (err: any) {
      setAlert({ message: err.message, type: "error" });
    } finally {
      setIsSaving(false);
    }
  };

  const remove = async (p: Problem) => {
    if (!window.confirm(`Delete "${p.title}"? Its page will be removed from the website.`)) return;
    try {
      const res = await api(`problems/${p._id}`, { method: "DELETE" });
      if (!res.ok) throw new Error("Could not delete");
      setProblems((prev) => prev.filter((x) => x._id !== p._id));
      setAlert({ message: "Deleted. The website updates in a few minutes.", type: "success" });
    } catch (err: any) {
      setAlert({ message: err.message, type: "error" });
    }
  };

  const set = <K extends keyof FormState>(key: K, value: FormState[K]) => setForm((f) => ({ ...f, [key]: value }));

  const toast = alert && <Muialert message={alert.message} severity={alert.type} onClose={() => setAlert(null)} />;

  // ---------------- Editor ----------------
  if (editing) {
    const isNew = editing === "new";
    const wasPublished = !isNew && (editing as Problem).status === "published";
    return (
      <div className="max-w-3xl mx-auto w-full pb-10 sm:px-4">
        {toast}
        <button onClick={() => setEditing(null)} className="flex items-center gap-1.5 text-sm font-bold text-gray-500 hover:text-brand-blue mb-4 px-4 sm:px-0">
          <ArrowLeft size={16} /> All problems
        </button>

        <div className="bg-white md:rounded-3xl border-y md:border border-gray-100 shadow-sm p-5 md:p-8 space-y-5">
          <div>
            <h2 className="text-xl md:text-2xl font-display font-bold text-gray-900">{isNew ? "New problem" : "Edit problem"}</h2>
            {!isNew && (
              <a href={`${SITE}/problems/${(editing as Problem).slug}`} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-xs font-bold text-brand-blue mt-1 hover:underline">
                /problems/{(editing as Problem).slug} <ExternalLink size={12} />
              </a>
            )}
          </div>

          <div>
            <label className={labelCls}>Problem, in a parent's words</label>
            <input className={inputCls} value={form.title} maxLength={140} onChange={(e) => set("title", e.target.value)} placeholder="e.g. My child is on a screen all day" />
            {isNew && <p className="text-[11px] text-gray-400 mt-1">The page address is made from this and stays the same after you save.</p>}
          </div>

          <div>
            <label className={labelCls}>What parents tell us (quote)</label>
            <input className={inputCls} value={form.quote} maxLength={300} onChange={(e) => set("quote", e.target.value)} placeholder="The moment there's nothing to do, the phone comes out." />
          </div>

          <div>
            <label className={labelCls}>Short summary · Google shows this ({form.summary.length}/160)</label>
            <textarea className={`${inputCls} min-h-[72px]`} value={form.summary} maxLength={160} onChange={(e) => set("summary", e.target.value)} />
          </div>

          <div className="grid md:grid-cols-2 gap-5">
            <div>
              <label className={labelCls}>Category</label>
              <input className={inputCls} value={form.category} list="problem-categories" maxLength={60} onChange={(e) => set("category", e.target.value)} placeholder="e.g. Screen time" />
              <datalist id="problem-categories">{categories.map((c) => <option key={c} value={c} />)}</datalist>
            </div>
            <div>
              <label className={labelCls}>Ages</label>
              <div className="flex flex-wrap gap-2">
                {AGE_OPTIONS.map((a) => {
                  const on = form.ages.includes(a.value);
                  return (
                    <button key={a.value} type="button"
                      onClick={() => set("ages", on ? form.ages.filter((x) => x !== a.value) : [...form.ages, a.value])}
                      className={`px-3 py-2 rounded-xl text-xs font-bold border transition ${on ? "bg-blue-50 border-brand-blue text-brand-blue" : "bg-white border-gray-200 text-gray-500 hover:border-gray-300"}`}>
                      {a.label}
                    </button>
                  );
                })}
              </div>
            </div>
          </div>

          <div>
            <label className={labelCls}>Signs parents notice · one per line</label>
            <textarea className={`${inputCls} min-h-[96px]`} value={form.signs} onChange={(e) => set("signs", e.target.value)} />
          </div>

          <div>
            <label className={labelCls}>Why it happens · blank line between paragraphs</label>
            <textarea className={`${inputCls} min-h-[140px]`} value={form.why} maxLength={3000} onChange={(e) => set("why", e.target.value)} />
          </div>

          <div>
            <label className={labelCls}>How CuTe helps · one per line</label>
            <textarea className={`${inputCls} min-h-[96px]`} value={form.howWeHelp} onChange={(e) => set("howWeHelp", e.target.value)} />
          </div>

          <div>
            <label className={labelCls}>What you can try at home · one per line</label>
            <textarea className={`${inputCls} min-h-[80px]`} value={form.tryAtHome} onChange={(e) => set("tryAtHome", e.target.value)} />
          </div>

          <div>
            <label className={labelCls}>Search words · comma separated (Hindi / Hinglish welcome)</label>
            <input className={inputCls} value={form.tags} onChange={(e) => set("tags", e.target.value)} placeholder="screen time, mobile ki aadat, gaming" />
          </div>

          <div>
            <label className={labelCls}>Read more links · one per line: Label | /blog/...</label>
            <textarea className={`${inputCls} min-h-[64px] font-mono text-xs`} value={form.links} onChange={(e) => set("links", e.target.value)} placeholder="My child is on a screen all day | /blog/my-child-is-on-a-screen-all-day-mnqq" />
          </div>

          <label className="flex items-center gap-2.5 text-sm font-bold text-gray-700 cursor-pointer select-none">
            <input type="checkbox" checked={form.pinned} onChange={(e) => set("pinned", e.target.checked)} className="w-4 h-4 accent-[#ed7f23]" />
            Pin to the top of the website list
          </label>

          {/* Main action with a small "Draft" segment on its right */}
          <div className="flex justify-end pt-2">
            <div className="inline-flex items-stretch rounded-full bg-brand-blue text-white shadow-md shadow-brand-blue/20 overflow-hidden divide-x divide-white/20">
              <button disabled={isSaving} onClick={() => save("published")} className="px-6 py-2.5 text-sm font-bold hover:bg-white/10 disabled:opacity-60 flex items-center gap-2">
                {isSaving && <Loader2 size={16} className="animate-spin" />}
                {wasPublished ? "Save changes" : "Publish"}
              </button>
              <button disabled={isSaving} onClick={() => save("draft")} title={wasPublished ? "Take it off the website and keep it as a draft" : "Save without publishing"}
                className="w-16 flex flex-col items-center justify-center hover:bg-white/10 disabled:opacity-60">
                <FileText size={14} />
                <span className="text-[9px] font-bold leading-none mt-0.5">Draft</span>
              </button>
            </div>
          </div>
        </div>
      </div>
    );
  }

  // ---------------- List ----------------
  return (
    <div className="max-w-6xl mx-auto w-full pb-10 sm:px-4">
      {toast}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 mb-6 px-4 sm:px-0">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-full bg-orange-50 text-brand-orange flex items-center justify-center shrink-0">
            <Lightbulb className="w-5 h-5" />
          </div>
          <div>
            <h2 className="text-xl md:text-2xl font-display font-bold text-gray-900">Problems We Solve</h2>
            <a href={`${SITE}/problems-we-solve`} target="_blank" rel="noreferrer" className="text-xs font-bold text-gray-500 uppercase tracking-widest mt-0.5 hover:text-brand-blue inline-flex items-center gap-1">
              Website page <ExternalLink size={11} />
            </a>
          </div>
        </div>
        <button onClick={() => openEditor("new")} className="self-start md:self-auto inline-flex items-center gap-2 px-5 py-2.5 rounded-full bg-brand-blue text-white text-sm font-bold shadow-md shadow-brand-blue/20 hover:bg-blue-700 transition">
          <Plus size={16} /> Add problem
        </button>
      </div>

      <div className="flex flex-col md:flex-row gap-3 mb-4 px-4 sm:px-0">
        <div className="relative flex-1">
          <Search size={16} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-gray-400" />
          <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search problems" className={`${inputCls} pl-10`} />
        </div>
        <div className="bg-gray-100/80 p-1 rounded-xl flex items-center shadow-inner">
          {(["all", "published", "draft"] as Filter[]).map((f) => (
            <button key={f} onClick={() => setFilter(f)}
              className={`flex-1 md:flex-none capitalize px-4 py-2 rounded-lg text-sm font-bold transition-all ${filter === f ? "bg-white text-brand-blue shadow-sm ring-1 ring-gray-900/5" : "text-gray-500 hover:text-gray-700"}`}>
              {f === "draft" ? "Drafts" : f}
            </button>
          ))}
        </div>
      </div>

      <div className="bg-white md:rounded-3xl shadow-sm border-y md:border border-gray-100 overflow-hidden">
        {isLoading ? (
          <div className="p-12 flex justify-center"><Loader2 className="w-8 h-8 text-brand-blue animate-spin" /></div>
        ) : shown.length === 0 ? (
          <div className="p-16 text-center">
            <Lightbulb className="w-10 h-10 text-gray-300 mx-auto mb-3" />
            <h3 className="text-lg font-bold text-gray-900">No problems here yet</h3>
            <p className="text-sm text-gray-500 mt-1">Add one, or change the search.</p>
          </div>
        ) : (
          <ul className="divide-y divide-gray-50">
            {shown.map((p, i) => (
              <li key={p._id} className="p-4 md:px-6 flex flex-col md:flex-row md:items-center gap-3 hover:bg-slate-50/80 transition-colors group">
                <div className="flex items-start gap-3 flex-1 min-w-0">
                  <span className="w-6 text-right text-xs font-black text-gray-300 pt-0.5 shrink-0">{i + 1}</span>
                  <div className="min-w-0">
                    <p className="font-bold text-gray-900 flex items-center gap-1.5">
                      {p.pinned && <Star size={14} className="text-brand-orange fill-brand-orange shrink-0" />}
                      <span className="truncate">{p.title}</span>
                    </p>
                    <div className="flex flex-wrap items-center gap-2 mt-1">
                      {p.category && <span className="text-[10px] font-bold text-brand-blue bg-blue-50 px-2 py-0.5 rounded-full">{p.category}</span>}
                      {p.status === "draft"
                        ? <span className="text-[10px] font-bold uppercase tracking-widest text-amber-600 bg-amber-50 px-1.5 py-0.5 rounded-md">Draft</span>
                        : <span className="text-[10px] font-bold uppercase tracking-widest text-emerald-600 bg-emerald-50 px-1.5 py-0.5 rounded-md">Live</span>}
                    </div>
                  </div>
                </div>
                <div className="flex items-center gap-4 pl-9 md:pl-0 text-xs font-bold text-gray-500">
                  <span className="flex items-center gap-1" title="Trending score (recent visits and taps, fading weekly)"><TrendingUp size={14} className="text-brand-orange" />{p.trend}</span>
                  <span className="flex items-center gap-1" title="Page views in the last 7 days"><Eye size={14} />{p.views7}</span>
                  <span className="flex items-center gap-1" title="&quot;This is us too&quot; taps"><Heart size={14} className="text-rose-400" />{p.meToo}</span>
                  <div className="flex items-center gap-2 ml-auto md:ml-4 md:opacity-0 md:group-hover:opacity-100 transition-opacity">
                    <button onClick={() => openEditor(p)} className="p-2 text-brand-blue bg-white border border-gray-200 hover:border-brand-blue hover:bg-blue-50 rounded-xl shadow-sm" title="Edit"><Edit size={16} /></button>
                    <button onClick={() => remove(p)} className="p-2 text-red-500 bg-white border border-gray-200 hover:border-red-500 hover:bg-red-50 rounded-xl shadow-sm" title="Delete"><Trash2 size={16} /></button>
                  </div>
                </div>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
};

export default ManageProblems;
