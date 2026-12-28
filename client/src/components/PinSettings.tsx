import { useState } from "react";
import { Loader2 } from "lucide-react";
import { Button, TextField } from "@mui/material";
import { activeId, savedAccounts, setAccountPin } from "../utils/accounts";

const PinField = ({ label, value, onChange }: { label: string; value: string; onChange: (v: string) => void }) => (
  <TextField
    label={label} value={value} type="password" fullWidth autoComplete="off"
    onChange={(e) => onChange(e.target.value.replace(/\D/g, "").slice(0, 4))}
    slotProps={{ htmlInput: { inputMode: "numeric", "aria-label": label } }}
  />
);

// Settings > Account: the optional PIN, asked when someone switches to this account on a shared device
const PinSettings = ({ onResult }: { onResult: (severity: "success" | "error", message: string) => void }) => {
  const [hasPin, setHasPin] = useState(() => !!savedAccounts().find((a) => a.id === activeId())?.hasPin);
  const [editing, setEditing] = useState(false);
  const [askCurrent, setAskCurrent] = useState(false);
  const [currentPin, setCurrentPin] = useState("");
  const [pin, setPin] = useState("");
  const [busy, setBusy] = useState(false);

  const close = () => { setEditing(false); setAskCurrent(false); setCurrentPin(""); setPin(""); };

  const save = async (next: string | null) => {
    setBusy(true);
    try {
      const res = await fetch(`${import.meta.env.VITE_API}account-pin`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${localStorage.getItem("jwtoken")}` },
        body: JSON.stringify({ pin: next, currentPin }),
      });
      const data = await res.json();
      if (res.ok) {
        setHasPin(data.hasPin);
        setAccountPin(data.hasPin);
        close();
        onResult("success", data.hasPin ? "Your PIN is set." : "Your PIN is removed.");
      } else {
        setAskCurrent(!!data.needsPin);
        setCurrentPin("");
        onResult("error", data.error || "Could not save your PIN.");
      }
    } catch {
      onResult("error", "Network error.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="bg-white p-6 rounded-2xl border border-gray-100 shadow-sm mt-5">
      <div className="flex items-center justify-between gap-4">
        <div>
          <h4 className="font-bold text-gray-800">4-digit PIN <span className="font-normal text-gray-400">{hasPin ? "• On" : "• Optional"}</span></h4>
          <p className="text-sm text-gray-500 font-body mt-1">Asked only when someone switches to your account on a shared device.</p>
        </div>
        {!editing && (
          <button type="button" onClick={() => { setEditing(true); setAskCurrent(hasPin); }} className="shrink-0 bg-blue-50 text-brand-blue px-6 py-2.5 rounded-xl font-bold hover:bg-brand-blue hover:text-white transition-all">
            {hasPin ? "Change" : "Set PIN"}
          </button>
        )}
      </div>

      {editing && (
        <form onSubmit={(e) => { e.preventDefault(); save(pin); }} className="mt-5 flex flex-col gap-5">
          {askCurrent && <PinField label="Current PIN" value={currentPin} onChange={setCurrentPin} />}
          <PinField label="New PIN" value={pin} onChange={setPin} />
          {askCurrent && <p className="text-sm text-gray-500 -mt-2">Forgot it? Sign out and in again. For 15 minutes after that you can set a new one with the current PIN left empty.</p>}
          <div className="flex flex-wrap justify-end items-center gap-3">
            {hasPin && <button type="button" disabled={busy} onClick={() => save(null)} className="mr-auto text-sm font-bold text-red-600 hover:underline disabled:opacity-50">Remove PIN</button>}
            <button type="button" onClick={close} className="px-4 py-2 rounded-xl text-sm font-bold text-gray-500 hover:bg-gray-100 transition">Cancel</button>
            <Button type="submit" variant="contained" disabled={busy || pin.length !== 4} sx={{ backgroundColor: "#1765a4", borderRadius: "10px", textTransform: "none", fontWeight: "bold", paddingX: 4 }}>
              {busy ? <Loader2 className="w-5 h-5 animate-spin" /> : "Save PIN"}
            </Button>
          </div>
        </form>
      )}
    </div>
  );
};

export default PinSettings;
