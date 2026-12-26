// "Create New" and "Import from Spreadsheet": a syllabus of your own, or for the student a teacher has open
import { useState, type FormEvent, type ReactNode } from "react";
import { CloudDownload, Compass, Plus } from "lucide-react";
import { myUsername, syllabusApi, type Outline, type Person } from "./api";
import { FoundTopics, TopicSource } from "./ImportTopics";
import { firstName, outlineSize, plural } from "./tree";
import { buttonPrimary, buttonSecondary, Dialog, ErrorText, inputClass, labelClass, Spinner } from "./ui";

interface NewSyllabusProps { person: Person; onMade: (syllabusId: string, message: string) => void }

export const NewSyllabus = ({ person, onMade, onExplore }: NewSyllabusProps & { onExplore?: () => void }) => {
  const [way, setWay] = useState<"create" | "import" | null>(null);
  const close = () => setWay(null);
  return (
    <section className="mt-10 border-2 border-dashed border-gray-200 rounded-4xl px-4 py-8 sm:p-10">
      {way === "create" ? <CreateForm person={person} onMade={onMade} onClose={close} /> : (
        <div className="flex flex-wrap justify-center gap-x-4 gap-y-6 sm:gap-x-14">
          {onExplore && <BigButton icon={<Compass size={32} />} tint="bg-orange-50 text-brand-orange" label="Explore" hint="See all there is to learn" onClick={onExplore} />}
          <BigButton icon={<Plus size={32} />} tint="bg-blue-50 text-brand-blue" label="Create New" hint="With your own topics" onClick={() => setWay("create")} />
          <BigButton icon={<CloudDownload size={32} />} tint="bg-green-50 text-green-600" label="Import from Spreadsheet" hint="Excel, Google Sheet, list or photo" onClick={() => setWay("import")} />
        </div>
      )}
      {way === "import" && <ImportNew person={person} onMade={onMade} onClose={close} />}
    </section>
  );
};

const BigButton = ({ icon, tint, label, hint, onClick }: { icon: ReactNode; tint: string; label: string; hint: string; onClick: () => void }) => (
  <button type="button" onClick={onClick} className="group flex flex-col items-center text-center w-34 sm:w-44">
    <span className={`w-16 h-16 sm:w-20 sm:h-20 rounded-full flex items-center justify-center shadow-sm group-hover:scale-105 transition ${tint}`}>{icon}</span>
    <span className="mt-3 text-sm sm:text-base font-bold text-gray-900 leading-tight">{label}</span>
    <span className="mt-1 text-xs text-gray-500">{hint}</span>
  </button>
);

// Saves the new syllabus and opens it
const useCreate = ({ person, onMade }: NewSyllabusProps) => {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const create = async (name: string, topics: Outline[]) => {
    setBusy(true);
    setError("");
    try {
      const student = person.username !== myUsername();
      const { syllabus } = await syllabusApi.create(name.trim(), topics, student ? person.username : undefined);
      onMade(syllabus._id, student ? `${syllabus.name} is now in ${firstName(person.name)}'s tracker.` : `${syllabus.name} is in your tracker.`);
    } catch (err) {
      setError((err as Error).message);
      setBusy(false);
    }
  };
  return { busy, setBusy, error, create };
};

const CreateForm = ({ onClose, ...props }: NewSyllabusProps & { onClose: () => void }) => {
  const [name, setName] = useState("");
  const [subject, setSubject] = useState("");
  const { busy, error, create } = useCreate(props);
  const save = (e: FormEvent) => {
    e.preventDefault();
    if (name.trim() && !busy) create(name, subject.trim() ? [{ title: subject.trim(), children: [] }] : []);
  };
  return (
    <form onSubmit={save} className="max-w-md mx-auto">
      <label className="block mb-4">
        <span className={labelClass}>Name</span>
        <input autoFocus value={name} maxLength={100} onChange={(e) => setName(e.target.value)} placeholder="JEE Mains 2027, Class 8, Learn guitar…" className={inputClass} />
      </label>
      <label className="block mb-5">
        <span className={labelClass}>First subject <span className="normal-case tracking-normal font-medium">(or add it later)</span></span>
        <input value={subject} maxLength={300} onChange={(e) => setSubject(e.target.value)} placeholder="Physics" className={inputClass} />
      </label>
      <div className="flex gap-2">
        <button type="submit" disabled={busy || !name.trim()} className={buttonPrimary}>{busy && <Spinner />}Create</button>
        <button type="button" onClick={onClose} disabled={busy} className={buttonSecondary}>Cancel</button>
      </div>
      {error && <ErrorText>{error}</ErrorText>}
    </form>
  );
};

const ImportNew = ({ onClose, ...props }: NewSyllabusProps & { onClose: () => void }) => {
  const [name, setName] = useState("");
  const [topics, setTopics] = useState<Outline[] | null>(null);
  const { busy, setBusy, error, create } = useCreate(props);
  return (
    <Dialog
      title="Import a syllabus" subtitle="You check the topics before anything is saved" icon={<CloudDownload />} size="lg" tall={Boolean(topics)} onClose={onClose} busy={busy}
      footer={topics && (
        <button type="button" onClick={() => create(name, topics)} disabled={busy || !name.trim() || !topics.length} className={`${buttonPrimary} w-full sm:w-auto`}>
          {busy && <Spinner />}{name.trim() ? `Create with ${plural(outlineSize(topics), "topic")}` : "Type a name first"}
        </button>
      )}
    >
      <label className="block mb-5">
        <span className={labelClass}>Name</span>
        <input value={name} maxLength={100} onChange={(e) => setName(e.target.value)} placeholder="JEE Mains 2027, Class 8, Learn guitar…" className={inputClass} />
      </label>
      {topics ? <FoundTopics topics={topics} onChange={setTopics} onRestart={() => setTopics(null)} />
        : <TopicSource onBusy={setBusy} onRead={(found, fileName) => { setTopics(found); setName((now) => now || fileName); }} />}
      {error && <ErrorText>{error}</ErrorText>}
    </Dialog>
  );
};
