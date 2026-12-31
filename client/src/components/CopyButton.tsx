import { useRef, useState } from "react";
import { Check, Copy } from "lucide-react";

const copyText = async (text: string) => {
  try {
    await navigator.clipboard.writeText(text);
  } catch {
    // Older browsers: copy through a hidden text box
    const box = document.createElement("textarea");
    box.value = text;
    document.body.appendChild(box);
    box.select();
    document.execCommand("copy");
    box.remove();
  }
};

/** Small copy icon beside a name, phone or email; shows a tick once copied */
const CopyButton = ({ text, label, className = "", onBlue = false }: { text?: string; label: string; className?: string; onBlue?: boolean }) => {
  const [copied, setCopied] = useState(false);
  const timer = useRef(0);
  if (!text) return null;

  const copy = async (e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    await copyText(text);
    setCopied(true);
    clearTimeout(timer.current);
    timer.current = window.setTimeout(() => setCopied(false), 1500);
  };

  const color = onBlue ? (copied ? "text-white" : "text-white/70 hover:text-white hover:bg-white/20")
    : copied ? "text-emerald-600" : "text-gray-400 hover:text-brand-blue hover:bg-blue-50";
  const name = copied ? "Copied" : `Copy ${label}`;
  return (
    <button type="button" onClick={copy} title={name} aria-label={name}
      className={`p-1.5 -my-1 rounded-md shrink-0 transition-colors ${color} ${className}`}>
      {copied ? <Check size={13} strokeWidth={3} /> : <Copy size={13} />}
    </button>
  );
};

export default CopyButton;
