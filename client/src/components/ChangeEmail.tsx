import { useEffect, useState } from "react";
import { Loader2 } from "lucide-react";
import { Button, TextField } from "@mui/material";
import EmailCodeStep from "./EmailCodeStep";

const NO_INTERNET = "No internet. Please try again.";

const post = async (path: string, body: object): Promise<{ ok: boolean; data: any }> => {
  try {
    const res = await fetch(`${import.meta.env.VITE_API}change-email/${path}`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${localStorage.getItem("jwtoken")}` },
      body: JSON.stringify(body),
    });
    const data = await res.json().catch(() => ({}));
    return { ok: res.ok, data: res.ok ? data : { ...data, error: data.error || "Something went wrong. Please try again." } };
  } catch {
    return { ok: false, data: { error: NO_INTERNET } };
  }
};

// Settings > Account. First a password (or a code to the email they have now), then a code to
// the new email. Server: router/changeEmail.js
const ChangeEmail = ({ onDone }: { onDone: (message: string) => void }) => {
  const [current, setCurrent] = useState("");
  const [step, setStep] = useState<"closed" | "form" | "ownerCode" | "newCode">("closed");
  const [newEmail, setNewEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    fetch(`${import.meta.env.VITE_API}get-user-details`, { headers: { Authorization: `Bearer ${localStorage.getItem("jwtoken")}` } })
      .then((res) => (res.ok ? res.json() : null))
      .then((user) => { if (user?.email) setCurrent(user.email); })
      .catch(() => { /* the card works without it */ });
  }, []);

  const close = () => { setStep("closed"); setNewEmail(""); setPassword(""); setError(""); };
  const backToForm = (problem = "") => { setStep("form"); setError(problem); };
  const email = newEmail.toLowerCase().trim();

  const go = async (path: string, body: object, next: "ownerCode" | "newCode") => {
    setBusy(true);
    setError("");
    const { ok, data } = await post(path, body);
    setBusy(false);
    if (!ok) return setError(data.error);
    setPassword("");
    setStep(next);
  };

  return (
    <div className="bg-white p-6 rounded-2xl border border-gray-100 shadow-sm mb-5">
      <div className="flex items-center justify-between gap-4">
        <div className="min-w-0">
          <h4 className="font-bold text-gray-800">Email</h4>
          <p className="text-sm text-gray-500 font-body mt-1 break-words">{current || "The email you sign in with."}</p>
        </div>
        {step === "closed" && (
          <button type="button" onClick={() => setStep("form")} className="shrink-0 bg-blue-50 text-brand-blue px-6 py-2.5 rounded-xl font-bold hover:bg-brand-blue hover:text-white transition-all">
            Change email
          </button>
        )}
      </div>

      {step === "form" && (
        <form onSubmit={(e) => { e.preventDefault(); go("start", { newEmail: email, password }, "newCode"); }} className="mt-5 flex flex-col gap-5">
          <TextField label="New email" type="email" value={newEmail} onChange={(e) => setNewEmail(e.target.value)} autoComplete="email" fullWidth required autoFocus />
          <TextField label="Your password" type="password" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="current-password" fullWidth />
          {error && <p role="alert" className="text-sm font-bold text-red-600 -mt-2">{error}</p>}
          <div className="flex flex-wrap justify-end items-center gap-3">
            <button type="button" disabled={busy || !email} onClick={() => go("owner-code", { newEmail: email }, "ownerCode")} className="mr-auto text-left text-sm font-bold text-brand-blue hover:underline disabled:text-gray-400 disabled:no-underline">
              No password? Use a code instead
            </button>
            <button type="button" onClick={close} className="px-4 py-2 rounded-xl text-sm font-bold text-gray-500 hover:bg-gray-100 transition">Cancel</button>
            <Button type="submit" variant="contained" disabled={busy || !email || !password} sx={{ backgroundColor: "#1765a4", borderRadius: "10px", textTransform: "none", fontWeight: "bold", paddingX: 4 }}>
              {busy ? <Loader2 className="w-5 h-5 animate-spin" /> : "Continue"}
            </Button>
          </div>
        </form>
      )}

      {step === "ownerCode" && (
        <div className="mt-6 text-center">
          <p className="mb-5 text-sm text-gray-600">First, enter the code we sent to your current email, <b className="break-words">{current}</b>.</p>
          <EmailCodeStep
            key="owner" email={current}
            hint="Can't open this email any more? Ask us, we can change it for you."
            onCode={async (ownerCode) => {
              const { ok, data } = await post("start", { newEmail: email, ownerCode });
              if (!ok) return data.error;
              setStep("newCode");
            }}
            onResend={async () => { const { ok, data } = await post("owner-code", { newEmail: email }); if (!ok) return data.error; }}
          />
          <button type="button" onClick={() => backToForm()} className="mt-4 text-sm font-bold text-gray-500 hover:text-gray-700">Back</button>
        </div>
      )}

      {step === "newCode" && (
        <div className="mt-6 text-center">
          <p className="mb-5 text-sm text-gray-600">Enter the code we sent to your new email, <b className="break-words">{email}</b>.</p>
          <EmailCodeStep
            key="new" email={email} onChangeEmail={() => backToForm()}
            onCode={async (code) => {
              const { ok, data } = await post("confirm", { newEmail: email, code });
              if (!ok) return data.error;
              setCurrent(data.email);
              close();
              onDone(`Your email is now ${data.email}. Use it the next time you sign in.`);
            }}
            onResend={async () => {
              const { ok, data } = await post("resend", { newEmail: email });
              if (ok) return;
              if (data.startAgain) return backToForm(data.error);
              return data.error;
            }}
          />
          <button type="button" onClick={close} className="mt-4 text-sm font-bold text-gray-500 hover:text-gray-700">Cancel</button>
        </div>
      )}
    </div>
  );
};

export default ChangeEmail;
