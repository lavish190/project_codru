import React, { lazy, Suspense } from "react";
import type { RichTextEditorProps } from "./RichTextEditor";

// The editor (Tiptap + ProseMirror) is large. Loading it on its own keeps it out of
// the first download, so the feed, sign-in and booking pages open faster on phones.
const loadEditor = () => import("./RichTextEditor");
const RichTextEditor = lazy(loadEditor);

// Fetch it in the background once the page is idle, so it is ready before anyone types.
if (typeof window !== "undefined") {
  const warm = () => { loadEditor().catch(() => {}); };
  const w = window as any;
  if (w.requestIdleCallback) w.requestIdleCallback(warm, { timeout: 3000 });
  else setTimeout(warm, 1500);
}

const EditorPlaceholder = ({ placeholder = "What's on your mind?", className = "" }: RichTextEditorProps) => (
  <div className="flex-1 flex flex-col h-full w-full min-h-0 relative">
    <div className={`w-full p-4 text-slate-400 ${className}`}>{placeholder}</div>
  </div>
);

const LazyRichTextEditor: React.FC<RichTextEditorProps> = (props) => (
  <Suspense fallback={<EditorPlaceholder {...props} />}>
    <RichTextEditor {...props} />
  </Suspense>
);

export default LazyRichTextEditor;
