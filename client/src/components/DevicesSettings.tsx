import { useCallback, useEffect, useState } from "react";
import { Loader2, Monitor, Smartphone, Tablet } from "lucide-react";
import { formatTime } from "../utils/time";

interface Device {
  id: string;
  device: string;
  kind: "computer" | "phone" | "tablet";
  method: string;
  signedInAt: string;
  lastActiveAt: string;
  current: boolean;
}

const ICONS = { computer: Monitor, phone: Smartphone, tablet: Tablet };

const dayOf = (date: Date) => {
  const days = Math.round((new Date().setHours(0, 0, 0, 0) - new Date(date).setHours(0, 0, 0, 0)) / 86400000);
  if (days === 0) return "today";
  if (days === 1) return "yesterday";
  return date.toLocaleDateString([], { day: "numeric", month: "short", ...(date.getFullYear() !== new Date().getFullYear() ? { year: "numeric" } : {}) });
};

const lastUsed = (iso: string) => {
  const date = new Date(iso);
  const minutes = (Date.now() - date.getTime()) / 60000;
  if (minutes < 10) return "Active now"; // the server saves it every 5 minutes
  if (minutes < 60) return `Active ${Math.round(minutes)} minutes ago`;
  return `Last active ${dayOf(date)}, ${formatTime(date)}`;
};

const api = (path: string, method = "GET") =>
  fetch(`${import.meta.env.VITE_API}${path}`, { method, headers: { Authorization: `Bearer ${localStorage.getItem("jwtoken")}` } });

// Settings > Devices: where this account is signed in
const DevicesSettings = ({ onChangePassword }: { onChangePassword: () => void }) => {
  const [devices, setDevices] = useState<Device[] | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(""); // device id, or "others"
  const [done, setDone] = useState("");

  const load = useCallback(async () => {
    setError("");
    try {
      const res = await api("devices");
      if (!res.ok) throw new Error();
      setDevices((await res.json()).devices);
    } catch {
      setError("Could not load your devices.");
    }
  }, []);
  useEffect(() => { load(); }, [load]);

  const signOut = async (path: string, method: string, key: string, message: string) => {
    setBusy(key);
    setDone("");
    setError("");
    try {
      const res = await api(path, method);
      if (!res.ok) throw new Error();
      await load();
      setDone(message);
    } catch {
      setError("Could not sign out. Please try again.");
    } finally {
      setBusy("");
    }
  };

  const others = devices?.filter((d) => !d.current).length || 0;

  return (
    <div className="animate-fade-in-up">
      <h3 className="text-xl font-display font-bold text-brand-blue">Your Devices</h3>
      <p className="text-sm text-gray-500 font-body mt-1 mb-4">Where your account is signed in. Signing a device out stops it right away.</p>

      {done && (
        <p role="status" className="mb-4 bg-blue-50 border border-blue-100 rounded-2xl px-5 py-3 text-sm text-gray-700">
          {done} If you didn't know it, <button type="button" onClick={onChangePassword} className="font-bold text-brand-blue hover:underline">change your password</button> too.
        </p>
      )}
      {error && (
        <p role="alert" className="mb-4 bg-red-50 border border-red-100 rounded-2xl px-5 py-3 text-sm text-red-700">
          {error} <button type="button" onClick={load} className="font-bold hover:underline">Try again</button>
        </p>
      )}
      {!devices && !error && <Loader2 className="w-6 h-6 animate-spin text-brand-orange mx-auto my-10" />}

      {devices && (
        <div className="bg-white rounded-2xl border border-gray-100 shadow-sm divide-y divide-gray-100">
          {devices.map((d) => {
            const Icon = ICONS[d.kind] || Monitor;
            return (
              <div key={d.id} className="flex items-center gap-4 p-4 md:px-6">
                <span className={`w-11 h-11 rounded-full flex items-center justify-center shrink-0 ${d.current ? "bg-orange-50 text-brand-orange" : "bg-blue-50 text-brand-blue"}`}>
                  <Icon className="w-5 h-5" />
                </span>
                <div className="flex-1 min-w-0">
                  <h4 className="font-bold text-gray-800">{d.device}</h4>
                  <p className="text-sm text-gray-500 font-body">
                    {d.current ? <span className="font-bold text-brand-orange">This device</span> : lastUsed(d.lastActiveAt)}
                  </p>
                  <p className="text-xs text-gray-400 mt-0.5">
                    Signed in {dayOf(new Date(d.signedInAt))}, {formatTime(new Date(d.signedInAt))}{d.method && d.method !== "New account" ? ` • ${d.method}` : ""}
                  </p>
                </div>
                {!d.current && (
                  <button
                    type="button" disabled={!!busy}
                    onClick={() => signOut(`devices/${d.id}`, "DELETE", d.id, `${d.device} is signed out.`)}
                    className="shrink-0 min-w-24 flex justify-center bg-red-50 text-red-600 px-4 py-2.5 rounded-xl text-sm font-bold hover:bg-red-500 hover:text-white transition-all disabled:opacity-50"
                  >
                    {busy === d.id ? <Loader2 className="w-5 h-5 animate-spin" /> : "Sign out"}
                  </button>
                )}
              </div>
            );
          })}
        </div>
      )}

      {others > 1 && (
        <div className="flex justify-end mt-4">
          <button
            type="button" disabled={!!busy}
            onClick={() => signOut("devices/sign-out-others", "POST", "others", "All your other devices are signed out.")}
            className="flex items-center gap-2 border border-red-200 text-red-600 px-5 py-2.5 rounded-xl text-sm font-bold hover:bg-red-500 hover:text-white transition-all disabled:opacity-50"
          >
            {busy === "others" && <Loader2 className="w-4 h-4 animate-spin" />} Sign out all other devices
          </button>
        </div>
      )}
    </div>
  );
};

export default DevicesSettings;
