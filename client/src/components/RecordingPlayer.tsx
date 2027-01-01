import React, { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { ExternalLink, Loader2, Maximize2, Minimize2, Video, X } from "lucide-react";

export interface PlayableRecording {
  googleEventId: string;
  fileId: string;
  title?: string;
}

interface Props {
  recording: PlayableRecording;
  onClose: () => void;
}

/** True for a class video, which can play here */
export const isVideoFile = (file: { mimeType?: string }) => (file.mimeType || "").startsWith("video/");

const post = (path: string, { googleEventId, fileId }: PlayableRecording) =>
  fetch(`${import.meta.env.VITE_API}${path}`, {
    method: "POST",
    headers: {
      "Authorization": `Bearer ${localStorage.getItem("jwtoken")}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ googleEventId, fileId }),
  });

// A class recording in a popup. Google's own player does the streaming; our server only checks that
// this person was in the class and opens the video's link for a few hours.
const RecordingPlayer: React.FC<Props> = ({ recording, onClose }) => {
  const { googleEventId, fileId } = recording;
  const [playerUrl, setPlayerUrl] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  const [driveFailed, setDriveFailed] = useState(false);
  const [big, setBig] = useState(false);
  const panel = useRef<HTMLDivElement>(null);
  const closeButton = useRef<HTMLButtonElement>(null);
  const close = useRef(onClose);
  close.current = onClose;

  useEffect(() => {
    let left = false;
    post("play-recording", { googleEventId, fileId })
      .then(async (res) => {
        if (!res.ok) throw new Error("play failed");
        const data = await res.json();
        if (!left) setPlayerUrl(data.playerUrl);
      })
      .catch(() => { if (!left) setFailed(true); });
    return () => { left = true; };
  }, [googleEventId, fileId]);

  useEffect(() => {
    const before = document.activeElement as HTMLElement | null;
    closeButton.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !document.fullscreenElement) close.current();
    };
    // Esc, or the phone's back gesture, can end full screen without our button
    const onFullscreen = () => { if (!document.fullscreenElement) setBig(false); };
    document.addEventListener("keydown", onKey);
    document.addEventListener("fullscreenchange", onFullscreen);
    return () => {
      document.removeEventListener("keydown", onKey);
      document.removeEventListener("fullscreenchange", onFullscreen);
      before?.focus?.();
    };
  }, []);

  // iPhones have no full screen for a page, so there the popup itself grows to fill the screen
  const toggleBig = async () => {
    if (big) {
      setBig(false);
      if (document.fullscreenElement) await document.exitFullscreen().catch(() => {});
      return;
    }
    setBig(true);
    await panel.current?.requestFullscreen?.().catch(() => {});
  };

  const openInDrive = async () => {
    setDriveFailed(false);
    // Opened before the wait: Safari blocks a new tab that isn't opened by the tap itself
    const tab = window.open("", "_blank");
    if (tab) tab.opener = null;
    try {
      const res = await post("unlock-attachment", recording);
      if (!res.ok) throw new Error("unlock failed");
      const { fileUrl } = await res.json();
      if (tab) tab.location.href = fileUrl;
      else window.location.href = fileUrl;
    } catch {
      tab?.close();
      setDriveFailed(true);
    }
  };

  const iconButton = "p-2 rounded-full text-slate-500 hover:bg-slate-100 hover:text-slate-800 transition shrink-0";

  return createPortal(
    <div
      className={`fixed inset-0 z-[10001] flex items-center justify-center bg-slate-900/70 backdrop-blur-sm ${big ? "" : "p-3 pb-[76px] md:p-6"}`}
      // React passes clicks in a portal on to the popup it was opened from, which would close that one too
      onMouseDown={(e) => e.stopPropagation()}
      onClick={(e) => { e.stopPropagation(); if (e.target === e.currentTarget) onClose(); }}
    >
      <div
        ref={panel}
        role="dialog"
        aria-modal="true"
        aria-label={recording.title || "Class recording"}
        className={`bg-white flex flex-col overflow-hidden ${big ? "w-full h-full" : "w-full max-w-5xl max-h-full rounded-3xl shadow-2xl"}`}
      >
        <div className="flex items-center gap-2 pl-4 pr-2 py-2 border-b border-slate-100">
          <Video size={18} className="text-[#1765a4] shrink-0" />
          <h3 className="flex-1 min-w-0 truncate text-sm font-bold text-slate-800">{recording.title || "Class recording"}</h3>
          {playerUrl && (
            <button type="button" onClick={toggleBig} className={iconButton} aria-label={big ? "Leave full screen" : "Full screen"} title={big ? "Leave full screen" : "Full screen"}>
              {big ? <Minimize2 size={18} /> : <Maximize2 size={18} />}
            </button>
          )}
          <button ref={closeButton} type="button" onClick={onClose} className={iconButton} aria-label="Close" title="Close">
            <X size={20} />
          </button>
        </div>

        {/* 16:9, and never taller than the screen on a phone held sideways */}
        <div className={`relative bg-black ${big ? "flex-1 min-h-0" : "w-full aspect-video max-h-[calc(100dvh-140px)]"}`}>
          {playerUrl && (
            <iframe
              src={playerUrl}
              title={recording.title || "Class recording"}
              className="absolute inset-0 w-full h-full border-0"
              allow="autoplay; fullscreen"
              allowFullScreen
            />
          )}
          {!playerUrl && (
            <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 p-4 text-center text-white">
              {failed ? (
                <>
                  <p role="alert" className="text-sm font-medium">This recording can't play here right now.</p>
                  <button type="button" onClick={openInDrive} className="inline-flex items-center gap-2 rounded-full bg-[#ed7f23] px-4 py-2 text-sm font-bold hover:bg-orange-600 transition">
                    <ExternalLink size={16} /> Open in Google Drive
                  </button>
                  {driveFailed && <p role="alert" className="text-xs">Could not open it. Please try again in a few minutes.</p>}
                </>
              ) : (
                <><Loader2 size={28} className="animate-spin" /><p className="text-sm">Opening the recording…</p></>
              )}
            </div>
          )}
        </div>
      </div>
    </div>,
    document.body
  );
};

export default RecordingPlayer;
