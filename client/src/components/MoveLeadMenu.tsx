import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { ArrowRightLeft, CalendarCheck, History, PartyPopper, PhoneCall, Sparkles, UserX, type LucideIcon } from "lucide-react";

const LOOKS: Record<string, { icon: LucideIcon; text: string; badge: string; hover: string }> = {
  New: { icon: Sparkles, text: "text-slate-700", badge: "bg-slate-100 text-slate-500", hover: "hover:bg-slate-100 focus-visible:bg-slate-100" },
  Contacted: { icon: PhoneCall, text: "text-slate-700", badge: "bg-slate-100 text-slate-500", hover: "hover:bg-slate-100 focus-visible:bg-slate-100" },
  "Follow-up": { icon: History, text: "text-slate-700", badge: "bg-orange-100 text-brand-orange", hover: "hover:bg-orange-50 focus-visible:bg-orange-50" },
  "Trial Scheduled": { icon: CalendarCheck, text: "text-slate-700", badge: "bg-blue-100 text-brand-blue", hover: "hover:bg-blue-50 focus-visible:bg-blue-50" },
  Converted: { icon: PartyPopper, text: "text-slate-700", badge: "bg-green-100 text-green-600", hover: "hover:bg-green-50 focus-visible:bg-green-50" },
  Lost: { icon: UserX, text: "text-rose-600", badge: "bg-rose-100 text-rose-600", hover: "hover:bg-rose-600 hover:text-white focus-visible:bg-rose-600 focus-visible:text-white" },
};

const GAP = 6;
const OPEN_MS = 120; // passing over the button doesn't open it
const CLOSE_MS = 250; // time to get from the button to the menu

/** "Move" on a lead: the other stages in a small menu beside it. Opens on hover, or with a tap. */
const MoveLeadMenu = ({ stage, stages, onMove, className = "" }: { stage: string; stages: string[]; onMove: (stage: string) => void; className?: string }) => {
  const [open, setOpen] = useState(false);
  const [place, setPlace] = useState<{ left: number; top: number } | null>(null);
  const button = useRef<HTMLButtonElement>(null);
  const menu = useRef<HTMLDivElement>(null);
  const timer = useRef(0);

  const close = () => { clearTimeout(timer.current); setOpen(false); setPlace(null); };
  const later = (then: () => void, ms: number) => { clearTimeout(timer.current); timer.current = window.setTimeout(then, ms); };
  useEffect(() => () => clearTimeout(timer.current), []);

  // To the right of the button; to its left where there is no room, and never off the screen
  useLayoutEffect(() => {
    if (!open || !button.current || !menu.current) return;
    const at = button.current.getBoundingClientRect();
    const { offsetWidth: width, offsetHeight: height } = menu.current;
    const right = at.right + GAP;
    const left = right + width <= window.innerWidth - 8 ? right : Math.max(8, at.left - GAP - width);
    setPlace({ left, top: Math.max(8, Math.min(at.bottom - height, window.innerHeight - height - 8)) });
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const outside = (e: Event) => {
      if (!menu.current?.contains(e.target as Node) && !button.current?.contains(e.target as Node)) close();
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") { close(); button.current?.focus(); return; }
      if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return;
      e.preventDefault();
      const items = [...(menu.current?.querySelectorAll("button") || [])];
      const now = items.indexOf(document.activeElement as HTMLButtonElement);
      const next = e.key === "ArrowDown" ? now + 1 : now < 0 ? items.length - 1 : now - 1 + items.length;
      items[next % items.length]?.focus();
    };
    document.addEventListener("pointerdown", outside, true);
    document.addEventListener("scroll", outside, true);
    document.addEventListener("dragstart", close, true);
    document.addEventListener("keydown", onKey);
    window.addEventListener("resize", close);
    return () => {
      document.removeEventListener("pointerdown", outside, true);
      document.removeEventListener("scroll", outside, true);
      document.removeEventListener("dragstart", close, true);
      document.removeEventListener("keydown", onKey);
      window.removeEventListener("resize", close);
    };
  }, [open]);

  const hover = {
    onPointerEnter: (e: React.PointerEvent) => { if (e.pointerType === "mouse" && !e.buttons) later(() => setOpen(true), open ? 0 : OPEN_MS); },
    onPointerLeave: (e: React.PointerEvent) => { if (e.pointerType === "mouse") later(close, CLOSE_MS); },
  };

  return (
    <>
      <button
        ref={button} type="button" {...hover}
        onClick={(e) => { e.stopPropagation(); clearTimeout(timer.current); setOpen(true); }}
        aria-haspopup="menu" aria-expanded={open}
        className={`flex items-center gap-1 rounded-lg border font-bold transition-colors ${open ? "bg-brand-blue border-brand-blue text-white" : "bg-white border-gray-200 text-brand-blue hover:border-brand-blue"} ${className || "px-2 py-1 text-[11px]"}`}
      >
        <ArrowRightLeft size={12} /> Move
      </button>
      {open && createPortal(
        <div
          ref={menu} role="menu" aria-label="Move to" {...hover}
          style={place || { left: 0, top: 0, visibility: "hidden" }}
          className="fixed z-20500 w-48 p-1.5 bg-white rounded-2xl border border-gray-200 shadow-2xl transition-none animate-in fade-in duration-150"
        >
          <p className="px-2.5 pt-1 pb-1.5 text-[10px] font-bold uppercase tracking-widest text-gray-400">Move to</p>
          {stages.filter((s) => s !== stage).map((s) => {
            const look = LOOKS[s] || LOOKS.New;
            return (
              <button
                key={s} type="button" role="menuitem"
                onClick={(e) => { e.stopPropagation(); close(); onMove(s); }}
                className={`group/item w-full flex items-center gap-2.5 px-2 py-2 rounded-xl text-sm font-bold text-left outline-none transition-colors ${look.text} ${look.hover}`}
              >
                <span className={`w-7 h-7 rounded-lg flex items-center justify-center shrink-0 ${look.badge}`}><look.icon size={15} /></span>
                {s}
              </button>
            );
          })}
        </div>,
        document.body
      )}
    </>
  );
};

export default MoveLeadMenu;
