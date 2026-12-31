import { useState, useRef, useEffect } from "react";
import { Link, useNavigate } from "react-router-dom";
import { Heart, MessageCircle, Share2, Bookmark, MoreHorizontal, UserPlus, Trash2, Edit2, ChevronLeft, ChevronRight } from "lucide-react";
import PostRenderer from "./PostRenderer";
import CommentItem from "./CommentItem";
import { optimizeImage } from "../utils/image";

export default function PostCard({ 
  post: initialPost, 
  isSingleView = false,
  onDelete, 
  onEdit,   
  defaultIsSaved = false, 
  followingUsernames = [],
  cardRef
}: any) {
  const navigate = useNavigate();
  
  // 🚨 SMART STATE
  const [localPost, setLocalPost] = useState(initialPost);
  const [isSavedByMe, setIsSavedByMe] = useState(defaultIsSaved);
  
  // 🚨 FOLLOW STATE
  const [isFollowing, setIsFollowing] = useState(followingUsernames.includes(initialPost?.userId?.username));
  
  const currentUserId = localStorage.getItem("userId");
  const currentUsername = localStorage.getItem("Username");
  // Read when the comments open, so a photo saved after this card first rendered still shows
  const [myPhoto, setMyPhoto] = useState(() => localStorage.getItem("Photo") || "");
  const [myName, setMyName] = useState(() => localStorage.getItem("Name") || "");
  const [myPhotoFailed, setMyPhotoFailed] = useState(false);
  const isLoggedIn = !!localStorage.getItem("jwtoken");

  const [showMenu, setShowMenu] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);
  const [activeImageIndex, setActiveImageIndex] = useState(0);
  const [showComments, setShowComments] = useState(isSingleView);
  useEffect(() => {
    if (!showComments) return;
    const photo = localStorage.getItem("Photo") || "";
    if (photo !== myPhoto) { setMyPhoto(photo); setMyPhotoFailed(false); }
    setMyName(localStorage.getItem("Name") || "");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [showComments]);
  const [commentText, setCommentText] = useState("");

  const isLikedByMe = localPost.likedBy?.some((u: any) => (u._id || u) === currentUserId);
  const isMyPost = localPost.userId?._id === currentUserId;

  useEffect(() => { setLocalPost(initialPost); }, [initialPost]);
  useEffect(() => { setIsSavedByMe(defaultIsSaved); }, [defaultIsSaved]);
  useEffect(() => { setIsFollowing(followingUsernames.includes(initialPost?.userId?.username)); }, [followingUsernames, initialPost]);

  // 🚨 SMART API FUNCTIONS
  const handleLike = async () => {
    if (!isLoggedIn) return; 

    setLocalPost((prev: any) => {
      const isLiked = prev.likedBy?.some((u: any) => (u._id || u) === currentUserId);
      return {
        ...prev,
        likes: isLiked ? Math.max(0, prev.likes - 1) : prev.likes + 1,
        likedBy: isLiked ? prev.likedBy.filter((u: any) => (u._id || u) !== currentUserId) : [...(prev.likedBy || []), currentUserId]
      };
    });

    try {
      const token = localStorage.getItem("jwtoken");
      await fetch(`${import.meta.env.VITE_API}posts/${localPost._id}/like`, { method: "POST", headers: { "Authorization": `Bearer ${token}` } });
    } catch (error) {
      console.error("Failed to like", error);
    }
  };

  const handleSave = async () => {
    if (!isLoggedIn) return;
    setIsSavedByMe(!isSavedByMe); 
    try {
      const token = localStorage.getItem("jwtoken");
      await fetch(`${import.meta.env.VITE_API}posts/${localPost._id}/save`, { method: "POST", headers: { "Authorization": `Bearer ${token}` } });
    } catch (error) {
      console.error("Failed to save", error);
    }
  };

  // 🚨 NEW: Smart Follow Handler
  const handleFollow = async () => {
    if (!isLoggedIn) return;
    setIsFollowing(true); // Optimistic UI update
    
    try {
      const token = localStorage.getItem("jwtoken");
      const res = await fetch(`${import.meta.env.VITE_API}follow`, {
        method: "POST",
        headers: { "Content-Type": "application/json", "Authorization": `Bearer ${token}` },
        body: JSON.stringify({ currentUserId: currentUsername, targetUserId: localPost.userId?.username })
      });
      if (!res.ok) throw new Error("Failed to follow");
    } catch (error) {
      setIsFollowing(false); // Rollback on fail
      console.error("Failed to follow user", error);
    }
  };

  const handleCommentSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!commentText.trim() || !isLoggedIn) return;

    try {
      const token = localStorage.getItem("jwtoken");
      const res = await fetch(`${import.meta.env.VITE_API}posts/${localPost._id}/comments`, {
        method: "POST",
        headers: { "Content-Type": "application/json", "Authorization": `Bearer ${token}` },
        body: JSON.stringify({ text: commentText })
      });
      if (res.ok) {
        const data = await res.json();
        setLocalPost({ ...localPost, comments: data.comments, commentsPartial: false }); 
        setCommentText("");
      }
    } catch (error) {
      console.error("Failed to comment", error);
    }
  };

  const handleCommentVote = async (postId: string, commentId: string) => {
    if (!isLoggedIn) return;
    try {
      const token = localStorage.getItem("jwtoken");
      const res = await fetch(`${import.meta.env.VITE_API}posts/${postId}/comments/${commentId}/like`, {
        method: "POST",
        headers: { "Authorization": `Bearer ${token}` }
      });
      if (res.ok) {
        const data = await res.json();
        setLocalPost({ ...localPost, comments: data.comments, commentsPartial: false });
      }
    } catch (error) {
      console.error("Failed to vote on comment", error);
    }
  };

  const handleCommentReply = async (postId: string, parentId: string, text: string) => {
    if (!text.trim() || !isLoggedIn) return;
    try {
      const token = localStorage.getItem("jwtoken");
      const res = await fetch(`${import.meta.env.VITE_API}posts/${postId}/comments`, {
        method: "POST",
        headers: { "Content-Type": "application/json", "Authorization": `Bearer ${token}` },
        body: JSON.stringify({ text, parentId })
      });
      if (res.ok) {
        const data = await res.json();
        setLocalPost({ ...localPost, comments: data.comments, commentsPartial: false });
      }
    } catch (error) {
      console.error("Failed to reply to comment", error);
    }
  };

  const handleCommentDelete = async (postId: string, commentId: string) => {
    if (!window.confirm("Delete this comment?")) return;
    try {
      const token = localStorage.getItem("jwtoken");
      const res = await fetch(`${import.meta.env.VITE_API}posts/${postId}/comments/${commentId}`, {
        method: "DELETE",
        headers: { "Authorization": `Bearer ${token}` }
      });
      if (res.ok) {
        const data = await res.json();
        setLocalPost({ ...localPost, comments: data.comments, commentsPartial: false });
      }
    } catch (error) {
      console.error("Failed to delete comment", error);
    }
  };

  // Says if it was saved, so the comment can keep the typed text when it wasn't
  const handleCommentEdit = async (postId: string, commentId: string, text: string) => {
    try {
      const res = await fetch(`${import.meta.env.VITE_API}posts/${postId}/comments/${commentId}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json", "Authorization": `Bearer ${localStorage.getItem("jwtoken")}` },
        body: JSON.stringify({ text })
      });
      if (!res.ok) return false;
      const data = await res.json();
      setLocalPost((prev: any) => ({ ...prev, comments: data.comments, commentsPartial: false }));
      return true;
    } catch (error) {
      console.error("Failed to edit comment", error);
      return false;
    }
  };

  // The smart feed sends only the comment count and one top comment; the full thread
  // loads the first time comments are opened.
  const [loadingComments, setLoadingComments] = useState(false);
  const commentTotal = localPost.commentsPartial ? (localPost.commentCount || 0) : (localPost.comments?.length || 0);
  const openComments = async () => {
    const next = !showComments;
    setShowComments(next);
    if (!next || !localPost.commentsPartial || loadingComments) return;
    setLoadingComments(true);
    try {
      const res = await fetch(`${import.meta.env.VITE_API}posts/single/${localPost._id}`);
      if (res.ok) {
        const full = await res.json();
        setLocalPost((prev: any) => ({ ...prev, comments: full.comments || [], commentsPartial: false }));
      }
    } catch (error) {
      console.error("Failed to load comments", error);
    } finally {
      setLoadingComments(false);
    }
  };

  const handleShare = () => {
    navigator.clipboard.writeText(`https://curiousteamlearning.com/post/${localPost.slug || localPost._id}.html`);
    alert("Link copied!");
    const token = localStorage.getItem("jwtoken");
    if (token) {
      fetch(`${import.meta.env.VITE_API}posts/${localPost._id}/share`, { method: "POST", headers: { "Authorization": `Bearer ${token}` } }).catch(() => {});
    }
  };

  const timeAgo = (dateString: string) => {
    if (!dateString) return "";
    const date = new Date(dateString);
    const now = new Date();
    const seconds = Math.floor((now.getTime() - date.getTime()) / 1000);
    
    if (seconds < 60) return "Just now";
    const minutes = Math.floor(seconds / 60);
    if (minutes < 60) return `${minutes}m`;
    const hours = Math.floor(minutes / 60);
    if (hours < 24) return `${hours}h`;
    const days = Math.floor(hours / 24);
    if (days < 7) return `${days}d`;
    const weeks = Math.floor(days / 7);
    if (weeks < 52) return `${weeks}w`;
    const years = Math.floor(weeks / 52);
    return `${years}y`;
  };

  const images = localPost.images?.length > 0 ? localPost.images : (localPost.imageUrl ? [localPost.imageUrl] : []);

  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(event.target as Node)) {
        setShowMenu(false);
      }
    };
    if (showMenu) document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, [showMenu]);

  return (
    <article ref={cardRef} data-post-id={localPost._id} className={`bg-white sm:rounded-3xl shadow-sm sm:border border-y border-gray-100 overflow-hidden mb-2 sm:mb-6 ${isSingleView ? "w-full border-x" : "-mx-4 sm:mx-0"}`}>
      
      {/* 1. Header */}
      <div className="flex items-center justify-between p-3 sm:p-4">
        <div className="flex items-center gap-3">
          <Link to={`/profile/${localPost.userId?.username}`} className="w-10 h-10 rounded-full overflow-hidden border border-gray-100 shrink-0">
            {localPost.userId?.photo ? <img src={optimizeImage(localPost.userId.photo)} className="w-full h-full object-cover" /> : <div className="w-full h-full bg-brand-orange text-white flex items-center justify-center font-bold">{localPost.userId?.name?.charAt(0)}</div>}
          </Link>
          <div className="leading-tight">
            <Link to={`/profile/${localPost.userId?.username}`} className="font-bold text-gray-900 text-sm hover:underline">{localPost.userId?.name}</Link>
            <div className="flex items-center text-xs text-gray-500 gap-1">
              <span>@{localPost.userId?.username}</span>
              <span>{timeAgo(localPost.createdAt)}</span>
            </div>
          </div>
        </div>

        <div className="flex items-center gap-2">
          {/* 🚨 Updated Follow Button Logic */}
          {!isMyPost && !isFollowing && (
             <button onClick={handleFollow} className="hidden sm:flex items-center gap-1 bg-brand-blue/10 text-brand-blue hover:bg-brand-blue hover:text-white px-3 py-1.5 rounded-full text-xs font-bold transition-colors">
               <UserPlus className="w-3.5 h-3.5" /> Follow
             </button>
          )}
          {isMyPost && (
            <div className="relative" ref={menuRef}>
              <button onClick={(e) => { e.stopPropagation(); setShowMenu(!showMenu); }} className="text-gray-400 p-2 rounded-full hover:bg-gray-50"><MoreHorizontal className="w-5 h-5" /></button>
              {showMenu && (
                <div className="absolute right-0 mt-1 w-36 bg-white rounded-2xl shadow-xl border border-gray-100 py-1 z-20 overflow-hidden">
                  {onEdit && (
                    <button 
                      onClick={(e) => { 
                        e.stopPropagation(); 
                        setShowMenu(false); 
                        onEdit(localPost); 
                      }} 
                      className="w-full flex items-center gap-2 px-4 py-2.5 text-sm text-gray-700 hover:bg-gray-50 font-medium"
                    >
                      <Edit2 className="w-4 h-4" /> Edit Post
                    </button>
                  )}
                  {onDelete && (
                    <button 
                      onClick={(e) => {
                        e.stopPropagation();
                        setShowMenu(false);
                        onDelete(localPost._id);
                      }} 
                      className="w-full flex items-center gap-2 px-4 py-2.5 text-sm text-red-500 hover:bg-red-50 font-medium"
                    >
                      <Trash2 className="w-4 h-4" /> Delete Post
                    </button>
                  )}
                </div>
              )}
            </div>
          )}
        </div>
      </div>

      {/* 2. Content */}
      <div className="px-3 sm:px-4 pb-2">
        <PostRenderer content={localPost.content} />
      </div>

      {/* 3. Media Carousel */}
      {images.length > 0 && (
        <div className="relative w-full bg-gray-50 flex items-center justify-center group border-y border-gray-50">
          <img src={optimizeImage(images[activeImageIndex])} alt="Post media" className="w-full h-auto max-h-[70vh] object-contain" />
          
          {images.length > 1 && (
            <>
              <div className="absolute top-3 right-3 bg-black/50 text-white text-xs font-bold px-2 py-1 rounded-full backdrop-blur-md">
                {activeImageIndex + 1}/{images.length}
              </div>
              {activeImageIndex > 0 && (
                <button onClick={(e) => { e.stopPropagation(); setActiveImageIndex(prev => prev - 1); }} className="absolute left-2 p-1.5 bg-white/80 hover:bg-white rounded-full shadow-sm opacity-0 sm:group-hover:opacity-100 transition-opacity"><ChevronLeft className="w-5 h-5 text-gray-800" /></button>
              )}
              {activeImageIndex < images.length - 1 && (
                <button onClick={(e) => { e.stopPropagation(); setActiveImageIndex(prev => prev + 1); }} className="absolute right-2 p-1.5 bg-white/80 hover:bg-white rounded-full shadow-sm opacity-0 sm:group-hover:opacity-100 transition-opacity"><ChevronRight className="w-5 h-5 text-gray-800" /></button>
              )}
            </>
          )}
        </div>
      )}

      {/* Smart feed nudge: one gentle, true hint per batch */}
      {localPost.nudge?.text && !showComments && (
        <div className="px-3 sm:px-4 pt-3 -mb-1">
          <button
            type="button"
            onClick={() => (localPost.nudge.type === "save" ? handleSave() : openComments())}
            className="inline-flex items-center gap-1 text-xs font-semibold text-brand-blue bg-blue-50 hover:bg-blue-100 px-3 py-1 rounded-full transition-colors"
          >
            {localPost.nudge.text}
          </button>
        </div>
      )}

      {/* 4. Action Bar */}
      <div className="px-3 sm:px-4 py-3 flex items-center justify-between">
        <div className="flex items-center gap-5 sm:gap-6">
          <button onClick={handleLike} className={`flex items-center gap-1.5 transition-colors group ${isLikedByMe ? "text-red-500" : "text-gray-600 hover:text-red-500"}`}>
            <Heart className="w-6 h-6 sm:w-7 sm:h-7 group-active:scale-75 transition-transform" fill={isLikedByMe ? "currentColor" : "none"} strokeWidth={1.5} />
            <span className="text-sm font-semibold">{localPost.likes || 0}</span>
          </button>
          
          <button onClick={() => isSingleView ? document.getElementById("comment-input")?.focus() : openComments()} className="flex items-center gap-1.5 text-gray-600 hover:text-brand-blue transition-colors group">
            <MessageCircle className="w-6 h-6 sm:w-7 sm:h-7 group-active:scale-75 transition-transform" strokeWidth={1.5} />
            <span className="text-sm font-semibold">{commentTotal}</span>
          </button>

          <button onClick={handleShare} className="text-gray-600 hover:text-green-500 transition-colors group">
            <Share2 className="w-5 h-5 sm:w-6 sm:h-6 group-active:scale-75 transition-transform" strokeWidth={1.5} />
          </button>
        </div>

        {images.length > 1 && (
          <div className="flex gap-1.5 absolute left-1/2 -translate-x-1/2 mt-1">
            {images.map((_, idx) => (
              <div key={idx} className={`w-1.5 h-1.5 rounded-full transition-colors ${idx === activeImageIndex ? 'bg-brand-blue' : 'bg-gray-300'}`} />
            ))}
          </div>
        )}

        <button onClick={handleSave} className={`transition-colors group ${isSavedByMe ? "text-brand-orange" : "text-gray-600 hover:text-brand-orange"}`}>
          <Bookmark className="w-6 h-6 sm:w-7 sm:h-7 group-active:scale-75 transition-transform" fill={isSavedByMe ? "currentColor" : "none"} strokeWidth={1.5} />
        </button>
      </div>

      {/* Top comment preview (smart feed) */}
      {!showComments && !isSingleView && localPost.commentsPartial && localPost.topComment && (
        <button type="button" onClick={openComments} className="block w-full text-left px-3 sm:px-4 pb-3 -mt-1">
          <p className="text-sm text-gray-700 line-clamp-2">
            <span className="font-semibold mr-1.5">{localPost.topComment.user?.name || localPost.topComment.user?.username || "Someone"}</span>
            {localPost.topComment.text}
          </p>
          {commentTotal > 1 && <span className="text-xs text-gray-400 font-medium">View all {commentTotal} comments</span>}
        </button>
      )}

      {/* 5. Comments Section */}
      {(showComments || isSingleView) && (
        <div className="px-3 sm:px-4 pb-4 bg-slate-50/50 border-t border-gray-50">
          
          <div className="space-y-4 mt-4 mb-2">
            {loadingComments ? (
              <p className="text-sm text-gray-400 text-center py-2">Loading comments...</p>
            ) : localPost.comments && localPost.comments.length > 0 ? (
              localPost.comments.map((comment: any) => (
                <CommentItem 
                  key={comment._id || Math.random().toString()} 
                  comment={comment} 
                  postId={localPost._id}
                  currentUserId={currentUserId}
                  onVote={handleCommentVote}
                  onReply={handleCommentReply}
                  onDelete={handleCommentDelete}
                  onEdit={handleCommentEdit}
                  isSubmitting={{}} 
                />
              ))
            ) : (
              <p className="text-sm text-gray-400 text-center py-2">No comments yet. Be the first to say something cute!</p>
            )}
          </div>

          <form onSubmit={handleCommentSubmit} className="mt-4 flex gap-2 items-center">
            {/* Your own photo (saved at login and after a photo change), or your first initial */}
            <div className="w-8 h-8 rounded-full overflow-hidden shrink-0 border border-gray-200 hidden sm:flex bg-brand-orange text-white items-center justify-center text-xs font-bold">
              {isLoggedIn && myPhoto && !myPhotoFailed ? (
                <img src={optimizeImage(myPhoto)} alt="You" className="w-full h-full object-cover" onError={() => setMyPhotoFailed(true)} />
              ) : (
                isLoggedIn ? (myName.charAt(0).toUpperCase() || "U") : "?"
              )}
            </div>
            <input 
              id="comment-input" 
              maxLength={2000}
              type="text" 
              placeholder={isLoggedIn ? "Add a cute comment..." : "Log in to comment..."} 
              value={commentText} 
              onChange={(e) => setCommentText(e.target.value)} 
              disabled={!isLoggedIn}
              className="flex-1 bg-white border border-gray-200 rounded-full px-4 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-brand-blue/50 disabled:bg-gray-50" 
            />
            <button type="submit" disabled={!commentText.trim() || !isLoggedIn} className="text-brand-blue font-bold text-sm px-2 disabled:opacity-50">Post</button>
          </form>
        </div>
      )}
    </article>
  );
}