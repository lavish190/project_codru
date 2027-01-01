import React, { useState } from "react";
import { Loader2, Video } from "lucide-react";

interface RecordingFile {
  title?: string;
  fileUrl: string;
  fileId?: string;
  mimeType?: string;
}

interface Props {
  recording: { googleEventId?: string; attachments?: RecordingFile[] };
}

// The files of one class in the "Class Recordings & Notes" list. A Google recording is private
// until the server shares it with this parent, so it is unlocked first and then opened.
const RecordingLinks: React.FC<Props> = ({ recording }) => {
  const [openingId, setOpeningId] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  const files = recording.attachments || [];

  const unlockAndOpen = async (file: RecordingFile) => {
    setFailed(false);
    setOpeningId(file.fileId || null);
    // Opened before the wait: Safari blocks a new tab that isn't opened by the tap itself
    const tab = window.open("", "_blank");
    if (tab) tab.opener = null;
    try {
      const res = await fetch(`${import.meta.env.VITE_API}unlock-attachment`, {
        method: "POST",
        headers: {
          "Authorization": `Bearer ${localStorage.getItem("jwtoken")}`,
          "Content-Type": "application/json"
        },
        body: JSON.stringify({ googleEventId: recording.googleEventId, fileId: file.fileId })
      });
      if (!res.ok) throw new Error("unlock failed");
      const { fileUrl } = await res.json();
      if (tab) tab.location.href = fileUrl;
      else window.location.href = fileUrl;
    } catch {
      tab?.close();
      setFailed(true);
    } finally {
      setOpeningId(null);
    }
  };

  if (files.length === 0) {
    return <p className="text-[10px] text-slate-400 font-medium italic">No files attached.</p>;
  }

  const chip = "inline-flex items-center gap-1 text-[10px] font-bold text-[#ed7f23] bg-orange-50 border border-orange-100 px-2 py-1 rounded-md hover:bg-orange-100 transition text-left";

  return (
    <>
      <div className="flex flex-wrap gap-2">
        {files.map((file, idx) => recording.googleEventId && file.fileId ? (
          <button key={idx} type="button" disabled={openingId !== null} onClick={() => unlockAndOpen(file)} className={`${chip} disabled:opacity-60`}>
            {openingId === file.fileId ? <Loader2 size={10} className="animate-spin" /> : <Video size={10} />} {file.title || "Recording Link"}
          </button>
        ) : (
          <a key={idx} href={file.fileUrl} target="_blank" rel="noreferrer" className={chip}>
            <Video size={10} /> {file.title || "Recording Link"}
          </a>
        ))}
      </div>
      {failed && <p role="alert" className="text-[10px] text-red-500 font-medium mt-1">Could not open this recording. Please try again in a few minutes.</p>}
    </>
  );
};

export default RecordingLinks;
