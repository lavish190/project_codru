// "Create New" and "Import from Spreadsheet": a syllabus of your own, or one a teacher makes for a student
import { useRef, useState, type FormEvent, type ReactNode } from "react";
import { ChevronDown, CloudDownload } from "lucide-react";
import { PeopleList, type People } from "./AddTo";
import { myUsername, syllabusApi, type Outline, type Person } from "./api";
import { Card, grid, SectionTitle } from "./Explore";
import { FoundTopics, TopicSource } from "./ImportTopics";
import { WAYS } from "./looks";
import { firstName, outlineSize, plural } from "./tree";
import { Avatar, buttonPrimary, buttonSecondary, Dialog, ErrorText, inputClass, labelClass, Spinner } from "./ui";
import { loadAgain } from "./useSyllabuses";

interface NewSyllabusProps {
  person: Person; // whose page this is
  people: People | null; // teachers and admins can make it for someone else
  onMade: (syllabusId: string, message: string, username: string) => void; // opens it
}
interface FormProps { person: Person; choosePerson: ReactNode; onMade: NewSyllabusProps["onMade"]; onClose: () => void }

export const NewSyllabus = ({ person: owner, people, onMade, onExplore }: NewSyllabusProps & { onExplore?: () => void }) => {
  const [way, setWay] = useState<"create" | "import" | null>(null);
  const [chosen, setChosen] = useState("");
  const person = people?.list.find((p) => p.username === chosen) || owner;
  const form = {
    person, onMade, onClose: () => setWay(null),
    choosePerson: people && people.list.length > 1 && <ChoosePerson person={person} people={people} onChoose={setChosen} />,
  };
  return (
    <section className={onExplore ? "mt-10" : "mt-14 sm:mt-20"}>
      {!onExplore && <SectionTitle more="With any topics you like.">Make your own</SectionTitle>}
      {way === "create" ? <CreateForm {...form} /> : (
        <div className={grid}>
          {onExplore && <Card look={WAYS.explore} name="Explore" size="See all there is to learn" onClick={onExplore} />}
          <Card look={WAYS.create} name="Create New" size="With your own topics" onClick={() => setWay("create")} />
          <Card look={WAYS.bring} name="Import from Spreadsheet" size="Excel, Google Sheet, list or photo" onClick={() => setWay("import")} />
        </div>
      )}
      {way === "import" && <ImportNew {...form} />}
    </section>
  );
};

const ChoosePerson = ({ person, people, onChoose }: { person: Person; people: People; onChoose: (username: string) => void }) => {
  const [open, setOpen] = useState(false);
  const button = useRef<HTMLButtonElement>(null);
  return (
    <div className="mb-4">
      <span className={labelClass}>For</span>
      <button ref={button} type="button" onClick={() => setOpen(!open)} aria-haspopup="dialog" aria-expanded={open} className={`${inputClass} flex items-center gap-2.5 text-left`}>
        <Avatar person={person} size={24} />
        <span className="flex-1 min-w-0 truncate">{person.username === myUsername() ? "Me" : person.name}</span>
        <ChevronDown size={17} className="text-gray-400 shrink-0" />
      </button>
      {open && <PeopleList title="For" one anchor={button} people={people} picked={[person.username]} onPick={([username]) => onChoose(username)} onClose={() => setOpen(false)} />}
    </div>
  );
};

// Saves the new syllabus and opens it
const useCreate = ({ person, onMade, onClose }: FormProps) => {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const create = async (name: string, topics: Outline[]) => {
    setBusy(true);
    setError("");
    try {
      const student = person.username !== myUsername();
      const { syllabus } = await syllabusApi.create(name.trim(), topics, student ? person.username : undefined);
      await loadAgain(person.username);
      onMade(syllabus._id, student ? `${syllabus.name} is now in ${firstName(person.name)}'s tracker.` : `${syllabus.name} is in your tracker.`, person.username);
      onClose();
    } catch (err) {
      setError((err as Error).message);
      setBusy(false);
    }
  };
  return { busy, setBusy, error, create };
};

const CreateForm = (props: FormProps) => {
  const [name, setName] = useState("");
  const [subject, setSubject] = useState("");
  const { busy, error, create } = useCreate(props);
  const save = (e: FormEvent) => {
    e.preventDefault();
    if (name.trim() && !busy) create(name, subject.trim() ? [{ title: subject.trim(), children: [] }] : []);
  };
  return (
    <form onSubmit={save} className="rounded-3xl bg-white border-2 border-ink/80 px-5 py-6 sm:p-10 [&>*]:max-w-md [&>*]:mx-auto">
      {props.choosePerson}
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
        <button type="button" onClick={props.onClose} disabled={busy} className={buttonSecondary}>Cancel</button>
      </div>
      {error && <ErrorText>{error}</ErrorText>}
    </form>
  );
};

const ImportNew = (props: FormProps) => {
  const [name, setName] = useState("");
  const [topics, setTopics] = useState<Outline[] | null>(null);
  const { busy, setBusy, error, create } = useCreate(props);
  return (
    <Dialog
      title="Import a syllabus" subtitle="You check the topics before anything is saved" icon={<CloudDownload />} size="lg" tall={Boolean(topics)} onClose={props.onClose} busy={busy}
      footer={topics && (
        <button type="button" onClick={() => create(name, topics)} disabled={busy || !name.trim() || !topics.length} className={`${buttonPrimary} w-full sm:w-auto`}>
          {busy && <Spinner />}{name.trim() ? `Create with ${plural(outlineSize(topics), "topic")}` : "Type a name first"}
        </button>
      )}
    >
      {props.choosePerson}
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
