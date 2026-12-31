import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import axios from "axios";
import { Eye, FileText, Loader2, Upload } from "lucide-react";

const API_BASE = (import.meta.env.VITE_API || "http://localhost:8080").replace(/\/$/, "");
export const FEES_PDF_URL = `${API_BASE}/guide-pdf/details-and-fees?view=1`;
const MAX_MB = 10; // same as the server (router/crm.js)

interface PdfInfo { uploadedBy?: string; uploadedAt?: string }

/** The details and fees PDF that parents get on WhatsApp: look at it, or replace it */
const FeesPdf = ({ showToast }: { showToast: (message: string, type?: "success" | "error") => void }) => {
  const [info, setInfo] = useState<PdfInfo>({});
  const [picked, setPicked] = useState<{ file: File; url: string } | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const input = useRef<HTMLInputElement>(null);

  useEffect(() => {
    axios.get(`${API_BASE}/lead-details/pdf`).then((res) => setInfo(res.data)).catch(() => {});
  }, []);

  const close = () => {
    if (picked) URL.revokeObjectURL(picked.url);
    setPicked(null);
    setError("");
  };

  const pick = (file?: File) => {
    if (input.current) input.current.value = ""; // so the same file can be picked again
    if (!file) return;
    if (file.type !== "application/pdf" && !/\.pdf$/i.test(file.name)) return showToast("Please choose a PDF file.", "error");
    if (file.size > MAX_MB * 1024 * 1024) return showToast(`This PDF is over ${MAX_MB} MB. Please make it smaller.`, "error");
    setPicked({ file, url: URL.createObjectURL(file) });
  };

  const replace = async () => {
    if (!picked || saving) return;
    setSaving(true);
    setError("");
    try {
      const form = new FormData();
      form.append("pdf", picked.file);
      const res = await axios.put(`${API_BASE}/lead-details/pdf`, form);
      setInfo(res.data);
      close();
      showToast("Fees PDF replaced. Parents get the new one from now on.", "success");
    } catch (err) {
      setError(axios.isAxiosError(err) && err.response?.data?.error || "Couldn't upload it. Check your connection and try again.");
    } finally {
      setSaving(false);
    }
  };

  const updated = info.uploadedAt && `Updated ${new Date(info.uploadedAt).toLocaleDateString([], { day: "numeric", month: "short", year: "numeric" })}${info.uploadedBy ? ` by ${info.uploadedBy}` : ""}`;
  const action = "flex items-center gap-1.5 px-2 md:px-3 py-1.5 rounded-lg text-sm font-bold text-brand-blue hover:bg-blue-50 transition-colors";

  return (
    <div title={updated || "The PDF parents get with Send details on WhatsApp"} className="flex items-center bg-white border border-gray-200 rounded-xl p-0.5 shrink-0">
      <span className="flex items-center gap-1.5 pl-2 pr-1 md:px-3 text-sm font-bold text-gray-600"><FileText size={16} className="hidden md:block text-brand-orange" /><span><span className="hidden md:inline">Fees </span>PDF</span></span>
      <a href={FEES_PDF_URL} target="_blank" rel="noreferrer" className={action}><Eye size={15} className="hidden md:block" /> View</a>
      <button onClick={() => input.current?.click()} className={action}><Upload size={15} className="hidden md:block" /> Replace</button>
      <input ref={input} type="file" accept="application/pdf,.pdf" aria-label="New fees PDF" className="hidden" onChange={(e) => pick(e.target.files?.[0])} />

      {picked && createPortal(
        <div className="fixed inset-0 z-10000 flex items-center justify-center bg-slate-900/60 backdrop-blur-sm p-4">
          <div role="dialog" aria-modal="true" aria-label="Replace the fees PDF" className="bg-white rounded-2xl w-full max-w-md shadow-2xl p-5 space-y-4">
            <h3 className="text-lg font-bold text-gray-900">Replace the fees PDF?</h3>
            <p className="text-sm text-slate-600">Parents will get this file from now on. The old one is removed.{updated && <span className="block mt-1 text-xs text-slate-400">Current one: {updated}</span>}</p>
            <a href={picked.url} target="_blank" rel="noreferrer" className="flex items-center gap-2 p-3 bg-slate-50 border border-slate-200 rounded-xl text-sm font-bold text-brand-blue hover:underline min-w-0">
              <FileText size={18} className="shrink-0" /><span className="truncate">{picked.file.name}</span><span className="ml-auto flex items-center gap-1 shrink-0"><Eye size={15} /> View</span>
            </a>
            {error && <p role="alert" className="text-xs font-bold text-rose-600">{error}</p>}
            <div className="flex gap-3">
              <button onClick={close} disabled={saving} className="flex-1 py-3 bg-gray-100 text-gray-600 font-bold rounded-xl hover:bg-gray-200 disabled:opacity-50">Cancel</button>
              <button onClick={replace} disabled={saving} className="flex-1 py-3 bg-brand-orange text-white font-bold rounded-xl flex items-center justify-center disabled:opacity-50">
                {saving ? <Loader2 size={18} className="animate-spin" /> : "Replace"}
              </button>
            </div>
          </div>
        </div>,
        document.body
      )}
    </div>
  );
};

export default FeesPdf;
