// Small pieces shared by the tracker, the builder and the Overview card
import { useEffect, useId, useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode, type RefObject } from "react";
import { createPortal } from "react-dom";
import { ArrowLeft, Check, Loader2, Search, X } from "lucide-react";
import { optimizeImage } from "../../utils/image";
import type { Person } from "./api";

export const buttonPrimary =
  "inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-full bg-brand-blue text-white text-sm font-bold shadow-md shadow-brand-blue/20 hover:bg-blue-700 transition active:scale-[0.98] disabled:opacity-50 disabled:pointer-events-none";
export const buttonSecondary =
  "inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-full bg-white text-gray-700 text-sm font-bold border border-gray-200 hover:border-brand-blue hover:text-brand-blue transition disabled:opacity-50 disabled:pointer-events-none";
export const buttonDanger =
  "inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-full bg-red-500 text-white text-sm font-bold hover:bg-red-600 transition active:scale-[0.98] disabled:opacity-50 disabled:pointer-events-none";
export const buttonSmall =
  "inline-flex items-center gap-1.5 px-3 sm:px-3.5 py-2 rounded-full bg-white text-gray-600 text-xs font-bold border border-gray-200 hover:border-brand-blue hover:text-brand-blue transition whitespace-nowrap disabled:opacity-50 disabled:pointer-events-none";
export const inputClass =
  "w-full px-4 py-2.5 bg-gray-50 border border-gray-200 rounded-xl text-base md:text-sm font-medium focus:outline-none focus:border-brand-blue focus:bg-white transition";
export const labelClass = "block text-xs font-bold text-gray-500 uppercase tracking-wider mb-1.5";

export const Spinner = ({ size = 18, className = "" }: { size?: number; className?: string }) => (
  <Loader2 size={size} className={`animate-spin ${className}`} />
);
export const Loading = () => (
  <div className="flex justify-center py-20"><Spinner size={36} className="text-brand-orange" /></div>
);

// ==========================================
// PROGRESS
// ==========================================
export const progressColor = (percent: number) => (percent === 100 ? "#22c55e" : "#1765a4");

export const ProgressRing = ({ percent, size = 64, stroke = 7, label = `${percent}%`, textClass = "text-xs" }: {
  percent: number; size?: number; stroke?: number; label?: ReactNode; textClass?: string;
}) => {
  const radius = (size - stroke) / 2;
  const around = radius * 2 * Math.PI;
  return (
    <div className="relative flex items-center justify-center shrink-0" style={{ width: size, height: size }} role="img" aria-label={`${percent}% done`}>
      <svg width={size} height={size} className="-rotate-90" aria-hidden="true">
        <circle cx={size / 2} cy={size / 2} r={radius} stroke="currentColor" strokeWidth={stroke} fill="transparent" className="text-slate-100" />
        {percent > 0 && (
          <circle
            cx={size / 2} cy={size / 2} r={radius} stroke={progressColor(percent)} strokeWidth={stroke} fill="transparent" strokeLinecap="round"
            strokeDasharray={around} strokeDashoffset={around * (1 - percent / 100)} style={{ transition: "stroke-dashoffset 0.7s ease-out" }}
          />
        )}
      </svg>
      <span className={`absolute font-black text-slate-700 tabular-nums ${textClass}`}>{label}</span>
    </div>
  );
};

export const ProgressBar = ({ percent, className = "h-2" }: { percent: number; className?: string }) => (
  <div className={`w-full bg-gray-100 rounded-full overflow-hidden ${className}`} role="img" aria-label={`${percent}% done`}>
    <div className="h-full rounded-full transition-[width] duration-700 ease-out" style={{ width: `${percent}%`, backgroundColor: progressColor(percent) }} />
  </div>
);

// ==========================================
// PEOPLE, SEARCH, CHIPS
// ==========================================
export const Avatar = ({ person, size = 32 }: { person: Person; size?: number }) => (
  <span aria-hidden="true" className="rounded-full bg-[#e8f0f6] text-brand-blue flex items-center justify-center font-bold overflow-hidden shrink-0" style={{ width: size, height: size, fontSize: size * 0.42 }}>
    {person.photo
      ? <img src={optimizeImage(person.photo)} alt="" className="w-full h-full object-cover" referrerPolicy="no-referrer" />
      : (person.name || person.username || "?").charAt(0).toUpperCase()}
  </span>
);

export const SearchBox = ({ value, onChange, placeholder = "Search topics", className = "", autoFocus = false }: {
  value: string; onChange: (value: string) => void; placeholder?: string; className?: string; autoFocus?: boolean;
}) => (
  <div className={`relative ${className}`}>
    <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 text-gray-400 pointer-events-none" size={16} />
    <input
      type="text" enterKeyHint="search" value={value} autoFocus={autoFocus} placeholder={placeholder} aria-label={placeholder}
      onChange={(e) => onChange(e.target.value)} className={`${inputClass} pl-10! pr-10!`}
    />
    {value && (
      <button type="button" onClick={() => onChange("")} aria-label="Clear search" className="absolute right-1.5 top-1/2 -translate-y-1/2 p-2 text-gray-400 hover:text-red-500"><X size={16} /></button>
    )}
  </div>
);

export const Chip = ({ active, onClick, children }: { active: boolean; onClick: () => void; children: ReactNode }) => (
  <button
    type="button" onClick={onClick} aria-pressed={active}
    className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full text-xs font-bold whitespace-nowrap border transition shrink-0 ${
      active ? "bg-slate-900 border-slate-900 text-white" : "bg-white border-gray-200 text-gray-600 hover:border-slate-400"}`}
  >
    {children}
  </button>
);

export const CheckMark = ({ on, part = false }: { on: boolean; part?: boolean }) => (
  <span className={`w-5 h-5 rounded-md border-2 flex items-center justify-center shrink-0 transition ${on || part ? "bg-brand-blue border-brand-blue text-white" : "bg-white border-gray-300"}`}>
    {on ? <Check size={13} strokeWidth={4} /> : part ? <span className="w-2 h-0.5 bg-white rounded-full" /> : null}
  </span>
);

// ==========================================
// DROP-DOWN MENU
// ==========================================
export interface MenuItem { label: string; hint?: string; icon: ReactNode; onClick: () => void; danger?: boolean }

export const Menu = ({ label, icon, items, className = buttonSmall, title }: {
  label?: ReactNode; icon: ReactNode; items: (MenuItem | false | null | undefined)[]; className?: string; title?: string;
}) => {
  const [open, setOpen] = useState(false);
  const [alignRight, setAlignRight] = useState(true);
  const box = useRef<HTMLDivElement>(null);
  const shown = items.filter(Boolean) as MenuItem[];

  useEffect(() => {
    if (!open) return;
    const close = (e: Event) => { if (!box.current?.contains(e.target as Node)) setOpen(false); };
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") setOpen(false); };
    document.addEventListener("pointerdown", close);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", close);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  if (!shown.length) return null;
  return (
    <div ref={box} className="relative shrink-0">
      <button
        type="button" title={title} aria-label={title} aria-haspopup="menu" aria-expanded={open} className={className}
        onClick={() => {
          const at = box.current?.getBoundingClientRect();
          // Opens towards the side with room, so it never runs off a phone screen
          if (at) setAlignRight(at.right > 260);
          setOpen(!open);
        }}
      >
        {icon}{label}
      </button>
      {open && (
        <div role="menu" className={`absolute top-full mt-2 z-50 w-60 bg-white rounded-2xl border border-gray-100 shadow-xl p-1.5 ${alignRight ? "right-0" : "left-0"}`}>
          {shown.map((item) => (
            <button
              key={item.label} type="button" role="menuitem"
              onClick={() => { setOpen(false); item.onClick(); }}
              className={`w-full flex items-start gap-3 px-3 py-2.5 rounded-xl text-left text-sm font-bold transition [&>svg]:w-4 [&>svg]:h-4 [&>svg]:mt-0.5 [&>svg]:shrink-0 ${
                item.danger ? "text-red-500 hover:bg-red-50" : "text-gray-700 hover:bg-gray-50 [&>svg]:text-gray-400"}`}
            >
              {item.icon}
              <span className="min-w-0">
                {item.label}
                {item.hint && <span className="block text-[11px] font-medium text-gray-400 leading-snug">{item.hint}</span>}
              </span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
};

// ==========================================
// DIALOGS (in front of everything, also of the phone's bottom bar)
// ==========================================
const WIDTHS = { sm: "max-w-md", md: "max-w-xl", lg: "max-w-3xl" };

export const Dialog = ({ title, subtitle, icon, onClose, onBack, children, footer, busy = false, size = "md", tall = false }: {
  title: ReactNode; subtitle?: ReactNode; icon?: ReactNode; onClose: () => void; onBack?: () => void; children: ReactNode;
  footer?: ReactNode; busy?: boolean; size?: keyof typeof WIDTHS; tall?: boolean;
}) => {
  const titleId = useId();
  const panel = useRef<HTMLDivElement>(null);
  const close = useRef(onClose);
  close.current = busy ? () => {} : onClose;

  useEffect(() => {
    const before = document.activeElement as HTMLElement | null;
    if (!panel.current?.contains(document.activeElement)) panel.current?.focus();
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") close.current(); };
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("keydown", onKey);
      // Back to where the person was, unless closing opened something to type in
      if (document.activeElement === document.body) before?.focus?.();
    };
  }, []);

  return createPortal(
    <div
      className="fixed inset-0 z-10000 flex items-end sm:items-center justify-center bg-slate-900/60 backdrop-blur-sm sm:p-4 font-body"
      onMouseDown={(e) => { if (e.target === e.currentTarget) close.current(); }}
    >
      <div
        ref={panel} role="dialog" aria-modal="true" aria-labelledby={titleId} tabIndex={-1}
        className={`bg-white w-full ${WIDTHS[size]} ${tall ? "h-[92dvh] sm:h-[min(44rem,90dvh)]" : ""} max-h-[92dvh] rounded-t-3xl sm:rounded-3xl shadow-2xl flex flex-col outline-none overflow-hidden`}
      >
        <div className="flex items-center gap-3 px-5 sm:px-6 py-4 border-b border-gray-100 shrink-0">
          {onBack ? (
            <button type="button" onClick={onBack} disabled={busy} aria-label="Back" className="w-9 h-9 -ml-1 rounded-full flex items-center justify-center text-gray-500 hover:bg-gray-100 shrink-0"><ArrowLeft size={18} /></button>
          ) : icon && (
            <span className="w-10 h-10 rounded-full bg-orange-50 text-brand-orange flex items-center justify-center shrink-0 [&>svg]:w-5 [&>svg]:h-5">{icon}</span>
          )}
          <div className="min-w-0 flex-1">
            <h3 id={titleId} className="text-lg font-display font-bold text-gray-900 leading-tight wrap-break-word">{title}</h3>
            {subtitle && <p className="text-xs text-gray-500 mt-0.5">{subtitle}</p>}
          </div>
          <button type="button" onClick={onClose} disabled={busy} aria-label="Close" className="w-9 h-9 -mr-1 rounded-full flex items-center justify-center text-gray-400 hover:bg-gray-100 hover:text-gray-700 shrink-0"><X size={18} /></button>
        </div>
        <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain px-5 sm:px-6 py-5">{children}</div>
        {footer && <div className="flex flex-wrap justify-end gap-2 px-5 sm:px-6 pt-4 pb-[max(1rem,env(safe-area-inset-bottom))] border-t border-gray-100 shrink-0">{footer}</div>}
      </div>
    </div>,
    document.body,
  );
};

// ==========================================
// A LIST UNDER A BUTTON (on phones it comes up from the bottom)
// ==========================================
interface PopoverProps { title: string; subtitle?: string; anchor: RefObject<HTMLElement | null>; onClose: () => void; footer?: ReactNode; children: ReactNode }

export const Popover = (props: PopoverProps) => {
  const [phone] = useState(() => window.innerWidth < 640 || window.innerHeight < 480);
  if (!phone) return <Dropdown {...props} />;
  const { title, subtitle, onClose, footer, children } = props;
  return <Dialog title={title} subtitle={subtitle} size="sm" onClose={onClose} footer={footer}><div className="-mx-2.5 -my-2">{children}</div></Dialog>;
};

const DROPDOWN_WIDTH = 320;

const Dropdown = ({ title, anchor, onClose, footer, children }: PopoverProps) => {
  const panel = useRef<HTMLDivElement>(null);
  const [place, setPlace] = useState<CSSProperties>({ opacity: 0 });
  const close = useRef(onClose);
  close.current = onClose;

  // Stays with its button, on the side that has room
  useLayoutEffect(() => {
    const update = () => {
      const button = anchor.current?.getBoundingClientRect();
      if (!button) return;
      const below = window.innerHeight - button.bottom - 20;
      const above = button.top - 20;
      const up = below < 320 && above > below;
      setPlace({
        left: Math.max(12, Math.min(button.left + button.right < window.innerWidth ? button.left : button.right - DROPDOWN_WIDTH, window.innerWidth - DROPDOWN_WIDTH - 12)),
        ...(up ? { bottom: window.innerHeight - button.top + 8 } : { top: button.bottom + 8 }),
        maxHeight: Math.min(480, up ? above : below),
      });
    };
    update();
    window.addEventListener("resize", update);
    window.addEventListener("scroll", update, true);
    return () => {
      window.removeEventListener("resize", update);
      window.removeEventListener("scroll", update, true);
    };
  }, []);

  useEffect(() => {
    const before = document.activeElement as HTMLElement | null;
    panel.current?.focus({ preventScroll: true });
    const onPointer = (e: PointerEvent) => {
      const at = e.target as Node;
      if (!panel.current?.contains(at) && !anchor.current?.contains(at)) close.current();
    };
    // Closes this list only, not the dialog under it
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      e.stopImmediatePropagation();
      close.current();
    };
    document.addEventListener("pointerdown", onPointer);
    document.addEventListener("keydown", onKey, true);
    return () => {
      document.removeEventListener("pointerdown", onPointer);
      document.removeEventListener("keydown", onKey, true);
      if (!document.activeElement || document.activeElement === document.body) before?.focus?.({ preventScroll: true });
    };
  }, []);

  return createPortal(
    <div
      ref={panel} role="dialog" aria-label={title} tabIndex={-1} style={{ width: DROPDOWN_WIDTH, ...place }}
      className="fixed z-10000 flex flex-col bg-white rounded-3xl border border-gray-100 shadow-2xl outline-none overflow-hidden font-body animate-pop"
    >
      <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain p-2">{children}</div>
      {footer && <div className="shrink-0 p-3 border-t border-gray-100">{footer}</div>}
    </div>,
    document.body,
  );
};

export const ConfirmDialog = ({ title, text, action, icon, danger = false, onConfirm, onClose }: {
  title: string; text: ReactNode; action: string; icon?: ReactNode; danger?: boolean; onConfirm: () => Promise<unknown>; onClose: () => void;
}) => {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const confirm = async () => {
    setBusy(true);
    setError("");
    try {
      await onConfirm();
      onClose();
    } catch (err) {
      setError((err as Error).message);
      setBusy(false);
    }
  };
  return (
    <Dialog
      title={title} icon={icon} size="sm" onClose={onClose} busy={busy}
      footer={<>
        <button type="button" onClick={onClose} disabled={busy} className={buttonSecondary}>Cancel</button>
        <button type="button" onClick={confirm} disabled={busy} className={danger ? buttonDanger : buttonPrimary}>{busy && <Spinner />}{action}</button>
      </>}
    >
      <div className="text-sm text-gray-600 leading-relaxed">{text}</div>
      {error && <ErrorText>{error}</ErrorText>}
    </Dialog>
  );
};

export const NameDialog = ({ title, label, value: start = "", action = "Save", icon, onSave, onClose }: {
  title: string; label: string; value?: string; action?: string; icon?: ReactNode; onSave: (name: string) => Promise<unknown>; onClose: () => void;
}) => {
  const [value, setValue] = useState(start);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const save = async () => {
    if (!value.trim() || busy) return;
    setBusy(true);
    setError("");
    try {
      await onSave(value.trim());
      onClose();
    } catch (err) {
      setError((err as Error).message);
      setBusy(false);
    }
  };
  return (
    <Dialog
      title={title} icon={icon} size="sm" onClose={onClose} busy={busy}
      footer={<>
        <button type="button" onClick={onClose} disabled={busy} className={buttonSecondary}>Cancel</button>
        <button type="button" onClick={save} disabled={busy || !value.trim()} className={buttonPrimary}>{busy && <Spinner />}{action}</button>
      </>}
    >
      <label>
        <span className={labelClass}>{label}</span>
        <input autoFocus value={value} maxLength={100} onChange={(e) => setValue(e.target.value)} onKeyDown={(e) => e.key === "Enter" && save()} className={inputClass} />
      </label>
      {error && <ErrorText>{error}</ErrorText>}
    </Dialog>
  );
};

export const ErrorText = ({ children }: { children: ReactNode }) => (
  <p role="alert" className="mt-3 text-sm font-medium text-red-600 bg-red-50 border border-red-100 rounded-xl px-4 py-2.5">{children}</p>
);

// A question at the bottom of the screen that can be ignored, e.g. "Mark the 6 topics inside too?"
export const Offer = ({ text, action, onYes, onClose }: { text: ReactNode; action: string; onYes: () => void; onClose: () => void }) => {
  const close = useRef(onClose);
  close.current = onClose;
  useEffect(() => {
    const timer = setTimeout(() => close.current(), 9000);
    return () => clearTimeout(timer);
  }, []);
  return createPortal(
    <div role="status" className="fixed bottom-20 rail:bottom-6 md:bottom-8 inset-x-0 rail:right-18 z-1001 flex justify-center px-4 pointer-events-none font-body">
      <div className="pointer-events-auto flex items-center gap-3 bg-slate-900 text-white rounded-2xl shadow-2xl pl-4 pr-2 py-2 max-w-lg">
        <span className="text-sm font-medium">{text}</span>
        <button type="button" onClick={() => { onYes(); onClose(); }} className="px-4 py-2 rounded-xl bg-white text-slate-900 text-sm font-bold hover:bg-blue-50 transition shrink-0">{action}</button>
        <button type="button" onClick={onClose} aria-label="No, thanks" className="w-9 h-9 flex items-center justify-center text-slate-400 hover:text-white shrink-0"><X size={16} /></button>
      </div>
    </div>,
    document.body,
  );
};
