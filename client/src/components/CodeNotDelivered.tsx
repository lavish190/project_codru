import { useEffect, useState } from "react";
import { MailWarning } from "lucide-react";

// Shown where people wait for an email code. A wrong address usually comes back to us
// within seconds, so this asks the server a few times and then speaks up.
const ASK_AT = [3, 6, 10, 15, 25, 40, 60]; // seconds after the code was sent

interface Props {
  email: string;
  sending?: boolean; // a new code is on its way: start over
  onEdit?: () => void;
}

const CodeNotDelivered = ({ email, sending = false, onEdit }: Props) => {
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    setFailed(false);
    if (!email || sending) return;
    let over = false;
    const timers = ASK_AT.map((s) =>
      window.setTimeout(async () => {
        if (over) return;
        try {
          const res = await fetch(`${import.meta.env.VITE_API}code-delivery`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ email }),
          });
          const data = await res.json();
          if (!over && data.undelivered) {
            over = true;
            setFailed(true);
          }
        } catch { /* they can still type the code */ }
      }, s * 1000)
    );
    return () => {
      over = true;
      timers.forEach(window.clearTimeout);
    };
  }, [email, sending]);

  if (!failed) return null;
  return (
    <div role="alert" className="w-full max-w-sm mb-6 p-3 flex items-start gap-3 text-left text-sm bg-red-50 border border-red-100 text-red-700 rounded-xl">
      <MailWarning size={20} className="shrink-0 mt-0.5" />
      <div className="min-w-0">
        <p>We couldn't deliver the code to <b className="break-words">{email}</b>. Please check the spelling or use another email.</p>
        {onEdit && (
          <button type="button" onClick={onEdit} className="mt-1 font-bold underline">Change email</button>
        )}
      </div>
    </div>
  );
};

export default CodeNotDelivered;
