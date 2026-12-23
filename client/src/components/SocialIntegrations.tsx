import { useState, useEffect } from "react";
import { Info, CheckCircle2, ChevronDown, UserCircle, ExternalLink, Loader2, AlertTriangle, RefreshCw, Globe } from "lucide-react";
import { UserData } from "../App";
import PageHeader from "./PageHeader";

const LinkedinIcon = ({ className }: { className?: string }) => (
  <svg className={className} fill="currentColor" viewBox="0 0 24 24" xmlns="http://www.w3.org/2000/svg">
    <path d="M4.98 3.5c0 1.381-1.11 2.5-2.48 2.5s-2.48-1.119-2.48-2.5c0-1.38 1.11-2.5 2.48-2.5s2.48 1.12 2.48 2.5zm.02 4.5h-5v16h5v-16zm7.982 0h-4.968v16h4.969v-8.399c0-4.6 6.029-5.056 6.029 0v8.399h4.988v-10.131c0-7.88-8.922-7.593-11.018-3.714v-2.155z"/>
  </svg>
);

const FacebookIcon = ({ className }: { className?: string }) => (
  <svg className={className} fill="currentColor" viewBox="0 0 24 24" xmlns="http://www.w3.org/2000/svg">
    <path d="M14 13.5h2.5l1-4H14v-2c0-1.03 0-2 2-2h1.5V2.14c-.326-.043-1.557-.14-2.857-.14C11.928 2 10 3.657 10 6.7v2.8H7v4h3V22h4v-8.5z"/>
  </svg>
);

const DAY_MS = 24 * 60 * 60 * 1000;

// Small round photo that falls back to a plain icon if the image can't load
const ProfilePhoto = ({ src, alt, className = "w-5 h-5" }: { src?: string; alt: string; className?: string }) => {
  const [failed, setFailed] = useState(false);
  useEffect(() => setFailed(false), [src]);
  if (!src || failed) return <UserCircle className={`${className} text-gray-400 shrink-0`} />;
  return <img src={src} alt={alt} referrerPolicy="no-referrer" onError={() => setFailed(true)} className={`${className} rounded-full object-cover shrink-0 bg-gray-100`} />;
};

// Countdown ring for the LinkedIn connection (LinkedIn tokens last about 60 days)
const LinkedInExpiryTimer = ({ expiresAt, connectedAt, onReconnect }: { expiresAt: string; connectedAt?: string | null; onReconnect: () => void }) => {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);

  const end = new Date(expiresAt).getTime();
  const start = connectedAt ? new Date(connectedAt).getTime() : end - 60 * DAY_MS;
  const total = Math.max(end - start, DAY_MS);
  const left = Math.max(end - now, 0);
  const fraction = Math.min(left / total, 1);

  const days = Math.floor(left / DAY_MS);
  const hours = Math.floor((left % DAY_MS) / 3600000);
  const minutes = Math.floor((left % 3600000) / 60000);
  const seconds = Math.floor((left % 60000) / 1000);

  const tone = left === 0 ? "#DC2626" : days < 3 ? "#DC2626" : days < 14 ? "#D97706" : "#0A66C2";
  const radius = 34;
  const circumference = 2 * Math.PI * radius;
  const pad = (n: number) => String(n).padStart(2, "0");

  return (
    <div className="mt-5 pt-5 border-t border-[#0A66C2]/10 flex flex-col sm:flex-row items-center gap-5">
      <div className="relative w-24 h-24 shrink-0">
        <svg viewBox="0 0 80 80" className="w-24 h-24 -rotate-90">
          <circle cx="40" cy="40" r={radius} fill="none" stroke="#E5E7EB" strokeWidth="7" />
          <circle
            cx="40" cy="40" r={radius} fill="none" stroke={tone} strokeWidth="7" strokeLinecap="round"
            strokeDasharray={circumference} strokeDashoffset={circumference * (1 - fraction)}
            style={{ transition: "stroke-dashoffset 1s linear, stroke 0.3s" }}
          />
        </svg>
        <div className="absolute inset-0 flex flex-col items-center justify-center">
          <span className="text-2xl font-display font-bold leading-none" style={{ color: tone }}>{days}</span>
          <span className="text-[10px] font-bold uppercase tracking-wide text-gray-400 mt-0.5">{days === 1 ? "day" : "days"}</span>
        </div>
      </div>

      <div className="flex-1 text-center sm:text-left">
        <p className="text-[11px] font-bold uppercase tracking-wide text-gray-500">LinkedIn connection</p>
        {left > 0 ? (
          <>
            <p className="font-mono text-lg font-bold text-gray-800 mt-1 tabular-nums">
              {days}d {pad(hours)}h {pad(minutes)}m {pad(seconds)}s
            </p>
            <p className="text-xs text-gray-500 mt-1">
              LinkedIn asks you to reconnect every 60 days. Ends on{" "}
              <span className="font-semibold text-gray-700">
                {new Date(end).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" })}
              </span>. We'll remind you a week before.
            </p>
          </>
        ) : (
          <p className="text-sm font-semibold text-red-600 mt-1 flex items-center gap-1.5 justify-center sm:justify-start">
            <AlertTriangle className="w-4 h-4" /> Expired. Posts won't go to LinkedIn until you reconnect.
          </p>
        )}
      </div>

      {(left === 0 || days < 14) && (
        <button
          onClick={onReconnect}
          className="shrink-0 px-5 py-2.5 rounded-xl font-bold text-sm bg-[#0A66C2] text-white shadow-md shadow-blue-200 hover:bg-blue-700 transition flex items-center gap-2"
        >
          <RefreshCw className="w-4 h-4" /> Reconnect now
        </button>
      )}
    </div>
  );
};

interface IntegrationsProps {
  userData: UserData;
}

export default function SocialIntegrations({ userData }: IntegrationsProps) {
  const isStudent = userData?.Role?.toLowerCase() === "student";
  const hasAdminOverride = (userData as any)?.socialOverride === true; 
  
  if (isStudent && !hasAdminOverride) return null;

  const [isLoading, setIsLoading] = useState(true);
  const [connections, setConnections] = useState({ facebook: false, linkedin: false });
  const [socialProfiles, setSocialProfiles] = useState({
    facebookName: "", facebookPhoto: "", linkedinName: "", linkedinPhoto: ""
  });
  
  const [facebookPages, setFacebookPages] = useState<{id: string, name: string, picture?: string}[]>([]);
  const [selectedPageId, setSelectedPageId] = useState<string>("");
  const [linkedinExpiry, setLinkedinExpiry] = useState<{ expiresAt: string | null; connectedAt: string | null; expired: boolean }>({ expiresAt: null, connectedAt: null, expired: false });
  const [notice, setNotice] = useState<{ type: "success" | "error"; text: string } | null>(null);
  // Company LinkedIn page (CuTe team only): posts the scheduled class videos from Drive
  const isTeam = !!((userData as any)?.isAdmin || (userData as any)?.isCuTeTeam);
  const [linkedinPage, setLinkedinPage] = useState<{ connected: boolean; name: string; expired: boolean; expiresAt: string | null; connectedAt: string | null }>({ connected: false, name: "", expired: false, expiresAt: null, connectedAt: null });
  const [pageVideos, setPageVideos] = useState<{ fileName: string; scheduledAt: string; status: string; error?: string }[]>([]);

  useEffect(() => {
    // Back from LinkedIn/Facebook: confirm the connection for this logged-in account
    const finalizeIfReturning = async () => {
      const params = new URLSearchParams(window.location.search);
      const key = params.get("social_connect");
      const provider = params.get("provider");
      if (!key || (provider !== "linkedin" && provider !== "linkedin_page" && provider !== "facebook")) return;
      params.delete("social_connect");
      params.delete("provider");
      const rest = params.toString();
      window.history.replaceState({}, "", window.location.pathname + (rest ? `?${rest}` : ""));
      try {
        const res = await fetch(`${import.meta.env.VITE_API}auth/${provider}/finalize`, {
          method: "POST",
          headers: { "Content-Type": "application/json", "Authorization": `Bearer ${localStorage.getItem("jwtoken")}` },
          body: JSON.stringify({ key })
        });
        const data = await res.json().catch(() => ({}));
        setNotice(res.ok
          ? { type: "success", text: `${provider === "linkedin" ? "LinkedIn" : provider === "linkedin_page" ? "LinkedIn page" : "Meta"} connected.` }
          : { type: "error", text: data.error || "Could not connect. Please try again." });
      } catch {
        setNotice({ type: "error", text: "Could not connect. Please try again." });
      }
    };

    const fetchConnections = async () => {
      await finalizeIfReturning();
      try {
        const token = localStorage.getItem("jwtoken");
        const res = await fetch(`${import.meta.env.VITE_API}auth/connections`, {
          headers: { "Authorization": `Bearer ${token}` }
        });
        if (res.ok) {
          const data = await res.json();
          setConnections({ facebook: data.facebook, linkedin: data.linkedin });
          setLinkedinExpiry({ expiresAt: data.linkedinExpiresAt || null, connectedAt: data.linkedinConnectedAt || null, expired: !!data.linkedinExpired });
          setLinkedinPage({
            connected: !!data.linkedinPage, name: data.linkedinPageName || "", expired: !!data.linkedinPageExpired,
            expiresAt: data.linkedinPageExpiresAt || null, connectedAt: data.linkedinPageConnectedAt || null
          });
          
          if (data.facebook && data.facebookPages) {
            setFacebookPages(data.facebookPages);
            setSelectedPageId(data.defaultFacebookPageId || (data.facebookPages[0]?.id || ""));
          }
          
          setSocialProfiles({
            facebookName: data.facebookProfileName || "Facebook User",
            facebookPhoto: data.facebookPhoto || "",
            linkedinName: data.linkedinProfileName || "LinkedIn Member",
            linkedinPhoto: data.linkedinPhoto || ""
          });
        }
      } catch (err) {
        console.error("Failed to fetch connections", err);
      } finally {
        setIsLoading(false);
      }
    };
    const fetchPageVideos = async () => {
      if (!isTeam) return;
      try {
        const res = await fetch(`${import.meta.env.VITE_API}linkedin-videos`, {
          headers: { "Authorization": `Bearer ${localStorage.getItem("jwtoken")}` }
        });
        if (res.ok) setPageVideos((await res.json()).items || []);
      } catch { /* the card just shows no schedule */ }
    };
    fetchConnections();
    fetchPageVideos();
  }, []);

  const handleConnect = async (provider: 'facebook' | 'linkedin' | 'linkedin_page') => {
    try {
      const token = localStorage.getItem("jwtoken");
      const res = await fetch(`${import.meta.env.VITE_API}auth/${provider}/connect`, {
        headers: { "Authorization": `Bearer ${token}` }
      });
      const data = await res.json();
      if (data.url) window.location.href = data.url;
      else if (data.error) setNotice({ type: "error", text: data.error });
    } catch (error) {
      console.error(`Failed to initiate ${provider} connection`, error);
    }
  };

  const handleDisconnect = async (provider: 'facebook' | 'linkedin' | 'linkedin_page') => {
    const label = provider === 'facebook' ? 'Meta' : provider === 'linkedin_page' ? 'the LinkedIn page (scheduled videos stop posting)' : 'LinkedIn';
    if (!window.confirm(`Are you sure you want to disconnect ${label}?`)) return;
    try {
      const res = await fetch(`${import.meta.env.VITE_API}auth/${provider}/disconnect`, {
        method: "DELETE",
        headers: { "Authorization": `Bearer ${localStorage.getItem("jwtoken")}` }
      });
      if (!res.ok) throw new Error("Failed");
      if (provider === "linkedin_page") setLinkedinPage({ connected: false, name: "", expired: false, expiresAt: null, connectedAt: null });
      else setConnections(prev => ({ ...prev, [provider]: false }));
      if (provider === "linkedin") setLinkedinExpiry({ expiresAt: null, connectedAt: null, expired: false });
    } catch (error) {
      setNotice({ type: "error", text: "Could not disconnect. Please try again." });
      console.error(`Failed to disconnect ${provider}`, error);
    }
  };

  const handlePageChange = async (e: React.ChangeEvent<HTMLSelectElement>) => {
    const newPageId = e.target.value;
    setSelectedPageId(newPageId);
    
    try {
      await fetch(`${import.meta.env.VITE_API}auth/facebook/default-page`, {
        method: "POST",
        headers: { "Content-Type": "application/json", "Authorization": `Bearer ${localStorage.getItem("jwtoken")}` },
        body: JSON.stringify({ pageId: newPageId })
      });
    } catch (error) {
      console.error("Failed to update default page", error);
    }
  };

  if (isLoading) {
    return (
      <div className="bg-white p-12 flex justify-center items-center">
        <Loader2 className="w-8 h-8 animate-spin text-gray-300" />
      </div>
    );
  }

  return (
    <div className="bg-white min-h-full">
      <PageHeader
        icon={<Globe />}
        title="Integrations"
        subtitle="Connected social accounts"
        className="px-4 sm:px-6 pt-4 sm:pt-6 mb-0!"
      />
      <p className="px-4 sm:px-6 pt-2 text-sm text-gray-500">See which accounts are connected and exactly how CuTe Learning uses your data.</p>

      <div className="p-3 sm:p-6 space-y-4 sm:space-y-6">
        {notice && (
          <div className={`p-3 rounded-xl text-sm font-semibold border ${notice.type === "success" ? "bg-green-50 text-green-700 border-green-200" : "bg-red-50 text-red-700 border-red-200"}`}>
            {notice.text}
          </div>
        )}
        
        {/* FACEBOOK INTEGRATION */}
        <div className={`flex flex-col p-4 sm:p-5 border rounded-2xl transition-all duration-300 ${connections.facebook ? 'border-[#1877F2]/20 bg-blue-50/30' : 'border-gray-200 bg-white hover:border-blue-200'}`}>
          <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
            
            <div className="flex gap-3 sm:gap-4 items-start w-full">
              <div className="w-10 h-10 sm:w-12 sm:h-12 shrink-0 rounded-full bg-[#1877F2] flex items-center justify-center shadow-md">
                <FacebookIcon className="w-6 h-6 text-white" />
              </div>
              
              <div className="flex-1 min-w-0">
                <h3 className="font-bold text-gray-900 flex items-center gap-2">
                  Meta (Facebook Pages)
                  {connections.facebook && <CheckCircle2 className="w-4 h-4 text-[#1877F2]" />}
                </h3>
                
                {connections.facebook ? (
                  <div className="flex items-center gap-2 mt-1.5 mb-3 bg-white w-max max-w-full px-3 py-1.5 rounded-full border border-gray-200 shadow-sm">
                    <ProfilePhoto src={socialProfiles.facebookPhoto} alt="Facebook photo" />
                    <span className="text-xs font-semibold text-gray-700 truncate">Connected as <span className="text-gray-900">{socialProfiles.facebookName}</span></span>
                  </div>
                ) : (
                  <p className="text-sm text-gray-500 mb-3 mt-1">Cross-post your educational content directly to your Facebook Pages.</p>
                )}
                
                <div className="bg-white text-gray-600 text-[11px] p-3 rounded-xl border border-gray-200/60 flex gap-2">
                  <Info className="w-4 h-4 shrink-0 mt-0.5 text-blue-500" />
                  <div className="leading-relaxed">
                    <strong>Data Accessed:</strong> Name, Profile Picture, and Page Access Tokens. 
                    <br/>
                    <em>CuTe Learning only uses this data to publish posts you explicitly authorize. We never read your personal feed or messages. By connecting, you agree to Meta's Terms of Service and CuTe Learning's Privacy Policy.</em>
                  </div>
                </div>
              </div>
            </div>
            
            <button 
              onClick={() => connections.facebook ? handleDisconnect('facebook') : handleConnect('facebook')}
              className={`shrink-0 px-6 py-2.5 rounded-xl font-bold text-sm transition-all w-full sm:w-auto ${
                connections.facebook 
                  ? "bg-white border border-gray-200 text-gray-700 hover:bg-red-50 hover:text-red-600 hover:border-red-200 shadow-sm" 
                  : "bg-[#1877F2] text-white shadow-md shadow-blue-200 hover:bg-blue-700"
              }`}
            >
              {connections.facebook ? "Disconnect" : "Connect"}
            </button>
          </div>

          {/* PAGE SELECTOR */}
          {connections.facebook && (
            <div className="mt-5 pt-5 border-t border-[#1877F2]/10 animate-in fade-in slide-in-from-top-2">
              <label className="block text-[11px] font-bold text-gray-500 mb-2 uppercase tracking-wide">
                Posting Destination
              </label>
              
              <div className="flex flex-col sm:flex-row gap-3 sm:items-center">
                <div className="flex items-center gap-3 w-full max-w-sm">
                <ProfilePhoto src={facebookPages.find((p) => p.id === selectedPageId)?.picture} alt="Page photo" className="w-9 h-9" />
                <div className="relative flex-1 min-w-0">
                  <select
                    value={selectedPageId || ""}
                    onChange={handlePageChange}
                    className="w-full appearance-none bg-white border border-gray-200 text-gray-800 text-sm font-semibold rounded-xl px-4 py-2.5 pr-10 focus:outline-none focus:ring-2 focus:ring-[#1877F2]/50 hover:border-blue-200 transition-colors cursor-pointer shadow-sm"
                  >
                    <option value="" disabled>Select a Facebook Page...</option>
                    {facebookPages.map((page) => (
                      <option key={page.id} value={page.id}>{page.name}</option>
                    ))}
                  </select>
                  <div className="absolute right-4 top-1/2 -translate-y-1/2 pointer-events-none text-gray-400">
                    <ChevronDown className="w-4 h-4" />
                  </div>
                </div>
                </div>
                
                <button 
                  onClick={() => window.open("https://www.facebook.com/pages/create", "_blank")}
                  className="text-xs font-semibold text-[#1877F2] hover:text-blue-700 flex items-center gap-1 transition-colors"
                >
                  Create new page <ExternalLink className="w-3 h-3" />
                </button>
              </div>
              
              <p className="text-[10px] text-gray-400 mt-2 font-medium">
                All Facebook posts created in CuTe Learning will be published to this active page.
              </p>
            </div>
          )}
        </div>

        {/* LINKEDIN INTEGRATION */}
        <div className={`flex flex-col p-4 sm:p-5 border rounded-2xl transition-all duration-300 ${connections.linkedin ? 'border-[#0A66C2]/20 bg-blue-50/30' : 'border-gray-200 bg-white hover:border-blue-200'}`}>
          <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
            
            <div className="flex gap-3 sm:gap-4 items-start w-full">
              <div className="w-10 h-10 sm:w-12 sm:h-12 shrink-0 rounded-full bg-[#0A66C2] flex items-center justify-center shadow-md">
                <LinkedinIcon className="w-5 h-5 text-white" />
              </div>
              
              <div className="flex-1 min-w-0">
                <h3 className="font-bold text-gray-900 flex items-center gap-2">
                  LinkedIn Profile
                  {connections.linkedin && <CheckCircle2 className="w-4 h-4 text-[#0A66C2]" />}
                </h3>
                
                {connections.linkedin ? (
                  <div className="flex items-center gap-2 mt-1.5 mb-3 bg-white w-max max-w-full px-3 py-1.5 rounded-full border border-gray-200 shadow-sm">
                    <ProfilePhoto src={socialProfiles.linkedinPhoto} alt="LinkedIn photo" />
                    <span className="text-xs font-semibold text-gray-700 truncate">Connected as <span className="text-gray-900">{socialProfiles.linkedinName}</span></span>
                  </div>
                ) : (
                  <p className="text-sm text-gray-500 mb-3 mt-1">Share professional updates and insights directly with your network.</p>
                )}
                
                <div className="bg-white text-gray-600 text-[11px] p-3 rounded-xl border border-gray-200/60 flex gap-2">
                  <Info className="w-4 h-4 shrink-0 mt-0.5 text-blue-500" />
                  <div className="leading-relaxed">
                    <strong>Data Accessed:</strong> Name, Photo, and Publishing rights.
                    <br/>
                    <em>By connecting, you agree to LinkedIn's User Agreement and CuTe Learning's Privacy Policy.</em>
                  </div>
                </div>
              </div>
            </div>
            
            <button 
              onClick={() => connections.linkedin ? handleDisconnect('linkedin') : handleConnect('linkedin')}
              className={`shrink-0 px-6 py-2.5 rounded-xl font-bold text-sm transition-all w-full sm:w-auto ${
                connections.linkedin 
                  ? "bg-white border border-gray-200 text-gray-700 hover:bg-red-50 hover:text-red-600 hover:border-red-200 shadow-sm" 
                  : "bg-[#0A66C2] text-white shadow-md shadow-blue-200 hover:bg-blue-700"
              }`}
            >
              {connections.linkedin ? "Disconnect" : (linkedinExpiry.expired ? "Reconnect" : "Connect")}
            </button>
          </div>

          {linkedinExpiry.expiresAt && (connections.linkedin || linkedinExpiry.expired) && (
            <LinkedInExpiryTimer
              expiresAt={linkedinExpiry.expiresAt}
              connectedAt={linkedinExpiry.connectedAt}
              onReconnect={() => handleConnect('linkedin')}
            />
          )}
        </div>

        {/* LINKEDIN COMPANY PAGE (CuTe team): scheduled class videos from Google Drive */}
        {isTeam && (() => {
          const upcoming = pageVideos.filter((v) => v.status === "scheduled");
          const next = upcoming[0];
          const failed = pageVideos.filter((v) => v.status === "failed");
          const posted = pageVideos.filter((v) => v.status === "posted").length;
          const when = (d: string) => new Date(d).toLocaleString(undefined, { weekday: "short", day: "numeric", month: "short", hour: "numeric", minute: "2-digit" });
          return (
            <div className={`flex flex-col p-4 sm:p-5 border rounded-2xl transition-all duration-300 ${linkedinPage.connected ? 'border-[#0A66C2]/20 bg-blue-50/30' : 'border-gray-200 bg-white hover:border-blue-200'}`}>
              <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
                <div className="flex gap-3 sm:gap-4 items-start w-full">
                  <div className="w-10 h-10 sm:w-12 sm:h-12 shrink-0 rounded-xl bg-[#0A66C2] flex items-center justify-center shadow-md">
                    <LinkedinIcon className="w-5 h-5 text-white" />
                  </div>
                  <div className="flex-1 min-w-0">
                    <h3 className="font-bold text-gray-900 flex items-center gap-2">
                      LinkedIn Page
                      {linkedinPage.connected && <CheckCircle2 className="w-4 h-4 text-[#0A66C2]" />}
                    </h3>
                    {linkedinPage.connected ? (
                      <div className="flex items-center gap-2 mt-1.5 mb-2 bg-white w-max max-w-full px-3 py-1.5 rounded-full border border-gray-200 shadow-sm">
                        <span className="text-xs font-semibold text-gray-700 truncate">Posting as <span className="text-gray-900">{linkedinPage.name}</span></span>
                      </div>
                    ) : (
                      <p className="text-sm text-gray-500 mb-2 mt-1">Posts the scheduled class videos from the Google Drive folder to the company page.</p>
                    )}
                    <p className="text-xs text-gray-600">
                      {next ? <>Next video: <span className="font-semibold text-gray-800">{when(next.scheduledAt)}</span> · {upcoming.length} scheduled</> : "No videos scheduled."}
                      {posted > 0 && <> · {posted} posted</>}
                    </p>
                    {failed.length > 0 && (
                      <p className="text-xs text-red-600 mt-1" title={failed.map((f) => `${f.fileName}: ${f.error || ""}`).join("\n")}>
                        {failed.length} could not be posted (latest: {failed[failed.length - 1].fileName}: {failed[failed.length - 1].error})
                      </p>
                    )}
                  </div>
                </div>
                <button
                  onClick={() => linkedinPage.connected ? handleDisconnect('linkedin_page') : handleConnect('linkedin_page')}
                  className={`shrink-0 px-6 py-2.5 rounded-xl font-bold text-sm transition-all w-full sm:w-auto ${
                    linkedinPage.connected
                      ? "bg-white border border-gray-200 text-gray-700 hover:bg-red-50 hover:text-red-600 hover:border-red-200 shadow-sm"
                      : "bg-[#0A66C2] text-white shadow-md shadow-blue-200 hover:bg-blue-700"
                  }`}
                >
                  {linkedinPage.connected ? "Disconnect" : (linkedinPage.expired ? "Reconnect" : "Connect")}
                </button>
              </div>
              {linkedinPage.expiresAt && (linkedinPage.connected || linkedinPage.expired) && (
                <LinkedInExpiryTimer
                  expiresAt={linkedinPage.expiresAt}
                  connectedAt={linkedinPage.connectedAt}
                  onReconnect={() => handleConnect('linkedin_page')}
                />
              )}
            </div>
          );
        })()}

      </div>
    </div>
  );
}