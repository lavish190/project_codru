import { useEffect, useState } from "react";
import axios from "axios";
import { AlertCircle, X } from "lucide-react";
import { ALL_ZONES, INDIA, cityOf, toIndianTime } from "../utils/meetingTime";

const API_BASE = (import.meta.env.VITE_API || "http://localhost:8080").replace(/\/$/, "");
const LENGTHS = [15, 30, 45, 60, 90];
const EMAIL = /^[^\s@<>,;"]+@[^\s@<>,;"]+\.[a-z]{2,}$/i;

export interface MeetingDraft { at: string; minutes: number; timeZone: string; people: string[] } // people: team usernames or emails
interface Person { username: string; name: string }

/** Day and time, length, the parent's time zone and who is invited, for a message that carries a Google Meet link */
const MeetingFields = ({ leadId, leadEmail, team, value, onChange, typing, onTyping }: {
  leadId: string; leadEmail?: string; team: Person[]; value: MeetingDraft; onChange: (value: MeetingDraft) => void;
  typing: string; onTyping: (text: string) => void;
}) => {
  const [clashes, setClashes] = useState<{ title: string; time: string }[]>([]);
  const { at, minutes, timeZone, people } = value;

  useEffect(() => {
    setClashes([]);
    if (!at) return;
    const stop = new AbortController();
    const timer = setTimeout(() => {
      axios.get(`${API_BASE}/leads/${leadId}/meeting-clashes`, { params: { at, minutes }, signal: stop.signal })
        .then((res) => setClashes(res.data.clashes)).catch(() => {});
    }, 400);
    return () => { clearTimeout(timer); stop.abort(); };
  }, [at, minutes, leadId]);

  const add = (person: string) => {
    if (!people.includes(person)) onChange({ ...value, people: [...people, person] });
    onTyping("");
  };
  const find = typing.trim().toLowerCase();
  const suggestions = find ? team.filter((m) => !people.includes(m.username) && `${m.name} ${m.username}`.toLowerCase().includes(find)).slice(0, 5) : [];
  const parentEmail = leadEmail?.trim().toLowerCase();
  const nameOf = (person: string) => team.find((m) => m.username === person)?.name || person;

  const label = "text-[10px] font-black text-slate-400 uppercase tracking-widest ml-1";
  const field = "w-full mt-1 px-4 py-2.5 bg-slate-50 border border-slate-200 rounded-xl outline-none focus:border-brand-blue text-base sm:text-sm";

  return (
    <div className="space-y-3">
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        <label className="block col-span-2"><span className={label}>Day and time (Indian time)</span>
          <input type="datetime-local" value={at} min={toIndianTime(new Date())} onChange={(e) => onChange({ ...value, at: e.target.value })} className={field} />
        </label>
        <label className="block"><span className={label}>Length</span>
          <select value={minutes} onChange={(e) => onChange({ ...value, minutes: +e.target.value })} className={field}>
            {LENGTHS.map((m) => <option key={m} value={m}>{m} min</option>)}
          </select>
        </label>
        <label className="block"><span className={label}>Parent is in</span>
          <select value={timeZone} onChange={(e) => onChange({ ...value, timeZone: e.target.value })} className={`${field} ${timeZone ? "" : "border-amber-400"}`}>
            {!timeZone && <option value="">Choose</option>}
            <option value={INDIA}>India</option>
            {ALL_ZONES.map((zone) => <option key={zone} value={zone}>{cityOf(zone)}</option>)}
          </select>
        </label>
      </div>
      {clashes.length > 0 && (
        <p className="text-xs font-bold text-amber-600 flex gap-1.5"><AlertCircle size={14} className="shrink-0 mt-px" />
          <span>Also around this time: {clashes.map((c) => `${c.title} (${c.time})`).join(", ")}</span></p>
      )}
      <div>
        <label htmlFor="meeting-people" className={label}>Invite people (optional)</label>
        <div className="mt-1 px-2 py-1.5 flex flex-wrap items-center gap-1.5 bg-slate-50 border border-slate-200 rounded-xl focus-within:border-brand-blue">
          {people.map((person) => (
            <span key={person} className="flex items-center gap-1 pl-2.5 pr-1 py-1 bg-blue-50 text-brand-blue text-xs font-bold rounded-lg min-w-0">
              <span className="truncate">{nameOf(person)}</span>
              <button type="button" aria-label={`Remove ${nameOf(person)}`} onClick={() => onChange({ ...value, people: people.filter((p) => p !== person) })} className="p-1 rounded hover:bg-blue-100"><X size={12} /></button>
            </span>
          ))}
          <input id="meeting-people" value={typing} onChange={(e) => onTyping(e.target.value)} placeholder="Team member or email" autoComplete="off"
            onKeyDown={(e) => {
              if (e.key !== "Enter" && e.key !== "," && e.key !== " ") return;
              if (EMAIL.test(find)) { e.preventDefault(); add(find); }
              else if (e.key === "Enter" && suggestions[0]) { e.preventDefault(); add(suggestions[0].username); }
            }}
            className="flex-1 min-w-36 px-2 py-1 bg-transparent outline-none text-base sm:text-sm" />
        </div>
        {(suggestions.length > 0 || EMAIL.test(find) || (!find && parentEmail && EMAIL.test(parentEmail) && !people.includes(parentEmail))) && (
          <div className="mt-1.5 flex flex-wrap gap-1.5">
            {suggestions.map((m) => <Suggestion key={m.username} text={m.name} onClick={() => add(m.username)} />)}
            {EMAIL.test(find) && <Suggestion text={find} onClick={() => add(find)} />}
            {!find && parentEmail && <Suggestion text={`Parent: ${parentEmail}`} onClick={() => add(parentEmail)} />}
          </div>
        )}
        <p className="mt-1 ml-1 text-[11px] text-slate-500">They get Google's invitation by email. The parent gets the link on WhatsApp either way.</p>
      </div>
    </div>
  );
};

const Suggestion = ({ text, onClick }: { text: string; onClick: () => void }) => (
  <button type="button" onClick={onClick} className="max-w-full truncate px-2.5 py-1.5 bg-white border border-slate-200 rounded-lg text-xs font-bold text-slate-600 hover:border-brand-blue hover:text-brand-blue">+ {text}</button>
);

export const isEmail = (text: string) => EMAIL.test(text.trim());
export default MeetingFields;
