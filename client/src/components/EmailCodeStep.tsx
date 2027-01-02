import { useEffect, useState } from "react";
import { Loader2 } from "lucide-react";
import CodeInput from "./CodeInput";
import CodeNotDelivered from "./CodeNotDelivered";

const WAIT = 30; // seconds before "Send again" can be pressed

interface Props {
  email: string;
  /** Checks the code; gives back what to tell the person, or nothing when it was right */
  onCode: (code: string) => Promise<string | void>;
  /** Sends the code again; gives back what went wrong, or nothing */
  onResend: () => Promise<string | void>;
  onChangeEmail?: () => void;
  hint?: string;
}

/** Waiting for an emailed code: the boxes, "Send again", and what to do when no email comes */
const EmailCodeStep = ({ email, onCode, onResend, onChangeEmail, hint = "If your inbox is full, use another email." }: Props) => {
  const [code, setCode] = useState("");
  const [error, setError] = useState("");
  const [checking, setChecking] = useState(false);
  const [sending, setSending] = useState(false);
  const [sentAgain, setSentAgain] = useState(false);
  const [wait, setWait] = useState(WAIT);

  useEffect(() => {
    if (wait <= 0) return;
    const timer = window.setTimeout(() => setWait((s) => s - 1), 1000);
    return () => window.clearTimeout(timer);
  }, [wait]);

  const check = async (full: string) => {
    setChecking(true);
    setError("");
    const problem = await onCode(full);
    setChecking(false);
    if (problem) {
      setCode("");
      setError(problem);
    }
  };

  const resend = async () => {
    setSending(true);
    setError("");
    const problem = await onResend();
    setSending(false);
    if (problem) return setError(problem);
    setCode("");
    setSentAgain(true);
    setWait(WAIT);
  };

  return (
    <div className="flex w-full flex-col items-center">
      <CodeNotDelivered email={email} sending={sending} onEdit={onChangeEmail} />
      <CodeInput value={code} onChange={setCode} onComplete={check} disabled={checking} />

      <div aria-live="polite" className="mt-3 min-h-6 text-sm">
        {checking ? (
          <span className="inline-flex items-center gap-2 text-gray-500"><Loader2 size={16} className="animate-spin" /> Checking the code</span>
        ) : error ? (
          <span role="alert" className="font-bold text-red-600">{error}</span>
        ) : sentAgain && wait > 0 ? (
          <span className="font-bold text-emerald-600">We sent the code again.</span>
        ) : null}
      </div>

      <p className="mt-2 text-sm text-gray-500">The code works for 15 minutes. No email? Look in your spam folder. {hint}</p>
      <div className="mt-3 flex flex-wrap items-center justify-center gap-x-6 gap-y-2 text-sm font-bold">
        <button type="button" onClick={resend} disabled={wait > 0 || sending || checking} className="min-h-9 text-[#1765a4] hover:underline disabled:text-gray-400 disabled:no-underline">
          {sending ? "Sending..." : wait > 0 ? `Send again in ${wait}s` : "Send the code again"}
        </button>
        {onChangeEmail && (
          <button type="button" onClick={onChangeEmail} disabled={checking} className="min-h-9 text-[#1765a4] hover:underline">Change email</button>
        )}
      </div>
    </div>
  );
};

export default EmailCodeStep;
