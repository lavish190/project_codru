import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { Download, Loader2, X } from "lucide-react";
import type { Lead, Task } from "./CRM";
import { dayOf, saveLeadsCsv, saveLeadsExcel, stageOf } from "../utils/leadsFile";

interface Member { _id: string; name: string; username: string }
interface Props {
  leads: Lead[];
  tasks: Task[];
  stages: string[];
  team: Member[];
  staff?: string; // the team filter that is on, as the starting choice
  onClose: () => void;
  onDone: (message: string) => void;
}

const NOBODY = "-"; // no username looks like this
const daysAgo = (n: number) => { const d = new Date(); d.setDate(d.getDate() - n); return dayOf(d); };

/** Choose which leads, then save them as Excel or CSV */
const LeadsDownload = ({ leads, tasks, stages, team, staff = "", onClose, onDone }: Props) => {
  const [picked, setPicked] = useState<string[]>([]); // none = every stage
  const [member, setMember] = useState(staff);
  const [source, setSource] = useState("");
  const [added, setAdded] = useState("any");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [saving, setSaving] = useState("");
  const [error, setError] = useState("");

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const start = added === "dates" ? from : added === "any" ? "" : daysAgo(+added);
  const end = added === "dates" ? to : "";
  const inGroup = leads.filter((l) => {
    const day = l.createdAt ? dayOf(new Date(l.createdAt)) : ""; // no date: only under "Any time"
    const people = l.assignedTo || [];
    return (!member || (member === NOBODY ? !people.length : people.some((u) => u.username === member)))
      && (!source || l.sources?.includes(source))
      && (!start || day >= start) && (!end || (!!day && day <= end));
  });
  const chosen = picked.length ? inGroup.filter((l) => picked.includes(stageOf(l))) : inGroup;
  const sources = [...new Set(leads.flatMap((l) => l.sources || []))].sort();

  const toggle = (stage: string) => setPicked((now) => (now.includes(stage) ? now.filter((s) => s !== stage) : [...now, stage]));

  const download = async (kind: "excel" | "csv") => {
    if (saving || !chosen.length) return;
    setSaving(kind);
    setError("");
    try {
      const name = `CuTe leads - ${picked.length ? stages.filter((s) => picked.includes(s)).join(", ") : "All"} - ${dayOf(new Date())}`;
      await (kind === "excel" ? saveLeadsExcel : saveLeadsCsv)(name, chosen, tasks);
      onDone(`${chosen.length} lead${chosen.length === 1 ? "" : "s"} downloaded.`);
    } catch (err) {
      console.error("Leads download failed:", err);
      setError("Couldn't make the file. Check your connection and try again.");
      setSaving("");
    }
  };

  const label = "text-[10px] font-black text-slate-400 uppercase tracking-widest ml-1";
  const field = "w-full mt-1 px-3 py-2.5 bg-slate-50 border border-slate-200 rounded-xl outline-none focus:border-brand-blue text-base sm:text-sm";
  const chip = (on: boolean) => `px-3 py-1.5 rounded-full border text-sm font-bold transition-colors ${on ? "bg-brand-blue border-brand-blue text-white" : "bg-white border-slate-200 text-slate-600 hover:border-brand-blue"}`;

  return createPortal(
    <div className="fixed inset-0 z-10000 flex items-center justify-center bg-slate-900/60 backdrop-blur-sm p-4">
      <div role="dialog" aria-modal="true" aria-label="Download leads" className="bg-white rounded-2xl w-full max-w-lg max-h-full overflow-hidden shadow-2xl flex flex-col">
        <div className="p-4 flex justify-between items-center bg-brand-blue text-white shrink-0">
          <div className="flex items-center gap-2"><Download size={20} /><h3 className="text-lg font-bold">Download leads</h3></div>
          <button onClick={onClose} aria-label="Close" className="hover:bg-white/20 p-1.5 rounded-full transition"><X size={20} /></button>
        </div>

        <div className="p-4 space-y-4 overflow-y-auto">
          <div>
            <span className={label}>Stages (pick one or more)</span>
            <div className="flex flex-wrap gap-2 mt-1.5">
              <button onClick={() => setPicked([])} aria-pressed={!picked.length} className={chip(!picked.length)}>All {inGroup.length}</button>
              {stages.map((s) => (
                <button key={s} onClick={() => toggle(s)} aria-pressed={picked.includes(s)} className={chip(picked.includes(s))}>
                  {s} {inGroup.filter((l) => stageOf(l) === s).length}
                </button>
              ))}
            </div>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <label className="block"><span className={label}>Assigned to</span>
              <select value={member} onChange={(e) => setMember(e.target.value)} className={field}>
                <option value="">Everyone</option>
                <option value={NOBODY}>Nobody yet</option>
                {team.map((m) => <option key={m._id} value={m.username}>{m.name}</option>)}
              </select>
            </label>
            <label className="block"><span className={label}>Came from</span>
              <select value={source} onChange={(e) => setSource(e.target.value)} className={`${field} capitalize`}>
                <option value="">Anywhere</option>
                {sources.map((s) => <option key={s} value={s}>{s}</option>)}
              </select>
            </label>
            <label className="block col-span-2"><span className={label}>Added</span>
              <select value={added} onChange={(e) => setAdded(e.target.value)} className={field}>
                <option value="any">Any time</option>
                <option value="0">Today</option>
                <option value="6">Last 7 days</option>
                <option value="29">Last 30 days</option>
                <option value="dates">Choose dates</option>
              </select>
            </label>
            {added === "dates" && <>
              <label className="block min-w-0"><span className={label}>From</span><input type="date" value={from} max={to || undefined} onChange={(e) => setFrom(e.target.value)} className={field} /></label>
              <label className="block min-w-0"><span className={label}>To</span><input type="date" value={to} min={from || undefined} onChange={(e) => setTo(e.target.value)} className={field} /></label>
            </>}
          </div>
        </div>

        <div className="p-4 border-t border-gray-100 space-y-3 shrink-0">
          {error ? <p role="alert" className="text-xs font-bold text-rose-600">{error}</p>
            : <p className="text-sm font-bold text-slate-600">{chosen.length ? `${chosen.length} lead${chosen.length === 1 ? "" : "s"} in the file` : "No leads match this"}</p>}
          <div className="flex gap-3">
            {([["excel", "Excel", "bg-brand-orange text-white"], ["csv", "CSV", "bg-slate-100 text-slate-700"]] as const).map(([kind, text, look]) => (
              <button key={kind} onClick={() => download(kind)} disabled={!chosen.length || !!saving}
                className={`flex-1 py-3 font-bold rounded-xl flex items-center justify-center gap-2 disabled:opacity-50 ${look}`}>
                {saving === kind ? <Loader2 size={18} className="animate-spin" /> : <Download size={18} />} {text}
              </button>
            ))}
          </div>
        </div>
      </div>
    </div>,
    document.body
  );
};

export default LeadsDownload;
