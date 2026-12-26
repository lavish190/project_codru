import { useEffect, useMemo, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { BookOpen, Check, CopyPlus, LogIn, RefreshCw } from "lucide-react";
import type { UserData } from "../App";
import { comeBackHere, returnPath, takeReturnPath } from "../utils/afterSignIn";
import EmptyState from "./EmptyState";
import Muialert from "./Muialert";
import NotFound from "./NotFound";
import { addedText, addTo, AddToButton, CopyToButton, usePeople, without } from "./syllabus/AddTo";
import { myUsername, statusOf, syllabusApi, type GiveResult } from "./syllabus/api";
import { sizeText } from "./syllabus/library";
import { DownloadMenu, type Notify } from "./syllabus/SyllabusActions";
import { TopicList } from "./syllabus/TopicList";
import { plural, subjectsOf, toTree } from "./syllabus/tree";
import { buttonPrimary, Loading, Spinner } from "./syllabus/ui";
import { rememberOpened } from "./syllabus/useSyllabuses";

// A syllabus opened from its share link: /syllabus/<shareId>. Everyone can look at it and download
// it. With an account they take their own copy: all of it, or only the subjects they need. A
// teacher can copy it to their students in the same way.

type Shared = Awaited<ReturnType<typeof syllabusApi.shared>>;

const SharedSyllabus = ({ userData }: { userData: UserData }) => {
  const { shareId = "" } = useParams();
  const navigate = useNavigate();
  const signedIn = Boolean(localStorage.getItem("jwtoken"));
  const people = usePeople({ teacher: signedIn && userData.Role === "Teacher" && userData.isVerifiedStaff, admin: signedIn && userData.isAdmin });
  const [data, setData] = useState<Shared | null>(null);
  const [error, setError] = useState<{ message: string; gone: boolean } | null>(null);
  const [picked, setPicked] = useState(new Set<string>());
  const [to, setTo] = useState<string[] | null>(null); // who a teacher copies it to
  const [mine, setMine] = useState<GiveResult | null>(null); // the copy this person just made
  const [busy, setBusy] = useState(false);
  const [alert, setAlert] = useState<{ message: string; kind: "success" | "error" } | null>(null);
  const notify: Notify = (message, kind = "success") => setAlert({ message, kind });

  const load = async () => {
    setError(null);
    try {
      const next = await syllabusApi.shared(shareId);
      setData(next);
      setPicked(new Set(subjectsOf(next.syllabus.topics).map((t) => t._id)));
    } catch (err) {
      setError({ message: (err as Error).message, gone: statusOf(err) === 404 });
    }
  };
  useEffect(() => {
    if (signedIn && returnPath() === window.location.pathname) takeReturnPath(); // back from signing in
    load();
  }, [shareId]);

  const topics = data?.syllabus.topics || [];
  const subjects = useMemo(() => subjectsOf(topics), [topics]);
  const roots = useMemo(() => toTree(topics), [topics]);
  const all = picked.size === subjects.length;

  const copy = async (usernames = [myUsername()]) => {
    if (!signedIn) {
      comeBackHere();
      return navigate("/signin");
    }
    setBusy(true);
    try {
      const added = await addTo({ shareId }, usernames, all ? undefined : [...picked]);
      if (people) notify(addedText(data!.syllabus.name, added), added.error ? "error" : "success");
      setMine((now) => added.results.find((r) => r.username === myUsername()) || now);
    } catch (err) {
      notify((err as Error).message, "error");
    } finally {
      setBusy(false);
    }
  };
  const openMine = (id?: string) => {
    if (id) rememberOpened(myUsername(), id);
    navigate("/dashboard", { state: { targetView: "syllabus", student: myUsername() } });
  };

  if (error?.gone) return <NotFound mode="404" />;
  if (!data) {
    return (
      <div className="max-w-3xl mx-auto px-4 py-8">
        {error ? <EmptyState icon={<RefreshCw />} title="Couldn't load this syllabus" text={error.message} action={<button type="button" onClick={load} className={buttonPrimary}>Try again</button>} /> : <Loading />}
      </div>
    );
  }

  const { name, by, updatedAt } = data.syllabus;
  return (
    <div className="max-w-3xl mx-auto px-4 py-6 md:py-10 pb-28 font-body">
      <div className="bg-white rounded-3xl border border-gray-100 shadow-sm p-5 md:p-8 mb-6">
        <div className="flex items-start gap-4">
          <span className="w-12 h-12 md:w-14 md:h-14 rounded-2xl bg-orange-50 text-brand-orange flex items-center justify-center shrink-0"><BookOpen size={24} /></span>
          <div className="min-w-0">
            <h1 className="font-display text-2xl md:text-3xl font-bold text-gray-900 leading-tight wrap-break-word">{name}</h1>
            <p className="text-sm text-gray-500 mt-1.5">Shared by <b className="text-gray-700">{by}</b> · {sizeText({ subjects: subjects.length, topics: topics.length })}</p>
            <p className="text-xs text-gray-400 mt-1">Last changed {new Date(updatedAt).toLocaleDateString(undefined, { day: "numeric", month: "long", year: "numeric" })}</p>
          </div>
        </div>
        <div className="flex flex-wrap gap-2 mt-5">
          <DownloadMenu name={name} tree={() => roots} notify={notify} wide />
          {data.mine && people && <CopyToButton source={{ shareId }} syllabus={name} people={without(people, myUsername())} notify={notify} />}
        </div>
      </div>

      <TopicList roots={roots} picked={roots.length > 1 ? picked : undefined} onPick={setPicked} />

      <div className={`sticky z-20 mt-6 ${signedIn ? "bottom-20 rail:bottom-4 md:bottom-4" : "bottom-4"}`}>
        <div className="bg-white border border-gray-200 shadow-xl rounded-3xl px-4 py-3 md:px-5 flex flex-wrap items-center gap-3">
          {data.mine ? (
            <Bar text="This is your own syllabus. Others see it like this." button={<button type="button" onClick={() => openMine()} className={buttonPrimary}>Open my tracker</button>} />
          ) : people && picked.size > 0 ? (
            <Bar
              text={`Everyone gets their own copy${all ? "" : ` of ${plural(picked.size, "subject")}`} to change and tick.`}
              button={(
                <AddToButton
                  people={people} start={myUsername()} to={to} onTo={setTo} syllabus={name} verb="Copy" look="blue" busy={busy} onAdd={copy}
                  onOpen={mine ? () => openMine(mine.syllabusId) : undefined} className="w-full sm:w-auto"
                />
              )}
            />
          ) : mine ? (
            <Bar
              text={<><Check size={16} strokeWidth={3} className="text-green-500 inline mr-1.5 -mt-0.5" />{mine.result === "already" ? "You already have all of this." : `${mine.name} is in your tracker.`}</>}
              button={<button type="button" onClick={() => openMine(mine.syllabusId)} className={buttonPrimary}>Open it</button>}
            />
          ) : (
            <Bar
              text="You get your own copy to change and tick."
              button={(
                <button type="button" onClick={() => copy()} disabled={busy || !picked.size} className={`${buttonPrimary} w-full sm:w-auto`}>
                  {busy ? <Spinner /> : signedIn ? <CopyPlus size={17} /> : <LogIn size={17} />}
                  {!picked.size ? "Choose a subject" : !signedIn ? "Sign in to copy it" : all ? "Copy to my syllabus" : `Copy ${plural(picked.size, "subject")}`}
                </button>
              )}
            />
          )}
        </div>
      </div>

      {alert && <Muialert message={alert.message} severity={alert.kind} onClose={() => setAlert(null)} />}
    </div>
  );
};

const Bar = ({ text, button }: { text: React.ReactNode; button: React.ReactNode }) => (
  <><p className="flex-1 min-w-48 text-sm font-medium text-gray-600">{text}</p>{button}</>
);

export default SharedSyllabus;
