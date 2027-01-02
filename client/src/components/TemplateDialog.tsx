import { useState } from "react";
import { Loader2, Send, X } from "lucide-react";
import { SENDER_KEY, blankKind, fillBlanks, firstNameOf } from "../utils/templateText";

export interface WaTemplate { _id: string; displayName: string; metaName: string; language?: string; headerImageUrl?: string; variableCount?: number; body?: string }

const LABELS = { parent: "Parent's first name", sender: "Your first name" };

/** Fills in a template's blanks, with the message shown the way the parent will get it */
const TemplateDialog = ({ template, contactName, sending, onClose, onSend }: {
  template: WaTemplate; contactName?: string; sending: boolean; onClose: () => void; onSend: (values: string[]) => void;
}) => {
  const body = template.body || "";
  const kinds = Array.from({ length: template.variableCount || 0 }, (_, i) => blankKind(body, i + 1));
  const [values, setValues] = useState(() => kinds.map((kind) =>
    kind === "parent" ? firstNameOf(contactName) : kind === "sender" ? localStorage.getItem(SENDER_KEY) || "" : ""));

  const send = () => {
    const sender = values[kinds.indexOf("sender")]?.trim();
    if (sender) localStorage.setItem(SENDER_KEY, sender);
    onSend(values.map((v) => v.trim()));
  };

  return (
    <div className="fixed inset-0 z-2000 flex items-center justify-center bg-slate-900/60 backdrop-blur-sm p-4">
      <form role="dialog" aria-label={template.displayName} onSubmit={(e) => { e.preventDefault(); send(); }} className="bg-white rounded-3xl w-full max-w-md max-h-[85dvh] flex flex-col overflow-hidden shadow-2xl animate-in zoom-in duration-200">
        <div className="flex justify-between items-center gap-3 p-6 pb-4 shrink-0">
          <h3 className="text-xl font-bold text-slate-800 truncate">{template.displayName}</h3>
          <button type="button" onClick={onClose} aria-label="Close" className="text-slate-400 hover:bg-slate-100 p-2 rounded-full transition shrink-0"><X size={20} /></button>
        </div>

        <div className="px-6 pb-2 space-y-4 overflow-y-auto">
          {kinds.map((kind, i) => (
            <label key={i} className="block">
              <span className="text-xs font-bold text-slate-500 ml-1">{kind ? LABELS[kind] : `Text for {{${i + 1}}}`}</span>
              <input
                type="text"
                value={values[i]}
                onChange={(e) => setValues(values.map((v, n) => (n === i ? e.target.value : v)))}
                className="w-full mt-1.5 px-4 py-2.5 bg-slate-50 border border-slate-200 rounded-xl outline-none focus:border-brand-blue focus:ring-2 focus:ring-brand-blue/10 transition-all"
              />
            </label>
          ))}
          {body && <p className="p-3.5 text-sm leading-relaxed whitespace-pre-wrap wrap-break-word rounded-2xl rounded-tr-sm bg-brand-blue text-white">{fillBlanks(body, values)}</p>}
        </div>

        <div className="p-6 pt-4 shrink-0">
          <button type="submit" disabled={sending || values.some((v) => !v.trim())} className="w-full py-3.5 bg-brand-blue text-white font-bold rounded-xl shadow-lg shadow-blue-500/30 hover:bg-blue-700 disabled:opacity-50 active:scale-95 transition-all flex justify-center items-center gap-2">
            {sending ? <Loader2 className="w-5 h-5 animate-spin" /> : <><Send size={18} /> Send</>}
          </button>
        </div>
      </form>
    </div>
  );
};

export default TemplateDialog;
