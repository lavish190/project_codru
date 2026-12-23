import { useState, useEffect, useRef } from "react";
import { createPortal } from "react-dom";
import { useNavigate, useSearchParams, useLocation } from "react-router-dom";
import { Loader2, Trash2, Edit3, X, Eye, Clock, FileText, CheckCircle2, ChevronLeft, Globe, Rss, PenLine } from "lucide-react";
import PostRenderer from "./PostRenderer"; 
import RichTextEditor from "./LazyRichTextEditor";
import SocialLengthCounter, { socialLimitError, editSocialProblem } from "./SocialLengthCounter"; 
import PostCard from "./PostCard"; 
import Muialert from "./Muialert";
import { optimizeImage } from "../utils/image";
import PageHeader, { headerButtonPrimary } from "./PageHeader";
import EmptyState from "./EmptyState";

interface MyPostsProps {
  preloadedPosts?: any[] | null;
  isOwner?: boolean;
  isPublicProfile?: boolean; 
  onPostsUpdate?: (posts: any[]) => void; 
}

const toLocalDatetimeInput = (dateString: string) => {
  if (!dateString) return "";
  const d = new Date(dateString);
  const offset = d.getTimezoneOffset() * 60000;
  return new Date(d.getTime() - offset).toISOString().slice(0, 16);
};

const formatDate = (dateString: string, includeTime: boolean = false) => {
  const options: Intl.DateTimeFormatOptions = { 
    day: '2-digit', month: '2-digit', year: 'numeric',
    ...(includeTime && { hour: '2-digit', minute: '2-digit' })
  };
  return new Date(dateString).toLocaleString('en-GB', options);
};

const MyPosts = ({ 
  preloadedPosts, 
  isOwner = true, 
  isPublicProfile = !!preloadedPosts && !isOwner, 
  onPostsUpdate 
}: MyPostsProps) => {
  const [posts, setPosts] = useState<any[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [savedPostIds, setSavedPostIds] = useState<string[]>([]);
  const navigate = useNavigate();
  const currentUserId = localStorage.getItem("userId");

  // --- TABS & VIEWS ---
  const [activeTab, setActiveTab] = useState<"published" | "scheduled" | "drafts">("published");
  // On someone's profile, tapping a post opens the list at that post. It is its own page
  // (?post=<id>), so the Back button (browser, phone or mouse) returns to the grid.
  const [searchParams, setSearchParams] = useSearchParams();
  const location = useLocation();
  const startPostId = isPublicProfile ? searchParams.get("post") : null;
  const viewMode: "grid" | "feed" = startPostId ? "feed" : "grid";
  const lastOpenedRef = useRef<string | null>(null);
  const openPost = (postId: string) => {
    lastOpenedRef.current = postId;
    const next = new URLSearchParams(searchParams);
    next.set("post", postId);
    setSearchParams(next, { state: { openedFromGrid: true } });
  };
  const backToGrid = () => {
    if ((location.state as any)?.openedFromGrid) navigate(-1);
    else {
      const next = new URLSearchParams(searchParams);
      next.delete("post");
      setSearchParams(next, { replace: true });
    }
  };

  const [localDraft, setLocalDraft] = useState<string | null>(null);
  const [localDraftSchedule, setLocalDraftSchedule] = useState<string | null>(null);

  // --- MODAL STATES ---
  const [postToDelete, setPostToDelete] = useState<string | null>(null);
  const [postToPreview, setPostToPreview] = useState<any | null>(null);
  const [postToEdit, setPostToEdit] = useState<any | null>(null);
  const [editContent, setEditContent] = useState("");
  const [editSchedule, setEditSchedule] = useState("");
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [editPostToLinkedIn, setEditPostToLinkedIn] = useState(false);
  const [editSyncTimes, setEditSyncTimes] = useState(true);
  const [editLinkedinSchedule, setEditLinkedinSchedule] = useState("");
  const [editPostToFacebook, setEditPostToFacebook] = useState(false);
  const [editFacebookSchedule, setEditFacebookSchedule] = useState("");

  const isLoggedIn = !!localStorage.getItem("jwtoken");

  // Lock background page scroll while any modal is open
  useEffect(() => {
    const hasOpenModal = !!(postToDelete || postToPreview || postToEdit);
    if (hasOpenModal) {
      const prevOverflow = document.body.style.overflow;
      document.body.style.overflow = "hidden";
      return () => { document.body.style.overflow = prevOverflow; };
    }
  }, [postToDelete, postToPreview, postToEdit]);

  useEffect(() => {
    if (currentUserId) {
      setLocalDraft(localStorage.getItem(`cute_post_draft_${currentUserId}`));
      setLocalDraftSchedule(localStorage.getItem(`cute_post_schedule_draft_${currentUserId}`));
    }

    const fetchInitialData = async () => {
      const token = localStorage.getItem("jwtoken");
      const headers = token ? { "Authorization": `Bearer ${token}` } : {};

      try {
        if (isLoggedIn) {
          const savedRes = await fetch(`${import.meta.env.VITE_API}saved-posts/ids`, { headers });
          if (savedRes.ok) setSavedPostIds(await savedRes.json());
        }

        if (preloadedPosts !== undefined && preloadedPosts !== null) {
          setPosts(preloadedPosts);
        } else {
          const res = await fetch(`${import.meta.env.VITE_API}my-posts`, { headers });
          if (res.ok) {
            const data = await res.json();
            const finalData = Array.isArray(data) ? data : (data.posts || data.blogs || []);
            setPosts(finalData);
            if (onPostsUpdate) onPostsUpdate(finalData);
          }
        }
      } catch (error) {
        console.error("Dashboard error:", error);
      } finally {
        setIsLoading(false);
      }
    };

    fetchInitialData();
  }, [currentUserId, preloadedPosts, isLoggedIn]); 

  const publishedPosts = posts.filter(p => p.status !== "scheduled");
  const scheduledPosts = posts.filter(p => p.status === "scheduled");

  useEffect(() => {
    if (isLoading) return;
    if (viewMode === "feed" && startPostId) {
      lastOpenedRef.current = startPostId;
      setTimeout(() => {
        document.getElementById(`feed-post-${startPostId}`)?.scrollIntoView({ behavior: "instant" as ScrollBehavior, block: "start" });
      }, 50);
    } else if (viewMode === "grid" && lastOpenedRef.current) {
      // back on the grid: show the post the user had opened
      const id = lastOpenedRef.current;
      setTimeout(() => {
        document.getElementById(`grid-post-${id}`)?.scrollIntoView({ behavior: "instant" as ScrollBehavior, block: "center" });
      }, 50);
    }
  }, [viewMode, startPostId, isLoading]);

  const handleDeletePost = (postId: string) => {
    setPostToDelete(postId);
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

  const confirmDelete = async () => {
    if (!postToDelete) return;
    const originalPosts = [...posts];
    
    const updatedPosts = posts.filter(p => p._id !== postToDelete);
    setPosts(updatedPosts);
    if (onPostsUpdate) onPostsUpdate(updatedPosts); 
    
    const targetId = postToDelete;
    setPostToDelete(null);
    try {
      const token = localStorage.getItem("jwtoken");
      const res = await fetch(`${import.meta.env.VITE_API}posts/${targetId}`, { method: "DELETE", headers: { "Authorization": `Bearer ${token}` } });
      if (!res.ok) throw new Error("Failed to delete");
    } catch (error: any) {
      setErrorMsg("Failed to delete post. Please try again.");
      setPosts(originalPosts); 
      if (onPostsUpdate) onPostsUpdate(originalPosts); 
    }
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
        const newPosts = posts.map(p => p._id === postToEdit._id ? updatedPost : p);
        setPosts(newPosts);
        if (onPostsUpdate) onPostsUpdate(newPosts);
        const problem = editSocialProblem(postToEdit, updatedPost);
        if (problem) setErrorMsg(problem);
        setPostToEdit(null); 
      } else {
        const data = await res.json().catch(() => ({}));
        throw new Error(data.error || data.message || "Failed to update post.");
      }
    } catch (error: any) { setErrorMsg(error?.message || "Failed to update post."); }
  };

  if (isLoading) return <div className="flex justify-center p-10"><Loader2 className="w-8 h-8 animate-spin text-brand-orange" /></div>;

  return (
    <div className="w-full relative space-y-6">
      {errorMsg && createPortal(
        <div className="fixed bottom-24 left-1/2 -translate-x-1/2 z-[10000]">
          <Muialert message={errorMsg} severity="error" onClose={() => setErrorMsg(null)} />
        </div>,
        document.body
      )}
      
      {isOwner && !isPublicProfile && viewMode === "grid" && (
        <PageHeader
          icon={<Rss />}
          title="My Posts"
          subtitle="What you've shared on the CuTe feed"
          actions={<button type="button" onClick={() => navigate("/")} className={headerButtonPrimary}><PenLine size={16} /> New post</button>}
          className="mb-5!"
        />
      )}

      {/* TABS NAVIGATION (Hidden in Feed View) */}
      {isOwner && viewMode === "grid" && (
        <div className="flex gap-1.5 sm:gap-4 border-b border-gray-100 pb-3 overflow-x-auto overscroll-x-contain custom-scrollbar whitespace-nowrap">
          <button onClick={() => setActiveTab("published")} className={`flex items-center gap-1.5 sm:gap-2 font-bold text-sm sm:text-base px-3 sm:px-4 py-2 rounded-xl transition shrink-0 ${activeTab === "published" ? "bg-brand-blue text-white" : "text-gray-500 hover:bg-gray-50"}`}>
            <CheckCircle2 size={16} /> Published ({publishedPosts.length})
          </button>
          <button onClick={() => setActiveTab("scheduled")} className={`flex items-center gap-1.5 sm:gap-2 font-bold text-sm sm:text-base px-3 sm:px-4 py-2 rounded-xl transition shrink-0 ${activeTab === "scheduled" ? "bg-brand-orange text-white" : "text-gray-500 hover:bg-gray-50"}`}>
            <Clock size={16} /> Scheduled ({scheduledPosts.length})
          </button>
          <button onClick={() => setActiveTab("drafts")} className={`flex items-center gap-1.5 sm:gap-2 font-bold text-sm sm:text-base px-3 sm:px-4 py-2 rounded-xl transition shrink-0 ${activeTab === "drafts" ? "bg-slate-700 text-white" : "text-gray-500 hover:bg-gray-50"}`}>
            <FileText size={16} /> Drafts ({localDraft ? 1 : 0})
          </button>
        </div>
      )}

      {/* DRAFTS TAB */}
      {activeTab === "drafts" && viewMode === "grid" && isOwner && (
        localDraft ? (
          <div className="bg-white rounded-2xl border border-gray-100 shadow-sm p-4 sm:p-6 flex flex-col gap-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="font-bold text-gray-800 flex items-center gap-2"><FileText className="text-brand-orange" size={20}/> Unsaved Local Draft</h3>
              {localDraftSchedule && <span className="text-xs font-bold text-brand-blue bg-blue-50 px-3 py-1 rounded-full">Scheduled: {formatDate(localDraftSchedule, true)}</span>}
            </div>
            <div className="bg-slate-50 p-4 rounded-xl max-h-40 overflow-hidden relative">
              <PostRenderer content={localDraft} />
              <div className="absolute bottom-0 left-0 right-0 h-12 bg-linear-to-t from-slate-50 to-transparent"></div>
            </div>
            <div className="flex flex-col sm:flex-row justify-end gap-3 mt-2">
              <button onClick={() => { localStorage.removeItem(`cute_post_draft_${currentUserId}`); setLocalDraft(null); }} className="px-4 py-2 text-sm font-bold text-red-500 hover:bg-red-50 rounded-xl transition">Discard Draft</button>
              <button onClick={() => navigate("/")} className="px-4 py-2 text-sm font-bold bg-brand-orange text-white rounded-xl shadow-md hover:bg-orange-600 transition">Continue Editing in Feed</button>
            </div>
          </div>
        ) : (
          <EmptyState icon={<FileText />} title="No drafts" text="A post you start in the feed and don't send is kept here, on this device." />
        )
      )}

      {/* Nothing to show yet */}
      {viewMode === "grid" && !isLoading && (activeTab === "published" || activeTab === "scheduled") &&
        (activeTab === "published" ? publishedPosts : scheduledPosts).length === 0 && (
        isPublicProfile || !isOwner ? (
          <EmptyState icon={<Rss />} title="No posts yet" text="When they share something on the CuTe feed, it shows up here." />
        ) : activeTab === "published" ? (
          <EmptyState
            icon={<Rss />}
            title="You haven't posted yet"
            text="Share a thought, a question or a class moment with the CuTe community."
            action={<button type="button" onClick={() => navigate("/")} className={headerButtonPrimary}><PenLine size={16} /> Write your first post</button>}
          />
        ) : (
          <EmptyState icon={<Clock />} title="Nothing scheduled" text="Pick a time with the clock on the Post button and the post waits here until then." />
        )
      )}

      {/* GRID VIEW */}
      {viewMode === "grid" && (activeTab === "published" || activeTab === "scheduled") && (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4 sm:gap-6 animate-in fade-in duration-300">
          {(activeTab === "published" ? publishedPosts : scheduledPosts).map((post: any) => {
            const coverImg = post.images?.[0] || post.imageUrl;
            return (
              <div 
                key={post._id} 
                id={`grid-post-${post._id}`}
                onClick={() => {
                  if (isPublicProfile) openPost(post._id);
                }}
                className={`group bg-white rounded-2xl border border-gray-100 shadow-sm transition-all overflow-hidden h-64 relative flex flex-col ${isPublicProfile ? 'cursor-pointer hover:shadow-lg' : ''}`}
              >
                {isOwner && (
                  <div className="absolute top-3 right-3 z-20 flex gap-2 opacity-100 lg:opacity-0 lg:group-hover:opacity-100 transition-opacity">
                    <button onClick={(e) => { e.stopPropagation(); setPostToPreview(post); }} className="p-2 bg-white/95 backdrop-blur-md hover:bg-white text-gray-700 hover:text-green-500 rounded-full shadow-md transition transform hover:scale-105 active:scale-95" title="Preview Post">
                      <Eye size={16} />
                    </button>
                    <button 
                      onClick={(e) => { e.stopPropagation(); handleEditClick(post); }} 
                      className="p-2 bg-white/95 backdrop-blur-md hover:bg-white text-gray-700 hover:text-brand-blue rounded-full shadow-md transition transform hover:scale-105 active:scale-95" 
                      title="Edit Post"
                    >
                      <Edit3 size={16} />
                    </button>
                    <button onClick={(e) => { e.stopPropagation(); handleDeletePost(post._id); }} className="p-2 bg-white/95 backdrop-blur-md hover:bg-white text-gray-700 hover:text-red-500 rounded-full shadow-md transition transform hover:scale-105 active:scale-95" title="Delete Post">
                      <Trash2 size={16} />
                    </button>
                  </div>
                )}

                {coverImg ? (
                  <div className="flex-1 relative overflow-hidden bg-gray-100">
                    <img src={optimizeImage(coverImg)} className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-700" alt="post" />
                    <div className="absolute inset-0 bg-linear-to-t from-black/60 via-transparent to-transparent"></div>
                    <div className="absolute bottom-3 left-3 right-3 text-white text-sm font-medium line-clamp-2 drop-shadow-md pointer-events-none">
                       <PostRenderer content={post.content} className="text-white" />
                    </div>
                  </div>
                ) : (
                  <div className="flex-1 p-4 sm:p-6 flex flex-col overflow-hidden bg-slate-50 relative pointer-events-none">
                    <div className="scale-75 origin-top-left w-[133%]">
                      <PostRenderer content={post.content} />
                    </div>
                  </div>
                )}
                
                <div className="h-12 bg-white border-t border-gray-100 flex items-center justify-between px-4 text-xs font-bold text-gray-500 relative z-10 shrink-0">
                  <span className={activeTab === "scheduled" ? "text-brand-orange" : ""}>
                    {activeTab === "scheduled" ? `⏳ ${formatDate(post.scheduledFor, true)}` : formatDate(post.createdAt)}
                  </span>
                  {activeTab === "published" && (
                    <div className="flex gap-4">
                      <span className="flex items-center gap-1">❤️ {post.likes || 0}</span>
                      <span className="flex items-center gap-1">💬 {post.comments?.length || 0}</span>
                    </div>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* FEED VIEW */}
      {viewMode === "feed" && isPublicProfile && (
        <div className="animate-in slide-in-from-bottom-4 duration-300">
          <div className="sticky top-16 md:top-20 z-50 bg-slate-50/90 backdrop-blur-md py-4 border-b border-gray-100 mb-6 flex items-center justify-between px-2">
            <button 
              onClick={backToGrid}
              className="flex items-center gap-1.5 font-bold text-gray-600 hover:text-brand-blue transition-colors px-3 py-1.5 rounded-full hover:bg-white border border-transparent hover:border-gray-200"
            >
              <ChevronLeft size={20} /> Back to Grid
            </button>
            <span className="text-xs font-bold text-gray-400 uppercase tracking-wider pr-2">
              {activeTab} Posts
            </span>
          </div>
          
          <div className="max-w-2xl mx-auto space-y-6 pb-20">
            {(activeTab === "published" ? publishedPosts : scheduledPosts).map((post: any) => (
              <div key={post._id} id={`feed-post-${post._id}`} className="scroll-mt-36 md:scroll-mt-44">
                <PostCard 
                  post={post} 
                  defaultIsSaved={savedPostIds.includes(post._id)} 
                  followingUsernames={[post.userId?.username]}
                  onDelete={handleDeletePost} 
                  onEdit={handleEditClick}    
                />
              </div>
            ))}
          </div>
        </div>
      )}

      {/* PORTALED DELETE CONFIRMATION MODAL (Escapes Dashboard stacking context -> sits above z-1000 mobile nav) */}
      {postToDelete && createPortal(
        <div className="fixed inset-0 z-[9999] flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm" onClick={() => setPostToDelete(null)}>
          <div className="bg-white rounded-3xl shadow-2xl max-w-sm w-full p-6 text-center" onClick={e => e.stopPropagation()}>
            <div className="w-14 h-14 bg-red-50 text-red-500 rounded-full flex items-center justify-center mx-auto mb-4">
              <Trash2 size={24} />
            </div>
            <h3 className="text-xl font-bold text-gray-900 mb-2">Delete Post?</h3>
            <p className="text-gray-500 text-sm mb-6">This action cannot be undone. Are you sure you want to delete this post?</p>
            <div className="flex gap-3">
              <button onClick={() => setPostToDelete(null)} className="flex-1 py-3 rounded-xl font-bold text-gray-600 bg-gray-100 hover:bg-gray-200 transition">Cancel</button>
              <button onClick={confirmDelete} className="flex-1 py-3 rounded-xl font-bold text-white bg-red-500 hover:bg-red-600 shadow-md shadow-red-200 transition">Delete</button>
            </div>
          </div>
        </div>,
        document.body
      )}

      {/* PORTALED PREVIEW MODAL */}
      {postToPreview && createPortal(
        <div className="fixed inset-0 z-[9999] flex items-center justify-center p-3 sm:p-4 bg-black/60 backdrop-blur-sm" onClick={() => setPostToPreview(null)}>
          <div className="bg-white rounded-2xl sm:rounded-3xl shadow-2xl w-full max-w-2xl max-h-[90dvh] flex flex-col overflow-hidden" onClick={e => e.stopPropagation()}>
            <div className="p-4 border-b border-gray-100 flex justify-between items-center bg-white shrink-0">
              <h3 className="font-bold text-gray-800 flex items-center gap-2"><Eye size={18} className="text-brand-blue"/> Feed Preview</h3>
              <button onClick={() => setPostToPreview(null)} className="p-2 text-gray-400 hover:text-red-500 hover:bg-red-50 rounded-full transition"><X size={20} /></button>
            </div>
            <div className="p-4 sm:p-6 overflow-y-auto custom-scrollbar">
              <div className="border border-gray-100 rounded-2xl overflow-hidden shadow-sm">
                {(postToPreview.images?.[0] || postToPreview.imageUrl) && (
                  <div className="w-full max-h-96 bg-gray-50 flex items-center justify-center overflow-hidden">
                    <img src={optimizeImage(postToPreview.images?.[0] || postToPreview.imageUrl)} className="w-full h-full object-contain" alt="preview" />
                  </div>
                )}
                <div className="p-4"><PostRenderer content={postToPreview.content} /></div>
              </div>
            </div>
          </div>
        </div>,
        document.body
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
              {/* Bounded height keeps toolbar & mobile Shift+Enter pinned and prevents outer-modal scroll jumps */}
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
    </div>
  );
};

export default MyPosts;
