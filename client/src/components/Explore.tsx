import { useState, useEffect, useLayoutEffect, useRef } from "react";
import { useSearchParams, Link, useNavigationType } from "react-router-dom";
import BackButton from "./BackButton";
import { Search, Loader2, Hash, Users, LayoutList } from "lucide-react";
import PostCard from "./PostCard"; // Adjust path if needed
import { optimizeImage } from "../utils/image";
import { trackScrollY } from "../utils/trackScrollY";

// Results already fetched in this visit, so Back from a profile or post shows them at once,
// at the same scroll spot, instead of loading again from the top. Memory only.
const resultCache = new Map<string, { results: { users: any[]; posts: any[] }; scrollY: number }>();

export default function Explore({ currentUser }: any) {
  const [searchParams, setSearchParams] = useSearchParams();
  
  // Accept either ?q= (from the search bar) or ?tag= (from clicking a hashtag)
  const initialQuery = searchParams.get("q") || searchParams.get("tag") || "";
  
  const [query, setQuery] = useState(initialQuery);
  const [activeTab, setActiveTab] = useState<"top" | "accounts" | "tags">("top");
  
  const navigationType = useNavigationType();
  const scrollYRef = useRef(0);

  const [isLoading, setIsLoading] = useState(false);
  // Back to this page: start with the results already shown, so the old scroll spot exists
  const [results, setResults] = useState<{ users: any[]; posts: any[] }>(() =>
    (navigationType === "POP" && resultCache.get(initialQuery)?.results) || { users: [], posts: [] }
  );

  // Swipe State
  const [touchStart, setTouchStart] = useState<number | null>(null);
  const [touchEnd, setTouchEnd] = useState<number | null>(null);

  // Who the user follows and what they saved, so the cards show the right Follow and Save state
  const [followingUsernames, setFollowingUsernames] = useState<string[]>([]);
  const [savedPostIds, setSavedPostIds] = useState<string[]>([]);
  useEffect(() => {
    const token = localStorage.getItem("jwtoken");
    if (!token) return;
    const headers = { Authorization: `Bearer ${token}` };
    fetch(`${import.meta.env.VITE_API}profile`, { headers })
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => { if (data?.user?.following) setFollowingUsernames(data.user.following.map((f: any) => f.username)); })
      .catch(() => {});
    fetch(`${import.meta.env.VITE_API}saved-posts/ids`, { headers })
      .then((r) => (r.ok ? r.json() : [])).then((ids) => Array.isArray(ids) && setSavedPostIds(ids)).catch(() => {});
  }, []);

  // Remember the scroll spot for Back
  useLayoutEffect(() => { // layout effect: stops before the next page can move the scroll
    const stopTracking = trackScrollY(scrollYRef);
    return () => {
      stopTracking();
      const cached = resultCache.get(initialQuery);
      if (cached) cached.scrollY = scrollYRef.current;
    };
  }, [initialQuery]);

  // Fetch results whenever the URL query changes
  useEffect(() => {
    if (!initialQuery) return;
    setQuery(initialQuery);

    const cached = resultCache.get(initialQuery);
    if (navigationType === "POP" && cached) {
      setResults(cached.results);
      const top = cached.scrollY;
      requestAnimationFrame(() => window.scrollTo({ top, behavior: "instant" as ScrollBehavior }));
      const again = setTimeout(() => window.scrollTo({ top, behavior: "instant" as ScrollBehavior }), 300); // after images settle
      return () => clearTimeout(again);
    }
    window.scrollTo({ top: 0, behavior: "instant" as ScrollBehavior });
    
    const fetchResults = async () => {
      setIsLoading(true);
      try {
        const token = localStorage.getItem("jwtoken");
        const res = await fetch(`${import.meta.env.VITE_API}search?q=${encodeURIComponent(initialQuery)}`, {
          headers: { "Authorization": `Bearer ${token}` }
        });
        if (res.ok) {
          const data = await res.json();
          setResults(data);
          resultCache.set(initialQuery, { results: data, scrollY: 0 });
        }
      } catch (error) {
        console.error("Explore Search Error:", error);
      } finally {
        setIsLoading(false);
      }
    };

    fetchResults();
  }, [initialQuery]);

  // Handle local search execution
  const handleSearch = (e: React.FormEvent) => {
    e.preventDefault();
    if (query.trim()) setSearchParams({ q: query.trim() });
  };

  // ==========================================
  // MOBILE SWIPE LOGIC
  // ==========================================
  const onTouchStart = (e: React.TouchEvent) => {
    setTouchEnd(null); // Reset touch end to prevent false positives
    setTouchStart(e.targetTouches[0].clientX);
  };

  const onTouchMove = (e: React.TouchEvent) => {
    setTouchEnd(e.targetTouches[0].clientX);
  };

  const handleTouchEnd = () => {
    if (!touchStart || !touchEnd) return;
    
    const distance = touchStart - touchEnd;
    const minSwipeDistance = 50; // Minimum pixel drag to register as a swipe
    const isLeftSwipe = distance > minSwipeDistance;
    const isRightSwipe = distance < -minSwipeDistance;
    
    const tabs = ["top", "accounts", "tags"] as const;
    const currentIndex = tabs.indexOf(activeTab);

    // Swiped left (Go to next tab)
    if (isLeftSwipe && currentIndex < tabs.length - 1) {
      setActiveTab(tabs[currentIndex + 1]);
    }
    // Swiped right (Go to previous tab)
    if (isRightSwipe && currentIndex > 0) {
      setActiveTab(tabs[currentIndex - 1]);
    }
  };

  return (
    <div className="max-w-2xl mx-auto pt-4 sm:pt-8 pb-24 px-4 sm:px-0 animate-in fade-in duration-500">
      <BackButton className="mb-4 -ml-1" />
      
      {/* Mobile Search Bar */}
      <form onSubmit={handleSearch} className="md:hidden relative mb-6">
        <Search className="absolute left-4 top-1/2 -translate-y-1/2 w-5 h-5 text-gray-400" />
        <input 
          type="text" 
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Search CuTe..."
          className="w-full bg-white border border-gray-200 rounded-full py-3 pl-12 pr-4 shadow-sm focus:outline-none focus:border-brand-blue focus:ring-1 focus:ring-brand-blue"
        />
      </form>

      {/* Tabs */}
      <div className="flex bg-white rounded-2xl shadow-sm border border-gray-100 p-1 mb-6">
        <button onClick={() => setActiveTab("top")} className={`flex-1 flex items-center justify-center gap-2 py-2.5 rounded-xl text-sm font-bold transition-all ${activeTab === "top" ? "bg-brand-blue/10 text-brand-blue" : "text-gray-500 hover:text-gray-900"}`}>
          <LayoutList className="w-4 h-4" /> Top
        </button>
        <button onClick={() => setActiveTab("accounts")} className={`flex-1 flex items-center justify-center gap-2 py-2.5 rounded-xl text-sm font-bold transition-all ${activeTab === "accounts" ? "bg-brand-blue/10 text-brand-blue" : "text-gray-500 hover:text-gray-900"}`}>
          <Users className="w-4 h-4" /> Accounts
        </button>
        <button onClick={() => setActiveTab("tags")} className={`flex-1 flex items-center justify-center gap-2 py-2.5 rounded-xl text-sm font-bold transition-all ${activeTab === "tags" ? "bg-brand-blue/10 text-brand-blue" : "text-gray-500 hover:text-gray-900"}`}>
          <Hash className="w-4 h-4" /> Tags
        </button>
      </div>

      {/* Loading State */}
      {isLoading && (
        <div className="flex justify-center py-20">
          <Loader2 className="w-10 h-10 animate-spin text-brand-orange" />
        </div>
      )}

      {/* Results Content (Wrapped with swipe touch listeners) */}
      {!isLoading && (
        <div 
          className="space-y-6 min-h-[60vh]"
          onTouchStart={onTouchStart}
          onTouchMove={onTouchMove}
          onTouchEnd={handleTouchEnd}
        >
          
          {/* ACCOUNTS VIEW */}
          {(activeTab === "accounts" || activeTab === "top") && results.users.length > 0 && (
            <div className="bg-white rounded-3xl shadow-sm border border-gray-100 overflow-hidden">
              <div className="px-5 py-4 border-b border-gray-100 bg-gray-50/50">
                <h3 className="font-bold text-gray-800">People</h3>
              </div>
              <div className="divide-y divide-gray-50">
                {results.users.map((u: any) => (
                  <Link key={u._id} to={`/profile/${u.username}`} className="flex items-center gap-4 p-4 hover:bg-slate-50 transition-colors">
                    <div className="w-12 h-12 rounded-full overflow-hidden bg-brand-orange/10 shrink-0">
                      {u.photo ? <img src={optimizeImage(u.photo)} className="w-full h-full object-cover" /> : <div className="w-full h-full flex items-center justify-center text-brand-orange font-bold">{u.name?.charAt(0)}</div>}
                    </div>
                    <div>
                      <h4 className="font-bold text-gray-900">{u.name}</h4>
                      <p className="text-sm text-gray-500">@{u.username}</p>
                    </div>
                  </Link>
                ))}
              </div>
            </div>
          )}

          {/* POSTS / TAGS VIEW */}
          {(activeTab === "tags" || activeTab === "top") && results.posts.length > 0 && (
            <div className="space-y-4">
              {activeTab === "top" && <h3 className="font-bold text-gray-800 px-2 mt-4">Top Posts</h3>}
              {results.posts.map((post: any) => (
                <PostCard 
                  key={post._id} 
                  post={post} 
                  currentUser={currentUser} 
                  followingUsernames={followingUsernames}
                  defaultIsSaved={savedPostIds.includes(post._id)}
                />
              ))}
            </div>
          )}

          {/* EMPTY STATE */}
          {!isLoading && results.users.length === 0 && results.posts.length === 0 && initialQuery && (
            <div className="text-center py-20 pointer-events-none">
              <div className="w-20 h-20 bg-gray-100 rounded-full flex items-center justify-center mx-auto mb-4">
                <Search className="w-10 h-10 text-gray-400" />
              </div>
              <h3 className="text-xl font-bold text-gray-800 mb-2">No results found</h3>
              <p className="text-gray-500">We couldn't find anything matching "{initialQuery}".</p>
            </div>
          )}

        </div>
      )}
    </div>
  );
}