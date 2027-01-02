import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import axios from "axios";
import { showPhone } from "../utils/phone";
import { fromIndianTime, meetingTimeText, toIndianTime, zoneOfPhone } from "../utils/meetingTime";
import { SENDER_KEY, firstNameOf } from "../utils/templateText";
import { FEES_PDF_URL } from "./FeesPdf";
import MeetingFields, { isEmail, type MeetingDraft } from "./MeetingFields";
import { CalendarPlus, FileText, Loader2, MessageCircle, X } from "lucide-react";

const API_BASE = (import.meta.env.VITE_API || "http://localhost:8080").replace(/\/$/, "");
const LANG_KEY = "sendDetailsLang"; // the language this person used last
const CLASSES = ["lkg", "ukg", ...Array.from({ length: 12 }, (_, i) => `class-${i + 1}`)];

export interface LeadDetails {
  sentAt?: string;
  sentBy?: string;
  lang?: string;
  classSlug?: string;
  status?: string;
  error?: string;
}

/** The Google Meet sent with the details; its time and link come from the calendar */
export interface LeadMeeting { topic: string; minutes: number; timeZone: string; date: string; meetLink?: string; guests?: string[] }
/** What changed on the lead after sending */
export interface SentDetails { details: LeadDetails; meeting?: LeadMeeting; leadStatus?: string; followUpStatus?: string; warning?: string }

// "lang" is the message's own key: "hi", "en", "meet_hi", "meet_time_en"... "timed" ones carry a fixed time and link
interface DetailsMessage { lang: string; topic?: string; topicLabel?: string; minutes?: number; timed?: boolean; noPdf?: boolean; category?: string; label: string; anyClass: string; status: string; body: string }
interface Lead { _id: string; name: string; phoneNumber: string; email?: string; description?: string; details?: LeadDetails; meeting?: LeadMeeting }

const languageOf = (key: string) => key.split("_").pop()!;
const classLabel = (slug: string) => (slug.startsWith("class-") ? `Class ${slug.slice(6)}` : slug.toUpperCase());

// The class, when the notes name exactly one ("Class 6", or "Which class is your child in?" then "6th")
const classFromNotes = (notes = "") => {
  const found = new Set<string>();
  for (const m of notes.matchAll(/\b(?:(lkg|junior kg)|(ukg|senior kg)|(?:class|grade)(?:[\s:-]*|\b[^\n?]*\?\s+)(\d{1,2})(?!\d|\s*(?:-|–|to)\s*\d))/gi)) {
    if (m[1]) found.add("lkg");
    else if (m[2]) found.add("ukg");
    else if (+m[3] >= 1 && +m[3] <= 12) found.add(`class-${+m[3]}`);
  }
  return found.size === 1 ? [...found][0] : "";
};

const NOT_READY: Record<string, string> = {
  MISSING: "This message isn't set up in WhatsApp Manager yet.",
  PENDING: "WhatsApp is still checking this message. Try again later.",
};

/** One look at the message with the parent's name and class filled in, then Send */
const SendDetailsDialog = ({ lead, team, onClose, onSent }: { lead: Lead; team: { username: string; name: string }[]; onClose: () => void; onSent: (sent: SentDetails) => void }) => {
  const [messages, setMessages] = useState<DetailsMessage[] | null>(null);
  const [senderName, setSenderName] = useState(localStorage.getItem(SENDER_KEY) || "");
  const [lang, setLang] = useState(lead.details?.lang || localStorage.getItem(LANG_KEY) || "hi");
  const [firstName, setFirstName] = useState(firstNameOf(lead.name));
  const [classSlug, setClassSlug] = useState(lead.details?.classSlug || classFromNotes(lead.description));
  // A meeting that is still ahead is moved and keeps its link, so it starts with what is booked
  const booked = lead.meeting && new Date(lead.meeting.date) > new Date() ? lead.meeting : null;
  const [meeting, setMeeting] = useState<MeetingDraft>({
    at: booked ? toIndianTime(new Date(booked.date)) : "", minutes: booked?.minutes || 0,
    timeZone: booked?.timeZone || zoneOfPhone(showPhone(lead.phoneNumber)), people: booked?.guests || [],
  });
  const [typing, setTyping] = useState(""); // a name or email not added yet
  const [sending, setSending] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    axios.get(`${API_BASE}/lead-details`)
      .then((res) => { setMessages(res.data.messages); setSenderName((name) => name || res.data.senderName); })
      .catch(() => setError("Couldn't load the message. Close this and try again."));
  }, []);

  const message = messages?.find((m) => m.lang === lang) || messages?.[0];
  const topics = messages?.filter((m, i) => m.topicLabel && messages.findIndex((x) => x.topic === m.topic) === i) || [];
  const sameTopic = messages?.filter((m) => m.topic === message?.topic && m.timed === message?.timed);
  const pick = (topic?: string, timed = false) => {
    const same = messages?.filter((m) => m.topic === topic && !!m.timed === timed) || [];
    // The short one is offered first: WhatsApp doesn't hold it back like the ones with the fees
    const short = (!message?.timed || message.noPdf) && same.find((m) => m.noPdf && m.status === "APPROVED");
    const language = message?.noPdf ? localStorage.getItem(LANG_KEY) || "hi" : languageOf(lang);
    setLang((short || same.find((m) => languageOf(m.lang) === language) || same[0])?.lang || lang);
  };
  const ready = !!message && ["APPROVED", "UNKNOWN"].includes(message.status);
  const draft = { ...meeting, minutes: meeting.minutes || message?.minutes || 30 };
  const at = fromIndianTime(draft.at);
  const timeReady = !message?.timed || (!!at && at > new Date() && !!draft.timeZone);
  const moves = message?.timed && booked?.topic === message.topic;
  const parts = [firstNameOf(firstName) || "…", firstNameOf(senderName) || "…", ...message?.timed ? [at ? meetingTimeText(at, draft.timeZone) : "…", moves ? booked.meetLink?.split("/").pop() || "…" : "…"] : [classSlug ? classLabel(classSlug) : message?.anyClass, classSlug ? `nios/${classSlug}` : "nios"]];
  const preview = message?.body.replace(/\{\{(\d)\}\}/g, (all, n) => parts[n - 1] ?? all);
  const asksClass = !message?.timed && /\{\{[34]\}\}/.test(message?.body || ""); // only some messages mention the class
  const abroad = lead.phoneNumber.replace(/\D/g, "").length > 10 && !/^\+?(0|91)/.test(lead.phoneNumber.trim());

  const send = async () => {
    if (!message || sending) return;
    // An email that was typed but not added yet still counts
    if (message.timed && typing.trim() && !isEmail(typing)) return setError(`Please pick "${typing.trim()}" from the list, or type a full email.`);
    const people = typing.trim() ? [...draft.people, typing.trim().toLowerCase()] : draft.people;
    setSending(true);
    setError("");
    try {
      const res = await axios.post(`${API_BASE}/leads/${lead._id}/send-details`, { lang: message.lang, firstName, senderName, classSlug, ...(message.timed ? { meeting: { ...draft, people } } : {}) });
      localStorage.setItem(SENDER_KEY, senderName);
      if (!message.noPdf) localStorage.setItem(LANG_KEY, languageOf(message.lang)); // the next parent starts with the first message
      onSent(res.data);
    } catch (err) {
      setError(axios.isAxiosError(err) && err.response?.data?.error || "Couldn't send it. Check your connection and try again.");
      setSending(false);
    }
  };

  const label = "text-[10px] font-black text-slate-400 uppercase tracking-widest ml-1";
  const field = "w-full mt-1 px-4 py-2.5 bg-slate-50 border border-slate-200 rounded-xl outline-none focus:border-brand-blue text-base sm:text-sm";

  return createPortal(
    <div className="fixed inset-0 z-10000 flex items-center justify-center bg-slate-900/60 backdrop-blur-sm p-4">
      <div role="dialog" aria-modal="true" aria-label="Send details on WhatsApp" className="bg-white rounded-2xl w-full max-w-lg max-h-full overflow-hidden shadow-2xl flex flex-col">
        <div className="p-4 flex justify-between items-center bg-brand-blue text-white shrink-0">
          <div className="flex items-center gap-2 min-w-0">
            <MessageCircle size={20} className="shrink-0" />
            <h3 className="text-lg font-bold truncate">Send details to {showPhone(lead.phoneNumber)}</h3>
          </div>
          <button onClick={onClose} aria-label="Close" className="hover:bg-white/20 p-1.5 rounded-full transition"><X size={20} /></button>
        </div>

        <div className="p-4 space-y-3 overflow-y-auto">
          <div className={`grid grid-cols-2 gap-3 ${asksClass ? "sm:grid-cols-3" : ""}`}>
            <label className="block"><span className={label}>Parent's first name</span>
              <input value={firstName} onChange={(e) => setFirstName(e.target.value)} className={field} />
            </label>
            <label className="block"><span className={label}>Your first name</span>
              <input value={senderName} onChange={(e) => setSenderName(e.target.value)} className={field} />
            </label>
            {asksClass && <label className="block col-span-2 sm:col-span-1"><span className={label}>Child's class</span>
              <select value={classSlug} onChange={(e) => setClassSlug(e.target.value)} className={field}>
                <option value="">Not sure</option>
                {CLASSES.map((c) => <option key={c} value={c}>{classLabel(c)}</option>)}
              </select>
            </label>}
          </div>
          {topics.length > 1 && (
            <label className="block"><span className={label}>Message</span>
              <select value={message?.topic} onChange={(e) => pick(e.target.value, message?.timed)} className={field}>
                {topics.map((t) => <option key={t.topic} value={t.topic}>{t.topicLabel}</option>)}
              </select>
            </label>
          )}
          {messages?.some((m) => m.timed) && (
            <div role="group" aria-label="Meeting time" className="flex bg-slate-100 p-1 rounded-xl">
              {[false, true].map((timed) => (
                <button key={String(timed)} onClick={() => pick(message?.topic, timed)} aria-pressed={!!message?.timed === timed}
                  className={`flex-1 py-2 text-sm font-bold rounded-lg transition-all ${!!message?.timed === timed ? "bg-white text-brand-blue shadow-sm" : "text-gray-500"}`}>{timed ? "Time is fixed" : "Ask for a time"}</button>
              ))}
            </div>
          )}
          {message?.timed && (
            <MeetingFields leadId={lead._id} leadEmail={lead.email} team={team} value={draft} onChange={setMeeting} typing={typing} onTyping={(text) => { setTyping(text); setError(""); }} />
          )}
          <div role="group" aria-label="Language" className="flex bg-slate-100 p-1 rounded-xl">
            {sameTopic?.map((m) => (
              <button key={m.lang} onClick={() => setLang(m.lang)} aria-pressed={m === message}
                className={`flex-1 py-2 text-sm font-bold rounded-lg transition-all ${m === message ? "bg-white text-brand-blue shadow-sm" : "text-gray-500"}`}>{m.label}</button>
            ))}
          </div>
          <div className="rounded-xl bg-emerald-50 border border-emerald-100 p-3 min-h-40">
            {!message?.noPdf && <a href={FEES_PDF_URL} target="_blank" rel="noreferrer" className="flex items-center gap-2 mb-2 p-2.5 bg-white rounded-lg text-sm font-bold text-brand-blue hover:underline">
              <FileText size={18} className="shrink-0" /> CuTe Learning Details.pdf
            </a>}
            {preview ? <p className="text-sm text-slate-700 leading-relaxed whitespace-pre-wrap wrap-anywhere">{preview}</p>
              : !error && <Loader2 className="mx-auto mt-8 animate-spin text-brand-blue" />}
          </div>
        </div>

        <div className="p-4 border-t border-gray-100 space-y-2 shrink-0">
          {message?.timed && ready && (message.noPdf
            ? message.category !== "MARKETING" && <p className="text-xs text-slate-500">The PDF isn't in this one. Send it from the chat once the parent replies.</p>
            : <p className="text-xs text-slate-500">WhatsApp may hold this one back, because it limits marketing messages. "Only the time" is safer.</p>)}
          {abroad && !message?.noPdf && <p className="text-xs font-bold text-amber-600">This number is outside India, but the PDF shows fees in rupees.</p>}
          {message && !ready && <p className="text-xs font-bold text-amber-600">{NOT_READY[message.status] || "WhatsApp hasn't approved this message."}</p>}
          {moves && <p className="text-xs text-slate-500">This changes the meeting already booked for {meetingTimeText(new Date(booked.date))}. The link stays the same.</p>}
          {error && <p role="alert" className="text-xs font-bold text-rose-600">{error}</p>}
          <button onClick={send} disabled={!ready || !timeReady || sending || !firstNameOf(firstName) || !firstNameOf(senderName)}
            className="w-full py-3 bg-brand-orange text-white font-bold rounded-xl flex items-center justify-center gap-2 disabled:opacity-50">
            {sending ? <Loader2 size={18} className="animate-spin" /> : message?.timed
              ? <><CalendarPlus size={18} /> {moves ? "Change the meeting and send" : "Create the meeting and send"}</>
              : <><MessageCircle size={18} /> {lead.details?.sentAt ? "Send again" : "Send on WhatsApp"}</>}
          </button>
        </div>
      </div>
    </div>,
    document.body
  );
};

export default SendDetailsDialog;
