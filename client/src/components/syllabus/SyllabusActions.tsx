// What you can do with one syllabus: share, give, download, import, rename, copy, remove.
// The tracker and the builder show the same buttons. What appears depends on whose it is.
import { useState, type ReactNode } from "react";
import {
  CopyPlus, Download, FileSpreadsheet, FileText, Library as LibraryIcon, ListChecks, MoreHorizontal, Pencil, Printer, RotateCcw, Send, Share2, Trash2, Upload,
} from "lucide-react";
import { libraryApi, syllabusApi, syllabusTopics, type Access, type Person, type Syllabus } from "./api";
import { ImportDialog } from "./ImportTopics";
import { LibraryForm } from "./LibraryForm";
import { saveCsv, saveExcel, savePdf } from "./saveFiles";
import { GiveDialog, ShareDialog } from "./Sharing";
import { firstName, statsOf, toTree, type TopicNode } from "./tree";
import { buttonSmall, ConfirmDialog, Menu, NameDialog, type MenuItem } from "./ui";

export type Notify = (message: string, kind?: "success" | "error") => void;
export interface Staff { teacher: boolean; admin: boolean } // a verified teacher, an admin

/** Excel, CSV and PDF. `progress` adds the PDF with ticks and doubts, `wide` shows the word on phones too. */
export const DownloadMenu = ({ name, tree, person, progress = false, wide = false, notify }: {
  name: string; tree: () => TopicNode[]; person?: string; progress?: boolean; wide?: boolean; notify: Notify;
}) => {
  const save = async (make: () => unknown) => {
    try {
      await make();
    } catch (err) {
      console.error("Syllabus download failed:", err);
      notify("The file couldn't be made. Please try again.", "error");
    }
  };
  const items: (MenuItem | false)[] = [
    progress && { label: "Progress report (PDF)", hint: "With ticks, doubts and % for each subject", icon: <ListChecks />, onClick: () => save(() => savePdf({ name, subjects: tree(), person, progress: true })) },
    { label: "Topic list (PDF)", hint: "To print and tick by hand", icon: <Printer />, onClick: () => save(() => savePdf({ name, subjects: tree(), progress: false })) },
    { label: "Excel", hint: "Change it and import it again", icon: <FileSpreadsheet />, onClick: () => save(() => saveExcel(name, tree())) },
    { label: "CSV", hint: "For Google Sheets and other apps", icon: <FileText />, onClick: () => save(() => saveCsv(name, tree())) },
  ];
  return <Menu label={<span className={wide ? "" : "hidden sm:inline"}>Download</span>} title="Download" icon={<Download size={15} />} items={items} />;
};

export const SyllabusActions = ({ syllabus, owner, access, staff, put, patch, drop, notify, onClearTicks, children }: {
  syllabus: Syllabus; owner: Person; access: Access; staff: Staff;
  put: (syllabus: Syllabus) => void; patch: (id: string, fields: Partial<Syllabus>) => void; drop: (id: string) => void;
  notify: Notify; onClearTicks?: () => void; children?: ReactNode;
}) => {
  const [dialog, setDialog] = useState<"share" | "give" | "import" | "rename" | "remove" | "library" | "clear" | null>(null);
  const [copying, setCopying] = useState(false);
  const close = () => setDialog(null);
  const who = firstName(owner.name);
  const tree = () => toTree(syllabus.topics);
  const empty = !syllabus.topics.length;
  const ticks = statsOf(syllabus.topics).done;

  const copyToMine = async () => {
    setCopying(true);
    try {
      const { result, name } = await syllabusApi.add({ syllabusId: syllabus._id });
      notify(result === "already" ? "You already have this syllabus." : `${name} is now in your own tracker.`);
    } catch (err) {
      notify((err as Error).message, "error");
    } finally {
      setCopying(false);
    }
  };

  return (
    <div className="flex flex-wrap items-center gap-1.5 sm:gap-2">
      {children}
      {access.share && !empty && (
        <button type="button" onClick={() => setDialog("share")} className={`${buttonSmall} ${syllabus.shared ? "text-green-600! border-green-200!" : ""}`}><Share2 size={15} />{syllabus.shared ? "Shared" : "Share"}</button>
      )}
      {(staff.teacher || staff.admin) && !empty && (
        <button type="button" onClick={() => setDialog("give")} className={buttonSmall}><Send size={15} />{access.self ? "Give" : "Give to others"}</button>
      )}
      {!access.self && !empty && (
        <button type="button" onClick={copyToMine} disabled={copying} className={buttonSmall}><CopyPlus size={15} />Copy to mine</button>
      )}
      {!empty && <DownloadMenu name={syllabus.name} tree={tree} person={owner.name} progress notify={notify} />}
      <Menu
        title="More" icon={<MoreHorizontal size={16} />}
        items={[
          access.edit && { label: "Import topics", hint: "Excel, CSV, Google Sheet, list or photo", icon: <Upload />, onClick: () => setDialog("import") },
          access.edit && { label: "Rename", icon: <Pencil />, onClick: () => setDialog("rename") },
          staff.admin && !empty && { label: "Add to the library", hint: "Everyone can then add it", icon: <LibraryIcon />, onClick: () => setDialog("library") },
          access.tick && ticks > 0 && onClearTicks && { label: "Start over", hint: "Clears every tick, keeps the topics", icon: <RotateCcw />, onClick: () => setDialog("clear") },
          access.edit && { label: "Remove syllabus", icon: <Trash2 />, danger: true, onClick: () => setDialog("remove") },
        ]}
      />

      {dialog === "share" && <ShareDialog syllabus={syllabus} onChange={(fields) => patch(syllabus._id, fields)} onClose={close} />}
      {dialog === "give" && <GiveDialog name={syllabus.name} source={{ syllabusId: syllabus._id }} except={owner.username} onDone={notify} onClose={close} />}
      {dialog === "import" && <ImportDialog name={syllabus.name} api={syllabusTopics(syllabus._id)} onDone={(next, message) => { put(next); notify(message); }} onClose={close} />}
      {dialog === "rename" && (
        <NameDialog title="Rename syllabus" label="Name" value={syllabus.name} icon={<Pencil />} onClose={close} onSave={async (name) => put((await syllabusApi.rename(syllabus._id, name)).syllabus)} />
      )}
      {dialog === "library" && (
        <LibraryForm title="Add to the library" action="Add to the library" start={{ name: syllabus.name }} onClose={close}
          onSave={async (fields) => { await libraryApi.create({ ...fields, syllabusId: syllabus._id }); notify(`${fields.name} is in the library now.`); }} />
      )}
      {dialog === "clear" && (
        <ConfirmDialog title="Start over?" action="Clear ticks" icon={<RotateCcw />} onClose={close} onConfirm={async () => onClearTicks?.()}
          text={<>This clears all {ticks} ticks in <b>{syllabus.name}</b>. Topics and doubts stay.</>} />
      )}
      {dialog === "remove" && (
        <ConfirmDialog
          title="Remove this syllabus?" action="Remove" danger icon={<Trash2 />} onClose={close}
          text={<>
            <b>{syllabus.name}</b> goes away from {access.self ? "your" : `${who}'s`} tracker{ticks > 0 ? `, with ${ticks === 1 ? "1 tick" : `${ticks} ticks`}` : ""} and all changes made to it. This can't be undone.
            {syllabus.shared && " Its share link stops working. Copies other people made stay."}
          </>}
          onConfirm={async () => { await syllabusApi.remove(syllabus._id); drop(syllabus._id); notify(`${syllabus.name} was removed.`); }}
        />
      )}
    </div>
  );
};
