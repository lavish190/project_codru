import { useEffect, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { Loader2, ShieldAlert, ShieldCheck } from "lucide-react";
import { formatTime } from "../utils/time";

interface SignInInfo { username: string; device: string; signedInAt: string; ended: boolean }

// "This wasn't me" in the sign-in email opens this page. Nothing happens until the button is
// pressed, because some mail apps open links by themselves.
const NotMe = () => {
  const { key } = useParams();
  const navigate = useNavigate();
  const [info, setInfo] = useState<SignInInfo | null>(null);
  const [state, setState] = useState<"loading" | "ask" | "busy" | "done" | "bad">("loading");
  const [emailed, setEmailed] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    fetch(`${import.meta.env.VITE_API}not-me/${key}`)
      .then(async (res) => {
        if (!res.ok) return setState("bad");
        setInfo(await res.json());
        setState("ask");
      })
      .catch(() => setState("bad"));
  }, [key]);

  const notMe = async () => {
    setState("busy");
    setError("");
    try {
      const res = await fetch(`${import.meta.env.VITE_API}not-me/${key}`, { method: "POST" });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error);
      setEmailed(data.emailed);
      setState("done");
    } catch (err: any) {
      setError(err.message || "Something went wrong. Please try again.");
      setState("ask");
    }
  };

  const button = "w-full flex justify-center py-3.5 rounded-xl font-bold text-lg transition-all shadow-lg active:scale-95 disabled:opacity-60";

  return (
    <div className="min-h-screen pt-20 pb-12 flex items-center justify-center bg-slate-50 px-4">
      <div className="max-w-md w-full bg-white rounded-3xl shadow-xl border border-gray-100 p-8 flex flex-col items-center text-center">
        {state === "loading" && <Loader2 className="w-10 h-10 animate-spin text-brand-blue my-16" />}

        {state === "bad" && (
          <>
            <ShieldAlert className="w-14 h-14 text-gray-300 mb-4" />
            <h1 className="text-2xl font-display font-bold text-slate-800 mb-3">This link is too old</h1>
            <p className="text-gray-500 font-body mb-8">Sign in and open Settings, then Devices, to see where your account is signed in.</p>
            <button onClick={() => navigate("/signin")} className={`${button} bg-brand-blue text-white hover:bg-blue-700`}>Sign In</button>
          </>
        )}

        {(state === "ask" || state === "busy") && info && (
          <>
            <ShieldAlert className="w-14 h-14 text-brand-orange mb-4" />
            <h1 className="text-2xl font-display font-bold text-brand-blue mb-3">Was this you?</h1>
            <p className="text-gray-500 font-body">Someone signed in to <strong className="text-gray-700">@{info.username}</strong></p>
            <div className="bg-slate-50 rounded-2xl px-6 py-4 my-6 w-full">
              <p className="font-bold text-gray-800">{info.device}</p>
              <p className="text-sm text-gray-500 mt-1">
                {new Date(info.signedInAt).toLocaleDateString([], { weekday: "short", day: "numeric", month: "short" })}, {formatTime(new Date(info.signedInAt))}
              </p>
              {info.ended && <p className="text-sm font-bold text-brand-blue mt-2">Already signed out</p>}
            </div>
            <button onClick={notMe} disabled={state === "busy"} className={`${button} bg-brand-orange text-white hover:bg-orange-600`}>
              {state === "busy" ? <Loader2 className="w-6 h-6 animate-spin" /> : info.ended ? "It wasn't me" : "It wasn't me, sign it out"}
            </button>
            <button onClick={() => navigate("/")} className="mt-4 p-2 text-sm font-bold text-gray-500 hover:text-brand-blue">It was me</button>
            {error && <p role="alert" className="mt-3 text-sm font-bold text-red-600">{error}</p>}
          </>
        )}

        {state === "done" && (
          <>
            <ShieldCheck className="w-14 h-14 text-brand-blue mb-4" />
            <h1 className="text-2xl font-display font-bold text-brand-blue mb-3">That device is signed out</h1>
            <p className="text-gray-500 font-body mb-8">
              {emailed
                ? "Now change your password, so they can't sign in again. We've emailed you a link for it."
                : "Now change your password, so they can't sign in again. Use \"Forgot Password?\" on the sign-in page."}
            </p>
            <button onClick={() => navigate("/signin")} className={`${button} bg-brand-blue text-white hover:bg-blue-700`}>Sign In</button>
          </>
        )}
      </div>
    </div>
  );
};

export default NotMe;
