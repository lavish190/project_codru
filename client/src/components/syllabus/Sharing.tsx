// Passing a syllabus on: by link to anyone, or straight into the trackers of a teacher's students
import { useEffect, useState } from "react";
import { Check, Copy, Link2, Send, Share2, Users } from "lucide-react";
import { ROSTER_CHANGED_EVENT } from "../../utils/apiCache";
import { myUsername, shareUrl, syllabusApi, type GiveResult, type Person, type Source, type Syllabus } from "./api";
import { firstName, matcher, plural } from "./tree";
import { Avatar, buttonPrimary, buttonSecondary, CheckMark, Dialog, ErrorText, Loading, SearchBox, Spinner } from "./ui";

export const useRoster = (on: boolean) => {
  const [students, setStudents] = useState<Person[] | null>(null);
  useEffect(() => {
    if (!on) return;
    const load = async () => {
      try {
        const res = await fetch(`${import.meta.env.VITE_API}my-students/${encodeURIComponent(myUsername())}`);
        const list = res.ok ? await res.json() : [];
        setStudents(list.map((s: Person) => ({ username: s.username, name: s.name || s.username, photo: s.photo || "" })));
      } catch {
        setStudents((now) => now || []);
      }
    };
    load();
    window.addEventListener(ROSTER_CHANGED_EVENT, load);
    return () => window.removeEventListener(ROSTER_CHANGED_EVENT, load);
  }, [on]);
  return students;
};

const names = (list: GiveResult[]) => {
  const all = list.map((r) => firstName(r.name));
  return all.length > 3 ? plural(all.length, "student") : all.join(all.length === 2 ? " and " : ", ").replace(/, ([^,]*)$/, " and $1");
};

export const giveMessage = (results: GiveResult[]) => {
  const added = results.filter((r) => r.result !== "already");
  const had = results.filter((r) => r.result === "already");
  return [added.length > 0 && `Given to ${names(added)}.`, had.length > 0 && `${names(had)} already had it.`].filter(Boolean).join(" ");
};

export const GiveDialog = ({ name, source, subjects, except, onDone, onClose }: {
  name: string; source: Source; subjects?: string[]; except?: string; onDone: (message: string) => void; onClose: () => void;
}) => {
  const roster = useRoster(true);
  const students = roster?.filter((s) => s.username !== except);
  const [picked, setPicked] = useState(new Set<string>());
  const [query, setQuery] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const matches = matcher(query);
  const all = Boolean(students?.length) && students!.every((s) => picked.has(s.username));

  const toggle = (username: string) => setPicked((now) => {
    const next = new Set(now);
    if (!next.delete(username)) next.add(username);
    return next;
  });

  const give = async () => {
    setBusy(true);
    setError("");
    try {
      const { results } = await syllabusApi.give(source, [...picked], subjects);
      onDone(giveMessage(results));
      onClose();
    } catch (err) {
      setError((err as Error).message);
      setBusy(false);
    }
  };

  return (
    <Dialog
      title="Give to your students" subtitle={name} icon={<Send />} size="sm" onClose={onClose} busy={busy}
      footer={students && students.length > 0 && (
        <button type="button" onClick={give} disabled={busy || !picked.size} className={`${buttonPrimary} w-full sm:w-auto`}>
          {busy && <Spinner />}{picked.size ? `Give to ${plural(picked.size, "student")}` : "Choose students"}
        </button>
      )}
    >
      {!students ? <Loading /> : !students.length ? (
        <div className="text-center py-8">
          <Users size={32} className="mx-auto text-gray-300 mb-3" />
          <p className="text-sm text-gray-500">{except ? "You have no other students yet." : "You have no students yet. Add them in My Students first."}</p>
        </div>
      ) : (
        <>
          <p className="text-sm text-gray-500 mb-4">Each student gets their own copy. If they already have it, only new topics are added and their ticks stay.</p>
          {students.length > 6 && <SearchBox value={query} onChange={setQuery} placeholder="Search students" className="mb-3" />}
          {students.length > 1 && (
            <button type="button" role="checkbox" aria-checked={all} onClick={() => setPicked(new Set(all ? [] : students.map((s) => s.username)))} className="w-full flex items-center gap-3 px-3 py-2.5 text-sm font-bold text-gray-700 border-b border-gray-100">
              <CheckMark on={all} part={picked.size > 0} /> All my students
            </button>
          )}
          {students.filter((s) => matches(s.name, s.username)).map((s) => (
            <button key={s.username} type="button" role="checkbox" aria-checked={picked.has(s.username)} onClick={() => toggle(s.username)} className="w-full flex items-center gap-3 px-3 py-2.5 rounded-xl text-left hover:bg-slate-50 transition">
              <CheckMark on={picked.has(s.username)} />
              <Avatar person={s} />
              <span className="min-w-0">
                <span className="block text-sm font-bold text-gray-800 truncate">{s.name}</span>
                <span className="block text-[11px] text-gray-400 truncate">@{s.username}</span>
              </span>
            </button>
          ))}
        </>
      )}
      {error && <ErrorText>{error}</ErrorText>}
    </Dialog>
  );
};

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
