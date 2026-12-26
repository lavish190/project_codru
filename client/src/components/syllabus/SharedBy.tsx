// The syllabuses a person shares. Links made before Dec 2026 (/edit-syllabus/<username>) point to
// a person instead of one syllabus, and open this for everyone who may not edit there.
import { useEffect, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { BookOpen, ChevronRight, RefreshCw, Share2 } from "lucide-react";
import EmptyState from "../EmptyState";
import NotFound from "../NotFound";
import { statusOf, syllabusApi } from "./api";
import { sizeText } from "./Library";
import { buttonPrimary, Loading } from "./ui";

type Shared = Awaited<ReturnType<typeof syllabusApi.sharedBy>>;

export const SharedBy = ({ username }: { username: string }) => {
  const navigate = useNavigate();
  const [data, setData] = useState<Shared | null>(null);
  const [error, setError] = useState<{ message: string; gone: boolean } | null>(null);
  const load = () => {
    setError(null);
    syllabusApi.sharedBy(username).then(setData).catch((err) => setError({ message: err.message, gone: statusOf(err) === 404 }));
  };
  useEffect(load, [username]);

  if (error?.gone) return <NotFound mode="404" />;
  return (
    <div className="max-w-3xl mx-auto px-4 py-8 pb-24 font-body">
      {error ? (
        <EmptyState icon={<RefreshCw />} title="Couldn't load this page" text={error.message} action={<button type="button" onClick={load} className={buttonPrimary}>Try again</button>} />
      ) : !data ? <Loading /> : !data.syllabuses.length ? (
        <EmptyState
          icon={<Share2 />} title={`${data.by} shares no syllabus right now`} text="Ask them for a new link. You can also start from our library."
          action={<button type="button" onClick={() => navigate("/dashboard", { state: { targetView: "syllabus" } })} className={buttonPrimary}><BookOpen size={16} /> Syllabus Tracker</button>}
        />
      ) : (
        <>
          <h1 className="font-display text-2xl md:text-3xl font-bold text-gray-900 mb-5">Shared by {data.by}</h1>
          <div className="space-y-3">
            {data.syllabuses.map((s) => (
              <Link key={s.shareId} to={`/syllabus/${s.shareId}`} className="flex items-center gap-4 p-4 rounded-2xl bg-white border border-gray-200 hover:border-brand-blue hover:shadow-md transition">
                <span className="w-11 h-11 rounded-xl bg-blue-50 text-brand-blue flex items-center justify-center shrink-0"><BookOpen size={20} /></span>
                <span className="min-w-0 flex-1">
                  <span className="block font-bold text-gray-800 wrap-break-word">{s.name}</span>
                  <span className="block text-xs text-gray-500 mt-0.5">{sizeText(s)}</span>
                </span>
                <ChevronRight size={18} className="text-gray-300 shrink-0" />
              </Link>
            ))}
          </div>
        </>
      )}
    </div>
  );
};
