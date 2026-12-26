// "Bring in topics": Excel or CSV, a Google Sheets link, a typed list, or photos of a contents
// page. TopicSource reads any of them and shows what it found, so lines can be taken out before
// anything is saved. Used for a new syllabus (AddSyllabus) and for one that exists (ImportDialog).
import { useEffect, useRef, useState } from "react";
import { Camera, ClipboardList, FileSpreadsheet, Link2, Upload, X } from "lucide-react";
import { syllabusApi, type ImportCounts, type ImportMode, type Outline, type TopicApi } from "./api";
import { preparePhotos, readList, readSheetLink, readSpreadsheet } from "./readFiles";
import { saveSample } from "./saveFiles";
import { outlineSize, plural } from "./tree";
import { Chevron } from "./TopicList";
import { buttonPrimary, buttonSecondary, Dialog, ErrorText, inputClass, labelClass, Spinner } from "./ui";

type Way = "file" | "link" | "list" | "photo";
const WAYS: { id: Way; label: string; icon: typeof Upload }[] = [
  { id: "file", label: "Excel or CSV", icon: FileSpreadsheet },
  { id: "photo", label: "Photo", icon: Camera },
  { id: "list", label: "Type or paste", icon: ClipboardList },
  { id: "link", label: "Google Sheet", icon: Link2 },
];

const dropBox = "relative flex flex-col focus-within:border-brand-blue items-center justify-center text-center border-2 border-dashed rounded-2xl px-5 py-9 transition cursor-pointer";

export const TopicSource = ({ onRead, onBusy }: { onRead: (topics: Outline[], name: string) => void; onBusy?: (busy: boolean) => void }) => {
  const [way, setWay] = useState<Way>("file");
  const [link, setLink] = useState("");
  const [text, setText] = useState("");
  const [working, setWorking] = useState("");
  const [error, setError] = useState("");
  const [over, setOver] = useState(false);

  const run = async (message: string, read: () => Promise<{ name: string; topics: Outline[] }>) => {
    setWorking(message);
    setError("");
    onBusy?.(true);
    try {
      const { name, topics } = await read();
      if (!topics.length) throw new Error("We couldn't find any topics.");
      onRead(topics, name);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setWorking("");
      onBusy?.(false);
    }
  };

  const readFile = (file?: File) => file && run("Reading the file…", () => readSpreadsheet(file, file.name));
  const readPhotos = (files: File[]) => files.length && run("Reading the photos. This can take a minute…", async () => {
    if (files.length > 8) throw new Error("Please add up to 8 photos at a time.");
    const { topics } = await syllabusApi.scan(await preparePhotos(files));
    return { name: "", topics };
  });

  return (
    <div>
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 mb-4">
        {WAYS.map(({ id, label, icon: Icon }) => (
          <button
            key={id} type="button" disabled={Boolean(working)} onClick={() => { setWay(id); setError(""); }} aria-pressed={way === id}
            className={`flex items-center sm:flex-col justify-center gap-2 sm:gap-1.5 px-2 py-3 rounded-2xl border-2 text-xs font-bold transition ${
              way === id ? "border-brand-blue bg-blue-50 text-brand-blue" : "border-gray-100 bg-white text-gray-500 hover:border-gray-300"}`}
          >
            <Icon size={18} />{label}
          </button>
        ))}
      </div>

      {working ? (
        <div className={`${dropBox} border-brand-blue bg-blue-50 cursor-default`}>
          <Spinner size={28} className="text-brand-blue mb-3" />
          <p className="text-sm font-bold text-brand-blue">{working}</p>
        </div>
      ) : (
        <>
          {(way === "file" || way === "photo") && (
            <label
              className={`${dropBox} ${over ? "border-brand-blue bg-blue-50" : "border-gray-300 bg-slate-50 hover:border-brand-blue hover:bg-blue-50/50"}`}
              onDragOver={(e) => { e.preventDefault(); setOver(true); }} onDragLeave={() => setOver(false)}
              onDrop={(e) => {
                e.preventDefault();
                setOver(false);
                const files = [...e.dataTransfer.files];
                if (way === "file") readFile(files[0]);
                else readPhotos(files);
              }}
            >
              <input
                key={way} type="file" className="sr-only" multiple={way === "photo"}
                accept={way === "file" ? ".xlsx,.xls,.xlsm,.ods,.csv,.tsv" : "image/*,application/pdf"}
                onChange={(e) => {
                  const files = [...(e.target.files || [])];
                  e.target.value = "";
                  if (way === "file") readFile(files[0]);
                  else readPhotos(files);
                }}
              />
              {way === "file" ? <Upload size={26} className="text-gray-400 mb-2" /> : <Camera size={26} className="text-gray-400 mb-2" />}
              <span className="text-sm font-bold text-gray-800">{way === "file" ? "Choose an Excel or CSV file" : "Take or choose photos of the contents page"}</span>
              <span className="text-xs text-gray-500 mt-1 max-w-xs">
                {way === "file" ? "Each tab is a subject. Columns: S.No, Chapter, Topic, Sub-Topic." : "Up to 8 clear photos, or a PDF. You check the topics before they are saved."}
              </span>
            </label>
          )}
          {way === "file" && (
            <button type="button" onClick={() => saveSample().catch(() => setError("The sample couldn't be made. Please try again."))} className="mt-3 text-xs font-bold text-brand-blue hover:underline">Download a sample file to fill in</button>
          )}
          {way === "link" && (
            <form onSubmit={(e) => { e.preventDefault(); if (link.trim()) run("Opening the link…", () => readSheetLink(link.trim())); }}>
              <label>
                <span className={labelClass}>Google Sheets or OneDrive link</span>
                <input type="url" value={link} onChange={(e) => setLink(e.target.value)} placeholder="https://docs.google.com/spreadsheets/…" className={inputClass} />
              </label>
              <p className="text-xs text-gray-500 mt-2">Sharing must be set to "Anyone with the link can view".</p>
              <button type="submit" disabled={!link.trim()} className={`${buttonPrimary} mt-4`}>Open link</button>
            </form>
          )}
          {way === "list" && (
            <div>
              <label>
                <span className={labelClass}>One topic per line</span>
                <textarea
                  value={text} onChange={(e) => setText(e.target.value)} rows={8} spellCheck={false}
                  placeholder={"Physics\n   Motion\n      Speed and velocity\n   Forces\nChemistry"} className={`${inputClass} font-mono leading-relaxed resize-y`}
                  onKeyDown={(e) => {
                    // Tab moves a line in instead of jumping out of the box
                    if (e.key !== "Tab" || e.shiftKey) return;
                    e.preventDefault();
                    const { selectionStart: at, selectionEnd: to } = e.currentTarget;
                    e.currentTarget.setRangeText("   ", at, to, "end");
                    setText(e.currentTarget.value);
                  }}
                />
              </label>
              <p className="text-xs text-gray-500 mt-2">Start a line with spaces to put it inside the one above. Numbers like 1.1 and rows copied from Excel work too.</p>
              <button type="button" disabled={!text.trim()} onClick={() => run("Reading the list…", async () => ({ name: "", topics: readList(text) }))} className={`${buttonPrimary} mt-4`}>Read the list</button>
            </div>
          )}
        </>
      )}
      {error && <ErrorText>{error}</ErrorText>}
    </div>
  );
};

// ==========================================
// WHAT WAS FOUND, with a × to leave a line out
// ==========================================
const without = (list: Outline[], path: number[]): Outline[] =>
  path.length === 1
    ? list.filter((_, i) => i !== path[0])
    : list.map((item, i) => (i === path[0] ? { ...item, children: without(item.children, path.slice(1)) } : item));

const FoundRow = ({ item, path, onRemove }: { item: Outline; path: number[]; onRemove: (path: number[]) => void }) => {
  const [open, setOpen] = useState(path.length === 1 && outlineSize(item.children) <= 40);
  const top = path.length === 1;
  return (
    <div className={top ? "border border-gray-200 rounded-2xl overflow-hidden mb-2" : ""}>
      <div className={`flex items-start gap-1 py-1 pr-1 ${top ? "bg-slate-50" : "border-t border-gray-100"}`} style={{ paddingLeft: `${(path.length - 1) * 0.9}rem` }}>
        <span className="w-8 shrink-0">{item.children.length > 0 && <Chevron open={open} onClick={() => setOpen(!open)} title={item.title} size={16} />}</span>
        <span className={`flex-1 min-w-0 self-center text-sm wrap-break-word ${top ? "font-bold text-gray-900" : item.children.length ? "font-bold text-gray-700" : "text-gray-600"}`}>
          {item.title}
          {!open && item.children.length > 0 && <span className="ml-2 text-xs font-medium text-gray-400">{plural(outlineSize(item.children), "topic")}</span>}
        </span>
        <button type="button" onClick={() => onRemove(path)} aria-label={`Leave out ${item.title}`} title="Leave out" className="w-8 h-8 flex items-center justify-center text-gray-300 hover:text-red-500 rounded-lg shrink-0"><X size={15} /></button>
      </div>
      {open && item.children.map((child, i) => <FoundRow key={`${i}-${child.title}`} item={child} path={[...path, i]} onRemove={onRemove} />)}
    </div>
  );
};

export const FoundTopics = ({ topics, onChange, onRestart }: { topics: Outline[]; onChange: (topics: Outline[]) => void; onRestart: () => void }) => (
  <div>
    <div className="flex items-center justify-between gap-3 mb-3">
      <p className="text-sm font-bold text-gray-800">{plural(outlineSize(topics), "topic")} in {plural(topics.length, "subject")}</p>
      <button type="button" onClick={onRestart} className="text-xs font-bold text-brand-blue hover:underline shrink-0">Start again</button>
    </div>
    {topics.map((item, i) => <FoundRow key={`${i}-${item.title}`} item={item} path={[i]} onRemove={(path) => onChange(without(topics, path))} />)}
  </div>
);

// ==========================================
// INTO A SYLLABUS THAT EXISTS
// ==========================================
export const ImportDialog = <T,>({ name, api, onDone, onClose }: {
  name: string; api: TopicApi<T>; onDone: (syllabus: T, message: string) => void; onClose: () => void;
}) => {
  const [topics, setTopics] = useState<Outline[] | null>(null);
  const [mode, setMode] = useState<ImportMode>("add");
  const [counts, setCounts] = useState<ImportCounts | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const latest = useRef(0);

  // What would change, worked out by the server without saving anything
  useEffect(() => {
    if (!topics?.length) return;
    const turn = ++latest.current;
    setCounts(null);
    setError("");
    api.previewImport(topics, mode)
      .then((r) => { if (turn === latest.current) setCounts(r.counts); })
      .catch((err) => { if (turn === latest.current) setError(err.message); });
  }, [topics, mode]);

  const save = async () => {
    setBusy(true);
    setError("");
    try {
      const { syllabus, counts: saved } = await api.importTopics(topics!, mode);
      const parts = [
        saved.added + saved.restored > 0 && `${plural(saved.added + saved.restored, "topic")} added`,
        saved.removed > 0 && `${plural(saved.removed, "topic")} removed`,
      ].filter(Boolean);
      onDone(syllabus, parts.length ? `${parts.join(", ")}.` : "Everything was already there.");
      onClose();
    } catch (err) {
      setError((err as Error).message);
      setBusy(false);
    }
  };

  const nothing = counts && !counts.added && !counts.restored && !counts.removed;
  return (
    <Dialog
      title="Import topics" subtitle={`Into ${name}`} icon={<Upload />} onClose={onClose} busy={busy} tall={Boolean(topics)}
      footer={topics && (
        <>
          <button type="button" onClick={onClose} disabled={busy} className={buttonSecondary}>Cancel</button>
          <button type="button" onClick={save} disabled={busy || !counts || Boolean(nothing) || !topics.length} className={buttonPrimary}>{busy && <Spinner />}Import</button>
        </>
      )}
    >
      {!topics ? <TopicSource onRead={setTopics} onBusy={setBusy} /> : (
        <>
          <div className="grid sm:grid-cols-2 gap-2 mb-4" role="radiogroup" aria-label="How to import">
            {([["add", "Add to it", "New topics are added. Nothing is removed."], ["match", "Make it match", "Topics that are not in the file are removed."]] as const).map(([id, label, hint]) => (
              <button
                key={id} type="button" role="radio" aria-checked={mode === id} onClick={() => setMode(id)} disabled={busy}
                className={`text-left px-4 py-3 rounded-2xl border-2 transition ${mode === id ? "border-brand-blue bg-blue-50" : "border-gray-100 hover:border-gray-300"}`}
              >
                <span className={`block text-sm font-bold ${mode === id ? "text-brand-blue" : "text-gray-800"}`}>{label}</span>
                <span className="block text-xs text-gray-500 mt-0.5">{hint}</span>
              </button>
            ))}
          </div>
          <p className="text-sm text-gray-600 bg-slate-50 rounded-xl px-4 py-2.5 mb-4 min-h-10">
            {!topics.length ? "Nothing left to import." : !counts ? (error ? "" : "Checking what is new…") : nothing ? "Everything in here is already in the syllabus." : (
              <>
                <b className="text-green-600">{counts.added + counts.restored} new</b>, {counts.kept} already there
                {counts.removed > 0 && <>, <b className="text-red-600">{counts.removed} will be removed</b></>}.{" "}
                {counts.kept > 0 && "Ticks and doubts stay."}
              </>
            )}
          </p>
          {error && <ErrorText>{error}</ErrorText>}
          <FoundTopics topics={topics} onChange={setTopics} onRestart={() => { setTopics(null); setCounts(null); setError(""); }} />
        </>
      )}
    </Dialog>
  );
};
