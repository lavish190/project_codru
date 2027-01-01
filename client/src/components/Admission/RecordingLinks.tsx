import React, { useState } from "react";
import { Video } from "lucide-react";
import RecordingPlayer, { isVideoFile, type PlayableRecording } from "../RecordingPlayer";

interface RecordingFile {
  title?: string;
  fileUrl: string;
  fileId?: string;
  mimeType?: string;
}

interface Props {
  recording: { googleEventId?: string; attachments?: RecordingFile[] };
}

// The files of one class in the "Class Recordings & Notes" list. A Google recording is private,
// so it plays in the app's own popup; a file someone saved by hand opens as a link.
const RecordingLinks: React.FC<Props> = ({ recording }) => {
  const [playing, setPlaying] = useState<PlayableRecording | null>(null);
  const files = recording.attachments || [];
  const { googleEventId } = recording;

  if (files.length === 0) {
    return <p className="text-[10px] text-slate-400 font-medium italic">No files attached.</p>;
  }

  const chip = "inline-flex items-center gap-1 text-[10px] font-bold text-[#ed7f23] bg-orange-50 border border-orange-100 px-2 py-1 rounded-md hover:bg-orange-100 transition text-left";

  return (
    <>
      <div className="flex flex-wrap gap-2">
        {files.map((file, idx) => googleEventId && file.fileId && isVideoFile(file) ? (
          <button key={idx} type="button" onClick={() => setPlaying({ googleEventId, fileId: file.fileId!, title: file.title })} className={chip}>
            <Video size={10} /> {file.title || "Recording Link"}
          </button>
        ) : (
          <a key={idx} href={file.fileUrl} target="_blank" rel="noreferrer" className={chip}>
            <Video size={10} /> {file.title || "Recording Link"}
          </a>
        ))}
      </div>
      {playing && <RecordingPlayer recording={playing} onClose={() => setPlaying(null)} />}
    </>
  );
};

export default RecordingLinks;
