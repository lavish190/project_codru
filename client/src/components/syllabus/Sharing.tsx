// Passing a syllabus on to anyone, by link
import { useState } from "react";
import { Check, Copy, Link2, Share2 } from "lucide-react";
import { shareUrl, syllabusApi, type Syllabus } from "./api";
import { buttonSecondary, Dialog, ErrorText, Spinner } from "./ui";

export const ShareDialog = ({ syllabus, onChange, onClose }: {
  syllabus: Syllabus; onChange: (fields: Pick<Syllabus, "shared" | "shareId">) => void; onClose: () => void;
}) => {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [copied, setCopied] = useState(false);
  const url = syllabus.shareId ? shareUrl(syllabus.shareId) : "";
  const message = `${syllabus.name} syllabus. Open it and copy it to your own tracker:`;

  const setSharing = async (shared: boolean) => {
    setBusy(true);
    setError("");
    try {
      onChange(await syllabusApi.setSharing(syllabus._id, shared));
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      setError("Your browser didn't allow copying. Please select the link and copy it.");
    }
  };

  return (
    <Dialog title="Share this syllabus" subtitle={syllabus.name} icon={<Share2 />} size="sm" onClose={onClose} busy={busy}>
      <button
        type="button" role="switch" aria-checked={syllabus.shared} disabled={busy} onClick={() => setSharing(!syllabus.shared)}
        className="w-full flex items-center gap-4 text-left p-4 rounded-2xl border border-gray-200 hover:border-brand-blue transition"
      >
        <span className="flex-1 min-w-0">
          <span className="block text-sm font-bold text-gray-800">Anyone with the link can see and copy it</span>
          <span className="block text-xs text-gray-500 mt-0.5">They get their own copy. Your ticks and doubts stay private.</span>
        </span>
        {busy ? <Spinner size={20} className="text-brand-blue" /> : (
          <span className={`w-11 h-6 rounded-full p-0.5 transition shrink-0 ${syllabus.shared ? "bg-green-500" : "bg-gray-300"}`}>
            <span className={`block w-5 h-5 rounded-full bg-white shadow transition-transform ${syllabus.shared ? "translate-x-5" : ""}`} />
          </span>
        )}
      </button>

      {syllabus.shared && url && (
        <div className="mt-4">
          <div className="flex items-center gap-2 bg-slate-50 border border-gray-200 rounded-xl pl-3 pr-1.5 py-1.5">
            <Link2 size={16} className="text-gray-400 shrink-0" />
            <input readOnly value={url} aria-label="Link" onFocus={(e) => e.target.select()} className="flex-1 min-w-0 bg-transparent text-xs font-medium text-gray-700 outline-none" />
            <button type="button" onClick={copy} className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-brand-blue text-white text-xs font-bold hover:bg-blue-700 transition shrink-0">
              {copied ? <><Check size={14} /> Copied</> : <><Copy size={14} /> Copy</>}
            </button>
          </div>
          <div className="flex flex-wrap gap-2 mt-3">
            <a href={`https://wa.me/?text=${encodeURIComponent(`${message} ${url}`)}`} target="_blank" rel="noopener noreferrer" className={buttonSecondary}>WhatsApp</a>
            {typeof navigator.share === "function" && (
              <button type="button" onClick={() => navigator.share({ title: syllabus.name, text: message, url }).catch(() => {})} className={buttonSecondary}><Share2 size={16} /> More</button>
            )}
          </div>
        </div>
      )}
      {error && <ErrorText>{error}</ErrorText>}
    </Dialog>
  );
};
