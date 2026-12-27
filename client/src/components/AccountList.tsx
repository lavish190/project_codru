import { useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { ArrowLeft, Loader2, Lock, LogOut, User, UserPlus } from "lucide-react";
import { optimizeImage } from "../utils/image";
import { ACCOUNTS_CHANGED, SavedAccount, activeId, openAccount, savedAccounts, signOutAccount, signOutAll } from "../utils/accounts";

// The people signed in on this device. Used in the profile menu and on the sign-in page.
export const useAccounts = () => {
  const [accounts, setAccounts] = useState(savedAccounts);
  useEffect(() => {
    const read = () => setAccounts(savedAccounts());
    window.addEventListener(ACCOUNTS_CHANGED, read);
    window.addEventListener("storage", read);
    return () => {
      window.removeEventListener(ACCOUNTS_CHANGED, read);
      window.removeEventListener("storage", read);
    };
  }, []);
  return accounts;
};

const Face = ({ account, big }: { account: SavedAccount; big?: boolean }) => (
  <span className={`${big ? "w-16 h-16" : "w-10 h-10"} rounded-full overflow-hidden bg-orange-50 text-brand-orange flex items-center justify-center shrink-0`}>
    {account.photo
      ? <img src={optimizeImage(account.photo)} alt="" className="w-full h-full object-cover" />
      : <User className={big ? "w-7 h-7" : "w-5 h-5"} />}
  </span>
);

const PinStep = ({ account, first, onPin, onBack }: { account: SavedAccount; first?: string; onPin: (pin: string) => Promise<string | undefined>; onBack: () => void }) => {
  const [pin, setPin] = useState("");
  const [error, setError] = useState(first || "");
  const [busy, setBusy] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => { input.current?.focus(); }, [busy]);

  const type = async (value: string) => {
    const digits = value.replace(/\D/g, "").slice(0, 4);
    setPin(digits);
    setError("");
    if (digits.length < 4) return;
    setBusy(true);
    const problem = await onPin(digits);
    if (problem === undefined) return; // the app is opening
    setError(problem);
    setPin("");
    setBusy(false);
  };

  return (
    <div className="flex flex-col items-center text-center py-2 relative">
      <button type="button" onClick={onBack} aria-label="Back to the accounts" className="absolute left-0 top-0 p-2 -m-2 text-gray-400 hover:text-brand-blue transition-colors">
        <ArrowLeft className="w-5 h-5" />
      </button>
      <Face account={account} big />
      <p className="mt-3 font-display font-bold text-gray-800">{account.name}</p>
      <label className="mt-1 text-sm text-gray-500" htmlFor="account-pin">Enter the 4-digit PIN</label>
      <div className="relative mt-4 flex gap-3" onClick={() => input.current?.focus()}>
        {[0, 1, 2, 3].map((i) => (
          <span key={i} className={`w-11 h-12 rounded-xl border-2 flex items-center justify-center text-2xl font-black text-brand-blue transition-colors ${pin.length === i && !busy ? "border-brand-blue bg-blue-50" : "border-slate-200 bg-slate-50"}`}>
            {pin[i] ? "•" : ""}
          </span>
        ))}
        <input
          ref={input} id="account-pin" type="tel" inputMode="numeric" autoComplete="off" value={pin} disabled={busy}
          onChange={(e) => type(e.target.value)} className="absolute inset-0 w-full h-full opacity-0 cursor-pointer text-base"
        />
      </div>
      <p className="mt-4 min-h-10 text-sm" role="alert">
        {busy ? <Loader2 className="w-5 h-5 animate-spin text-brand-orange mx-auto" />
          : error ? <span className="font-bold text-red-600">{error}</span>
          : <a href={`/signin?add=1&user=${encodeURIComponent(account.username)}`} className="text-brand-blue font-bold hover:underline">Forgot it? Sign in instead</a>}
      </p>
    </div>
  );
};

interface AccountListProps {
  open?: { id: string; url: string } | null; // asked for by a notification
  onStep?: (inPin: boolean) => void; // the PIN takes the place of the list
  onSignIn?: (username: string) => void; // on the sign-in page: put this name into the form
  menu?: boolean; // in the profile menu: with "Add another account" and "Sign out of all"
}

const AccountList = ({ open, onStep, onSignIn, menu }: AccountListProps) => {
  const navigate = useNavigate();
  const accounts = useAccounts();
  const me = activeId();
  const others = accounts.filter((a) => a.id !== me);
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const [leaving, setLeaving] = useState(""); // asked "Sign out?" for this one
  const [asking, setAsking] = useState<{ account: SavedAccount; error?: string } | null>(null);
  const url = (id: string) => (open?.id === id ? open.url : undefined);

  const askPin = (step: typeof asking) => { setAsking(step); onStep?.(!!step); };

  const signInAgain = (account: SavedAccount) =>
    onSignIn ? onSignIn(account.username) : navigate(`/signin?add=1&user=${encodeURIComponent(account.username)}`);

  const choose = async (account: SavedAccount) => {
    setError("");
    setLeaving("");
    if (!account.token) return signInAgain(account);
    setBusy(account.id);
    const answer = await openAccount(account.id, { url: url(account.id) });
    if (answer.result === "opened") return;
    setBusy("");
    if (answer.result === "pin") askPin({ account, error: answer.error });
    else if (answer.result === "signedOut") signInAgain(account);
    else setError(answer.error || "");
  };

  // A tapped notification of someone who has a PIN: ask for it straight away
  const asked = useRef(false);
  useEffect(() => {
    const account = open && accounts.find((a) => a.id === open.id);
    if (!account || asked.current) return;
    asked.current = true;
    if (account.token && account.hasPin) askPin({ account });
  }, [open]);

  if (asking) {
    return (
      <PinStep
        account={asking.account} first={asking.error} onBack={() => askPin(null)}
        onPin={async (pin) => {
          const answer = await openAccount(asking.account.id, { pin, url: url(asking.account.id) });
          if (answer.result === "opened") return undefined;
          if (answer.result === "signedOut") { askPin(null); signInAgain(asking.account); return undefined; }
          return answer.error || "Please try again.";
        }}
      />
    );
  }

  return (
    <div className="flex flex-col gap-1">
      {others.map((account) => (
        <div key={account.id} className="flex items-stretch rounded-xl overflow-hidden border border-gray-100 hover:border-brand-blue/40 transition-colors">
          <button type="button" onClick={() => choose(account)} disabled={!!busy} className="flex-1 min-w-0 flex items-center gap-3 px-3 py-2 text-left hover:bg-blue-50 transition-colors">
            <Face account={account} />
            <span className="flex-1 min-w-0">
              <span className="flex items-center gap-1.5 text-sm font-bold text-gray-800">
                <span className="truncate">{account.name}</span>
                {account.hasPin && <Lock className="w-3 h-3 shrink-0 text-gray-400" aria-label="Has a PIN" />}
              </span>
              <span className="block text-xs text-gray-500 truncate">
                {account.token ? [account.role !== "User" && account.role, `@${account.username}`].filter(Boolean).join(" • ") : "Signed out. Tap to sign in again"}
              </span>
            </span>
            {busy === account.id && <Loader2 className="w-4 h-4 animate-spin text-brand-orange shrink-0" />}
          </button>
          <button
            type="button" disabled={!!busy}
            onClick={() => (leaving === account.id ? signOutAccount(account.id) : setLeaving(account.id))}
            aria-label={`Sign out ${account.name}`}
            className={`shrink-0 flex items-center justify-center border-l border-gray-100 px-3 text-xs font-bold transition-colors ${leaving === account.id ? "bg-red-500 text-white" : "text-gray-400 hover:text-red-600 hover:bg-red-50"}`}
          >
            {leaving === account.id ? "Sign out?" : <LogOut className="w-4 h-4" />}
          </button>
        </div>
      ))}
      {error && <p role="alert" className="text-sm font-bold text-red-600 px-1 py-1">{error}</p>}

      {menu && (
        <button type="button" onClick={() => navigate("/signin?add=1")} className="flex items-center gap-3 w-full px-3 py-2 rounded-xl text-sm font-bold text-brand-blue hover:bg-blue-50 transition-colors">
          <span className="w-10 h-10 rounded-full bg-blue-50 flex items-center justify-center shrink-0"><UserPlus className="w-5 h-5" /></span>
          Add another account
        </button>
      )}
      {menu && others.length > 0 && (
        <button
          type="button" onClick={async () => { await signOutAll(); window.location.assign("/signin"); }}
          className="self-center px-3 py-2 text-xs font-bold text-gray-500 hover:text-red-600 transition-colors"
        >
          Sign out of all accounts
        </button>
      )}
    </div>
  );
};

export default AccountList;
