import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import axios from "axios";
import { showPhone } from "../utils/phone";
import { FEES_PDF_URL } from "./FeesPdf";
import { FileText, Loader2, MessageCircle, X } from "lucide-react";

const API_BASE = (import.meta.env.VITE_API || "http://localhost:8080").replace(/\/$/, "");
const LANG_KEY = "sendDetailsLang"; // the language this person used last
const SENDER_KEY = "sendDetailsFrom"; // the company account is shared, so the name is asked once
const CLASSES = ["lkg", "ukg", ...Array.from({ length: 12 }, (_, i) => `class-${i + 1}`)];

export interface LeadDetails {
  sentAt?: string;
  sentBy?: string;
  lang?: string;
  classSlug?: string;
  status?: string;
  error?: string;
}

// "lang" is the message's own key: "hi", "en", "meet_hi", "meet_en"
interface DetailsMessage { lang: string; topic?: string; topicLabel?: string; label: string; anyClass: string; status: string; body: string }
interface Lead { _id: string; name: string; phoneNumber: string; description?: string; details?: LeadDetails }

const languageOf = (key: string) => key.split("_").pop()!;
const classLabel = (slug: string) => (slug.startsWith("class-") ? `Class ${slug.slice(6)}` : slug.toUpperCase());
// Same rule as the server (utils/leadDetails.js)
const firstNameOf = (name: string) => (name || "").trim().split(/\s+/)[0].replace(/[^\p{L}\p{M}'’.-]/gu, "").slice(0, 30);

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
const SendDetailsDialog = ({ lead, onClose, onSent }: { lead: Lead; onClose: () => void; onSent: (details: LeadDetails) => void }) => {
  const [messages, setMessages] = useState<DetailsMessage[] | null>(null);
  const [senderName, setSenderName] = useState(localStorage.getItem(SENDER_KEY) || "");
  const [lang, setLang] = useState(lead.details?.lang || localStorage.getItem(LANG_KEY) || "hi");
  const [firstName, setFirstName] = useState(firstNameOf(lead.name));
  const [classSlug, setClassSlug] = useState(lead.details?.classSlug || classFromNotes(lead.description));
  const [sending, setSending] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    axios.get(`${API_BASE}/lead-details`)
      .then((res) => { setMessages(res.data.messages); setSenderName((name) => name || res.data.senderName); })
      .catch(() => setError("Couldn't load the message. Close this and try again."));
  }, []);

  const message = messages?.find((m) => m.lang === lang) || messages?.[0];
  const topics = messages?.filter((m, i) => m.topicLabel && messages.findIndex((x) => x.topic === m.topic) === i) || [];
  const sameTopic = messages?.filter((m) => m.topic === message?.topic);
  const pickTopic = (topic?: string) => {
    const same = messages?.filter((m) => m.topic === topic) || [];
    setLang((same.find((m) => languageOf(m.lang) === languageOf(lang)) || same[0])?.lang || lang);
  };
  const ready = !!message && ["APPROVED", "UNKNOWN"].includes(message.status);
  const parts = [firstNameOf(firstName) || "…", firstNameOf(senderName) || "…", classSlug ? classLabel(classSlug) : message?.anyClass, classSlug ? `nios/${classSlug}` : "nios"];
  const preview = message?.body.replace(/\{\{(\d)\}\}/g, (all, n) => parts[n - 1] ?? all);
  const asksClass = /\{\{[34]\}\}/.test(message?.body || ""); // only some messages mention the class
  const abroad = lead.phoneNumber.replace(/\D/g, "").length > 10 && !/^\+?(0|91)/.test(lead.phoneNumber.trim());

  const send = async () => {
    if (!message || sending) return;
    setSending(true);
    setError("");
    try {
      const res = await axios.post(`${API_BASE}/leads/${lead._id}/send-details`, { lang: message.lang, firstName, senderName, classSlug });
      localStorage.setItem(SENDER_KEY, senderName);
      localStorage.setItem(LANG_KEY, languageOf(message.lang)); // the next parent starts with the first message
      onSent(res.data.details);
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
              <select value={message?.topic} onChange={(e) => pickTopic(e.target.value)} className={field}>
                {topics.map((t) => <option key={t.topic} value={t.topic}>{t.topicLabel}</option>)}
              </select>
            </label>
          )}
          <div className="flex bg-slate-100 p-1 rounded-xl">
            {sameTopic?.map((m) => (
              <button key={m.lang} onClick={() => setLang(m.lang)} aria-pressed={m === message}
                className={`flex-1 py-2 text-sm font-bold rounded-lg transition-all ${m === message ? "bg-white text-brand-blue shadow-sm" : "text-gray-500"}`}>{m.label}</button>
            ))}
          </div>
          <div className="rounded-xl bg-emerald-50 border border-emerald-100 p-3 min-h-40">
            <a href={FEES_PDF_URL} target="_blank" rel="noreferrer" className="flex items-center gap-2 mb-2 p-2.5 bg-white rounded-lg text-sm font-bold text-brand-blue hover:underline">
              <FileText size={18} className="shrink-0" /> CuTe Learning Details.pdf
            </a>
            {preview ? <p className="text-sm text-slate-700 leading-relaxed whitespace-pre-wrap wrap-anywhere">{preview}</p>
              : !error && <Loader2 className="mx-auto mt-8 animate-spin text-brand-blue" />}
          </div>
        </div>

        <div className="p-4 border-t border-gray-100 space-y-2 shrink-0">
          {abroad && <p className="text-xs font-bold text-amber-600">This number is outside India, but the PDF shows fees in rupees.</p>}
          {message && !ready && <p className="text-xs font-bold text-amber-600">{NOT_READY[message.status] || "WhatsApp hasn't approved this message."}</p>}
          {error && <p role="alert" className="text-xs font-bold text-rose-600">{error}</p>}
          <button onClick={send} disabled={!ready || sending || !firstNameOf(firstName) || !firstNameOf(senderName)}
            className="w-full py-3 bg-brand-orange text-white font-bold rounded-xl flex items-center justify-center gap-2 disabled:opacity-50">
            {sending ? <Loader2 size={18} className="animate-spin" /> : <><MessageCircle size={18} /> {lead.details?.sentAt ? "Send again" : "Send on WhatsApp"}</>}
          </button>
        </div>
      </div>
    </div>,
    document.body
  );
};

export default SendDetailsDialog;
