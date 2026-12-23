import { useState, useEffect, useRef } from "react";
import { createPortal } from "react-dom";
import Muialert from "./Muialert";
import { Loader2, Edit3, X, Globe, Clock, CheckCircle2, ArrowUp, ArrowDown, RotateCw } from "lucide-react";
import { useSmartFeed } from "../utils/useSmartFeed";
import { usePullToRefresh, PULL_TRIGGER_PX } from "../utils/usePullToRefresh";
import { UserData } from "../App";
import PostCard from "./PostCard"; 
import RichTextEditor from "./LazyRichTextEditor";
import SocialLengthCounter, { socialLimitError, editSocialProblem } from "./SocialLengthCounter"; 

interface CuteFeedProps {
  userData: UserData;
  refreshTrigger?: number;
}

const toLocalDatetimeInput = (dateString: string) => {
  if (!dateString) return "";
  const d = new Date(dateString);
  const offset = d.getTimezoneOffset() * 60000;
  return new Date(d.getTime() - offset).toISOString().slice(0, 16);
};

const CuteFeed = ({ refreshTrigger }: CuteFeedProps) => {
  const { mode, posts, setPosts, dividerIndex, end, loadingMore, error, newCount, loadMore, reset, trackCard } = useSmartFeed(refreshTrigger);
  const isLoading = mode === "loading" || (posts.length === 0 && loadingMore);
  
  const [savedPostIds, setSavedPostIds] = useState<string[]>([]);
  const [followingUsernames, setFollowingUsernames] = useState<string[]>([]);
  
  const [alert, setAlert] = useState({ show: false, message: "", type: "success" as "success" | "error" });

  // EDIT MODAL STATES
  const [postToEdit, setPostToEdit] = useState<any | null>(null);
  const [editContent, setEditContent] = useState("");
  const [editSchedule, setEditSchedule] = useState("");
  const [editPostToLinkedIn, setEditPostToLinkedIn] = useState(false);
  const [editSyncTimes, setEditSyncTimes] = useState(true);
  const [editLinkedinSchedule, setEditLinkedinSchedule] = useState("");
  const [editPostToFacebook, setEditPostToFacebook] = useState(false);
  const [editFacebookSchedule, setEditFacebookSchedule] = useState("");

  useEffect(() => {
    if (postToEdit) {
      const prevOverflow = document.body.style.overflow;
      document.body.style.overflow = "hidden";
      return () => { document.body.style.overflow = prevOverflow; };
    }
  }, [postToEdit]);

  // Saved posts and who the user follows (for the buttons on each card)
  useEffect(() => {
    const token = localStorage.getItem("jwtoken");
    const headers = { "Authorization": `Bearer ${token}` };
    fetch(`${import.meta.env.VITE_API}saved-posts/ids`, { headers })
      .then((r) => (r.ok ? r.json() : [])).then(setSavedPostIds).catch(() => {});
    fetch(`${import.meta.env.VITE_API}profile`, { headers })
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => { if (data?.user?.following) setFollowingUsernames(data.user.following.map((f: any) => f.username)); })
      .catch(() => {});
  }, [refreshTrigger]);

  // Load the next 5 when the second-to-last card comes near the screen
  const prefetchRef = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    if (mode !== "smart" || end || !prefetchRef.current) return;
    const observer = new IntersectionObserver((entries) => {
      if (entries.some((e) => e.isIntersecting)) loadMore();
    }, { rootMargin: "300px 0px" });
    observer.observe(prefetchRef.current);
    return () => observer.disconnect();
  }, [mode, end, posts.length, loadMore]);

  const showNewPosts = () => {
    window.scrollTo({ top: 0, behavior: "smooth" });
    reset();
  };

  // Pull down at the top of the feed (phones, tablets) for a fresh feed
  const pull = usePullToRefresh(() => {
    window.scrollTo({ top: 0, behavior: "instant" as ScrollBehavior });
    reset();
  }, !postToEdit);
  const pullIndicator = pull > 0 && createPortal(
    <div className="fixed inset-x-0 top-16 md:top-20 short:top-14 z-40 flex justify-center pointer-events-none" aria-hidden="true">
      <div
        className="w-10 h-10 rounded-full bg-white shadow-lg border border-gray-100 flex items-center justify-center text-brand-orange"
        style={{ transform: `translateY(${pull - 30}px)`, opacity: Math.min(1, pull / 30) }}
      >
        {pull >= PULL_TRIGGER_PX
          ? <RotateCw className="w-5 h-5" />
          : <ArrowDown className="w-5 h-5" style={{ transform: `rotate(${(pull / PULL_TRIGGER_PX) * 180}deg)` }} />}
      </div>
    </div>,
    document.body
  );

  const handleDeletePost = async (postId: string) => {
    if (!window.confirm("Are you sure you want to delete this post?")) return;
    
    const originalPosts = [...posts];
    setPosts(prev => prev.filter(p => p._id !== postId));

    try {
      const token = localStorage.getItem("jwtoken");
      const res = await fetch(`${import.meta.env.VITE_API}posts/${postId}`, { method: "DELETE", headers: { "Authorization": `Bearer ${token}` } });
      if (!res.ok) throw new Error("Failed to delete");
    } catch (err) {
      console.error("Failed to delete", err);
      setPosts(originalPosts); 
      setAlert({ show: true, message: "Failed to delete post", type: "error" });
    }
  };

  const handleEditClick = (post: any) => {
    setEditContent(post.content); 
    
    const cuteTime = post.distribution?.cute?.scheduledFor;
    const liTime = post.distribution?.linkedin?.scheduledFor;
    const isLiActive = post.distribution?.linkedin?.status && post.distribution?.linkedin?.status !== 'unselected';

    setEditSchedule(cuteTime ? toLocalDatetimeInput(cuteTime) : "");
    setEditLinkedinSchedule(liTime ? toLocalDatetimeInput(liTime) : "");
    setEditPostToLinkedIn(!!isLiActive);
    const fbTime = post.distribution?.facebook?.scheduledFor;
    const isFbActive = post.distribution?.facebook?.status && post.distribution?.facebook?.status !== 'unselected';
    setEditFacebookSchedule(fbTime ? toLocalDatetimeInput(fbTime) : "");
    setEditPostToFacebook(!!isFbActive);
    setEditSyncTimes((!liTime || cuteTime === liTime) && (!fbTime || cuteTime === fbTime));
    
    setPostToEdit(post); 
  };

  // Copies already on LinkedIn or Facebook get the edited text too, so both are counted.
  const editLimitTargets = {
    linkedin: editPostToLinkedIn,
    facebook: editPostToFacebook
  };
  const editTooLong = !!socialLimitError(editContent, editLimitTargets);

  const saveEdit = async () => {
    if (!postToEdit) return;
    try {
      const tooLong = socialLimitError(editContent, editLimitTargets);
      if (tooLong) throw new Error(tooLong);
      const token = localStorage.getItem("jwtoken");

      const distribution = {
        cute: {
          status: editSchedule && new Date(editSchedule) > new Date() ? 'scheduled' : 'posted',
          scheduledFor: editSchedule ? new Date(editSchedule).toISOString() : null
        },
        linkedin: editPostToLinkedIn ? {
          status: (editSyncTimes ? editSchedule : editLinkedinSchedule) && new Date(editSyncTimes ? editSchedule : editLinkedinSchedule) > new Date() ? 'scheduled' : 'posted',
          scheduledFor: editSyncTimes 
            ? (editSchedule ? new Date(editSchedule).toISOString() : null)
            : (editLinkedinSchedule ? new Date(editLinkedinSchedule).toISOString() : null)
        } : { status: 'unselected' },
        facebook: editPostToFacebook ? {
          status: (editSyncTimes ? editSchedule : editFacebookSchedule) && new Date(editSyncTimes ? editSchedule : editFacebookSchedule) > new Date() ? 'scheduled' : 'posted',
          scheduledFor: editSyncTimes
            ? (editSchedule ? new Date(editSchedule).toISOString() : null)
            : (editFacebookSchedule ? new Date(editFacebookSchedule).toISOString() : null)
        } : { status: 'unselected' }
      };

      const res = await fetch(`${import.meta.env.VITE_API}posts/${postToEdit._id}`, {
        method: "PUT",
        headers: { "Authorization": `Bearer ${token}`, "Content-Type": "application/json" },
        body: JSON.stringify({ 
          content: editContent,
          scheduledFor: editSchedule ? new Date(editSchedule).toISOString() : null,
          status: editSchedule && new Date(editSchedule) > new Date() ? "scheduled" : "published",
          distribution
        })
      });

      if (res.ok) {
        const updatedPost = await res.json();
        setPosts(posts.map(p => p._id === postToEdit._id ? updatedPost : p));
        setPostToEdit(null); 
        const problem = editSocialProblem(postToEdit, updatedPost);
        setAlert(problem
          ? { show: true, message: problem, type: "error" }
          : { show: true, message: "Post updated successfully", type: "success" });
      } else {
        const data = await res.json().catch(() => ({}));
        throw new Error(data.error || data.message || "Failed to update post.");
      }
    } catch (error: any) { 
      setAlert({ show: true, message: error?.message || "Failed to update post.", type: "error" }); 
    }
  };

  if (isLoading) return <div className="flex justify-center items-center h-64 text-brand-orange"><Loader2 className="w-10 h-10 animate-spin" /></div>;
  if (error && posts.length === 0) return <div className="text-center text-red-500 font-medium py-10">{error}</div>;

  // "All caught up" line: compact header when the feed opens with nothing new
  const CaughtUp = ({ compact }: { compact?: boolean }) => (
    <div className={`flex items-center gap-3 px-4 ${compact ? "py-3" : "py-6 sm:py-4"}`}>
      <div className="flex-1 h-px bg-gray-200" />
      <div className="flex flex-col items-center text-center">
        <span className="flex items-center gap-1.5 text-sm font-bold text-green-600">
          <CheckCircle2 className="w-4 h-4" /> You're all caught up
        </span>
        {!end || dividerIndex! < posts.length ? (
          <span className="text-xs text-gray-400 mt-0.5">{compact ? "Nothing new yet. Revisiting earlier posts" : "Revisiting earlier posts below"}</span>
        ) : (
          <span className="text-xs text-gray-400 mt-0.5">You've seen every post for now</span>
        )}
      </div>
      <div className="flex-1 h-px bg-gray-200" />
    </div>
  );

  return (
    <div className="w-full max-w-2xl mx-auto space-y-0 sm:space-y-6 py-0 sm:py-6 pb-20 sm:px-4 relative">
      {pullIndicator}
      {newCount > 0 && (
        <div className="sticky top-3 z-20 flex justify-center pointer-events-none">
          <button
            type="button"
            onClick={showNewPosts}
            className="pointer-events-auto flex items-center gap-1.5 bg-brand-blue text-white text-sm font-bold px-4 py-2 rounded-full shadow-lg hover:bg-blue-600 transition"
          >
            <ArrowUp className="w-4 h-4" /> {newCount === 1 ? "1 new post" : `${newCount} new posts`}
          </button>
        </div>
      )}

      {posts.length === 0 ? (
        <div className="text-center text-gray-400 py-10 font-display text-xl">No posts yet. Be the first to share something cute!</div>
      ) : (
        posts.map((post, index) => (
          <div key={post._id}>
            {mode === "smart" && dividerIndex === index && <CaughtUp compact={index === 0} />}
            {mode === "smart" && !end && index === Math.max(0, posts.length - 2) && <div ref={prefetchRef} aria-hidden="true" />}
            <PostCard 
              post={post} 
              defaultIsSaved={savedPostIds.includes(post._id)} 
              followingUsernames={followingUsernames}
              onDelete={handleDeletePost}
              onEdit={handleEditClick}
              cardRef={mode === "smart" ? trackCard : undefined}
            />
          </div>
        ))
      )}

      {mode === "smart" && posts.length > 0 && (
        <>
          {loadingMore && <div className="flex justify-center py-6 text-brand-orange"><Loader2 className="w-6 h-6 animate-spin" /></div>}
          {error && !loadingMore && (
            <div className="text-center py-6">
              <button type="button" onClick={loadMore} className="text-sm font-bold text-brand-blue hover:underline">Couldn't load more. Tap to try again</button>
            </div>
          )}
          {end && dividerIndex === posts.length && <CaughtUp />}
          {end && dividerIndex !== posts.length && (
            <p className="text-center text-xs text-gray-400 py-8">You've reached the end. Come back later for new posts.</p>
          )}
        </>
      )}

      {/* PORTALED RICH TEXT EDIT MODAL */}
      {postToEdit && createPortal(
        <div className="fixed inset-0 z-[9999] flex items-center justify-center p-3 sm:p-4 bg-black/60 backdrop-blur-sm" onClick={() => setPostToEdit(null)}>
          <div className="bg-white rounded-2xl sm:rounded-3xl shadow-2xl w-full max-w-3xl max-h-[90dvh] flex flex-col overflow-hidden" onClick={e => e.stopPropagation()}>
            <div className="p-4 border-b border-gray-100 flex justify-between items-center bg-slate-50 shrink-0">
              <h3 className="text-base sm:text-lg font-display font-bold text-gray-800 flex items-center gap-2"><Edit3 size={18} className="text-brand-blue" /> Edit {postToEdit.status === "scheduled" ? "Scheduled Post" : "Post"}</h3>
              <button onClick={() => setPostToEdit(null)} className="p-1.5 text-gray-400 hover:text-red-500 hover:bg-red-50 rounded-full transition"><X size={20} /></button>
            </div>
            <div className="p-4 sm:p-6 space-y-4 overflow-y-auto custom-scrollbar flex-1 min-h-0">
              <div className="border border-brand-orange/50 rounded-xl overflow-hidden h-[42dvh] sm:h-[340px] min-h-[220px] flex flex-col">
                <RichTextEditor value={editContent} onChange={(html) => setEditContent(html)} showToolbar={true} />
              </div>
              <SocialLengthCounter html={editContent} linkedin={editLimitTargets.linkedin} facebook={editLimitTargets.facebook} className="-mt-2" />
              
              {postToEdit.status === "scheduled" && (
                <div className="p-4 bg-gray-50 border border-gray-200 rounded-xl space-y-4 shrink-0">
                  <div className="flex items-center justify-between">
                    <span className="text-sm font-bold text-[#0A66C2] flex items-center gap-2">
                      <Globe className="w-4 h-4" /> Cross-post to LinkedIn
                    </span>
                    <input type="checkbox" checked={editPostToLinkedIn} onChange={(e) => setEditPostToLinkedIn(e.target.checked)} className="w-4 h-4 accent-[#0A66C2]" />
                  </div>

                  <div className="flex items-center justify-between">
                    <span className="text-sm font-bold text-[#1877F2] flex items-center gap-2">
                      <Globe className="w-4 h-4" /> Cross-post to Facebook
                    </span>
                    <input type="checkbox" checked={editPostToFacebook} onChange={(e) => setEditPostToFacebook(e.target.checked)} className="w-4 h-4 accent-[#1877F2]" />
                  </div>
                  
                  {(editPostToLinkedIn || editPostToFacebook) && (
                    <div className="flex items-center justify-between bg-blue-50/50 p-2 rounded-lg">
                      <span className="text-xs font-semibold text-gray-600">Same time for all platforms</span>
                      <input type="checkbox" checked={editSyncTimes} onChange={(e) => setEditSyncTimes(e.target.checked)} className="w-4 h-4 accent-brand-blue" />
                    </div>
                  )}
                </div>
              )}
              
              <div className="p-4 bg-blue-50 border border-blue-100 rounded-xl space-y-4 shrink-0">
                <div>
                  <label className="block text-xs font-bold text-brand-blue uppercase tracking-widest mb-2 flex items-center gap-2">
                    <Clock size={14}/> 
                    {postToEdit.status === "scheduled" 
                      ? `Reschedule CuTe Feed ${!editSyncTimes && (editPostToLinkedIn || editPostToFacebook) ? "(Separate)" : ""}` 
                      : "Convert to Scheduled Post"}
                  </label>
                  <input type="datetime-local" value={editSchedule} onChange={(e) => setEditSchedule(e.target.value)} min={toLocalDatetimeInput(new Date().toISOString())} className="w-full bg-white border border-gray-200 rounded-xl px-4 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-brand-blue" />
                </div>

                {!editSyncTimes && editPostToLinkedIn && postToEdit.status === "scheduled" && (
                  <div>
                     <label className="block text-xs font-bold text-[#0A66C2] uppercase tracking-widest mb-2 flex items-center gap-2">
                       <Clock size={14}/> Reschedule LinkedIn
                     </label>
                     <input type="datetime-local" value={editLinkedinSchedule} onChange={(e) => setEditLinkedinSchedule(e.target.value)} min={toLocalDatetimeInput(new Date().toISOString())} className="w-full bg-white border border-gray-200 rounded-xl px-4 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-[#0A66C2]" />
                  </div>
                )}
                {!editSyncTimes && editPostToFacebook && postToEdit.status === "scheduled" && (
                  <div>
                     <label className="block text-xs font-bold text-[#1877F2] uppercase tracking-widest mb-2 flex items-center gap-2">
                       <Clock size={14}/> Reschedule Facebook
                     </label>
                     <input type="datetime-local" value={editFacebookSchedule} onChange={(e) => setEditFacebookSchedule(e.target.value)} min={toLocalDatetimeInput(new Date().toISOString())} className="w-full bg-white border border-gray-200 rounded-xl px-4 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-[#1877F2]" />
                  </div>
                )}
              </div>
            </div>
            <div className="p-4 border-t border-gray-100 bg-slate-50 flex justify-end gap-3 shrink-0">
              <button onClick={() => setPostToEdit(null)} className="px-5 py-2.5 rounded-xl text-sm font-bold text-gray-500 hover:bg-gray-200 transition">Cancel</button>
              <button onClick={saveEdit} disabled={editTooLong} className="px-5 py-2.5 rounded-xl text-sm font-bold text-white bg-brand-blue hover:bg-blue-600 shadow-md shadow-blue-200 transition disabled:opacity-50 disabled:cursor-not-allowed">Save Changes</button>
            </div>
          </div>
        </div>,
        document.body
      )}

      {alert.show && createPortal(
        <div className="fixed bottom-24 left-1/2 -translate-x-1/2 z-[10000]">
          <Muialert message={alert.message} severity={alert.type} onClose={() => setAlert({ ...alert, show: false })} />
        </div>,
        document.body
      )}
    </div>
  );
};

export default CuteFeed;
