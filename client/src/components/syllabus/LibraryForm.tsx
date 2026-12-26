// Name, group and description of a library syllabus (admins)
import { useState } from "react";
import { Library as LibraryIcon } from "lucide-react";
import type { LibraryFields, Outline } from "./api";
import { FoundTopics, TopicSource } from "./ImportTopics";
import { useLibrary } from "./Library";
import { buttonPrimary, buttonSecondary, CheckMark, Dialog, ErrorText, inputClass, labelClass, Spinner } from "./ui";

export const LibraryForm = ({ title, action, start, withTopics = false, onSave, onClose }: {
  title: string; action: string; start?: Partial<LibraryFields>; withTopics?: boolean;
  onSave: (fields: LibraryFields, topics: Outline[]) => Promise<unknown>; onClose: () => void;
}) => {
  const { items } = useLibrary();
  const [fields, setFields] = useState<LibraryFields>({ name: "", category: "", description: "", pickSubjects: false, ...start });
  const [topics, setTopics] = useState<Outline[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const set = (change: Partial<LibraryFields>) => setFields((now) => ({ ...now, ...change }));
  const categories = [...new Set((items || []).map((i) => i.category))];

  const save = async () => {
    setBusy(true);
    setError("");
    try {
      await onSave({ ...fields, name: fields.name.trim(), category: fields.category.trim() || "Other" }, topics || []);
      onClose();
    } catch (err) {
      setError((err as Error).message);
      setBusy(false);
    }
  };

  return (
    <Dialog
      title={title} subtitle="Everyone can add it to their own tracker" icon={<LibraryIcon />} onClose={onClose} busy={busy} size={withTopics ? "md" : "sm"}
      footer={<>
        <button type="button" onClick={onClose} disabled={busy} className={buttonSecondary}>Cancel</button>
        <button type="button" onClick={save} disabled={busy || !fields.name.trim()} className={buttonPrimary}>{busy && <Spinner />}{action}</button>
      </>}
    >
      <div className="space-y-4">
        <label className="block">
          <span className={labelClass}>Name</span>
          <input value={fields.name} maxLength={100} onChange={(e) => set({ name: e.target.value })} placeholder="JEE Main 2027" className={inputClass} />
        </label>
        <label className="block">
          <span className={labelClass}>Group</span>
          <input value={fields.category} maxLength={60} list="library-groups" onChange={(e) => set({ category: e.target.value })} placeholder="Entrance exams" className={inputClass} />
          <datalist id="library-groups">{categories.map((c) => <option key={c} value={c} />)}</datalist>
        </label>
        <label className="block">
          <span className={labelClass}>Short description</span>
          <input value={fields.description} maxLength={300} onChange={(e) => set({ description: e.target.value })} className={inputClass} />
        </label>
        <button type="button" role="checkbox" aria-checked={fields.pickSubjects} onClick={() => set({ pickSubjects: !fields.pickSubjects })} className="flex items-center gap-3 text-left text-sm font-medium text-gray-700">
          <CheckMark on={fields.pickSubjects} /> People choose their subjects first (Class 9 to 12, optional papers)
        </button>
        {withTopics && (
          <div>
            <p className={labelClass}>Topics <span className="normal-case tracking-normal font-medium">(or add them later)</span></p>
            {topics
              ? <FoundTopics topics={topics} onChange={setTopics} onRestart={() => setTopics(null)} />
              : <TopicSource onBusy={setBusy} onRead={(found, name) => { setTopics(found); if (!fields.name) set({ name }); }} />}
          </div>
        )}
      </div>
      {error && <ErrorText>{error}</ErrorText>}
    </Dialog>
  );
};
