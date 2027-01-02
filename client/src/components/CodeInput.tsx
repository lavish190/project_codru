import { useState } from "react";

const LENGTH = 6;

interface Props {
  value: string;
  onChange: (code: string) => void;
  onComplete: (code: string) => void;
  disabled?: boolean;
}

// Six boxes for an emailed code. It is one real input lying over the drawn boxes, so pasting,
// deleting and the phone's "fill in the code" all work by themselves.
const CodeInput = ({ value, onChange, onComplete, disabled = false }: Props) => {
  const [focused, setFocused] = useState(false);
  const at = Math.min(value.length, LENGTH - 1);

  return (
    <div className="relative mx-auto w-full max-w-[21rem]">
      <div aria-hidden className="flex justify-center gap-2 sm:gap-3">
        {Array.from({ length: LENGTH }, (_, i) => (
          <span
            key={i}
            className={`flex h-12 min-w-0 flex-1 items-center justify-center rounded-xl border-2 text-2xl font-black text-[#1765a4] transition-colors sm:h-14 ${
              focused && i === at ? "border-[#1765a4] bg-blue-50" : "border-slate-200 bg-slate-50"
            }`}
          >
            {value[i] || ""}
          </span>
        ))}
      </div>
      <input
        type="text" inputMode="numeric" autoComplete="one-time-code" aria-label="6-digit code" autoFocus
        value={value} readOnly={disabled}
        onFocus={() => setFocused(true)} onBlur={() => setFocused(false)}
        onChange={(e) => {
          const code = e.target.value.replace(/\D/g, "").slice(0, LENGTH);
          onChange(code);
          if (code.length === LENGTH && code !== value) onComplete(code);
        }}
        className="absolute inset-0 h-full w-full cursor-pointer bg-transparent text-base text-transparent caret-transparent opacity-0 outline-none"
      />
    </div>
  );
};

export default CodeInput;
