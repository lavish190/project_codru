import React, { useState, useRef, useEffect, lazy, Suspense } from "react";
import { normalizeView, tabTitleFor, openCommunicationPortal, rememberSettingsTab } from "../utils/notificationLinks";
import { useNavigate, NavLink, useParams, useLocation, useMatch, useNavigationType, Outlet } from "react-router-dom";
import { List, ListItem, ListItemButton, ListItemText, ListItemIcon } from "@mui/material";
import { 
  Loader2, Pen, CalendarClock, ListChecks, User, 
  Settings, LogOut, TrendingUp, Backpack, Rss, ChevronDown,
  Home, Users, Bookmark, Lock,
  GraduationCap,
  UserCog,
  ShieldAlert, 
  Bell,
  Heart, 
  MessageCircle,
  Menu,
  Rocket,
  MessageSquare,
  X,
  Briefcase,
  LayoutDashboard,
  UserCircle,
  Zap,
  Plus,
  Mail,
  CalendarDays,
  FileText,
  Settings2,
  Globe, // 🚨 Added Globe icon for Integrations
  Lightbulb,
  Sprout
} from "lucide-react";

// 1. Keep universal components statically imported (everyone needs these instantly)
import Overview from './Overview';
import Profile from "./Profile";
import SettingsPanel from "./SettingsPanel";
import Notification from "./Notification";
import Navprofile from "./Navprofile";
import { signOutHere } from "../utils/accounts";
import MyPosts from "./MyPosts";
import SavedPosts from "./SavedPosts";
import Calendar from "./Calendar";
import Muialert from "./Muialert";
import { optimizeImage } from "../utils/image";
import { ROSTER_CHANGED_EVENT } from "../utils/apiCache";
import { ticksSaved } from "./syllabus/useSyllabuses";
import { UserData } from "../App";
import { AnimatePresence, motion } from "framer-motion";
import PageHeader, { headerButtonPrimary } from "./PageHeader";
import EmptyState from "./EmptyState";

// 2. LAZY LOAD Role-Specific Components (Users only download what they can access!)
const Admin = lazy(() => import("./Admin"));
const CRM = lazy(() => import("./CRM"));
const BulkEmails = lazy(() => import("./BulkEmails"));
const AdminAuditLog = lazy(() => import("./AdminAuditLog"));
const AdminInternship = lazy(() => import("./AdminInternship"));
const WhatsAppChat = lazy(() => import("./WhatsAppChat"));

const StudentManagement = lazy(() => import("./StudentManagement"));
const SyllabusTracker = lazy(() => import("./SyllabusTracker"));
const MyCourses = lazy(() => import("./MyCourses"));
const PlanetryPath = lazy(() => import("./PlanetryPath"));

const CounselorSchedule = lazy(() => import("./CounselorSchedule"));
const CounselorAdmissionsDesk = lazy(() => import("./CounselorAdmissionsDesk"));

const CreateBlog = lazy(() => import("./CreateBlog"));
const ManageBlogs = lazy(() => import("./ManageBlogs"));
const ManageProblems = lazy(() => import("./ManageProblems"));
const ExpertConnect = lazy(() => import("./ExpertConnect"));
const ChildProgress = lazy(() => import("./ChildProgress"));
const HandshakeDrawer = lazy(() => import("./HandshakeDrawer"));

// 🚨 LAZY LOAD INTEGRATIONS
const SocialIntegrations = lazy(() => import("./SocialIntegrations"));

interface DashboardProps {
  userData: UserData;
  setUserData: React.Dispatch<React.SetStateAction<UserData>>;
}

const Dashboard = ({ userData, setUserData }: DashboardProps) => {
  const location = useLocation();
  const arrived = useNavigationType();
  // The Syllabus Explorer is open over this page (App.tsx). Everything here waits as it is underneath.
  const exploring = Boolean(useMatch("/edit-syllabus/*"));
  const { section } = useParams();
  const navigate = useNavigate();
  const fileInputRef = useRef<HTMLInputElement>(null);

  // State
  const [alertMessage, setAlertMessage] = useState("");
  const [showAlert, setShowAlert] = useState(false);
  const [alertSeverity, setAlertSeverity] = useState<"success" | "error">("success");
  const [isUploading, setIsUploading] = useState(false);
  const [isRequesting, setIsRequesting] = useState(false);
  const [showNotifications, setShowNotifications] = useState(false);
  const [unreadCount, setUnreadCount] = useState(0);
  
  const [showProfile, setShowProfile] = useState(false);

  // State for the Freemium Modal
  const [showUnlockModal, setShowUnlockModal] = useState(false);
  const [isSidebarOpen, setIsSidebarOpen] = useState(false);

  // 1. Define who gets to see what
  const isStudent = userData.Role?.toLowerCase() === "student";
  const hasAdminOverride = (userData as any)?.socialOverride === true; 
  const isPremiumTeacher = userData.Role === "Teacher" && userData.isVerifiedStaff;
  const isUnverifiedTeacher = userData.Role === "Teacher" && !userData.isVerifiedStaff;
  const isParent = userData.Role === "Parent"; 
  const isVerifiedParent = isParent && userData.isVerifiedParent;
  const isUnverifiedParent = isParent && !userData.isVerifiedParent;
  const isCounselor = userData?.isCounselor;
  const [isTeamMember, setIsTeamMember] = useState(!!userData?.isAdmin);
  // Global State for Teachers to select a student
  const [teacherStudents, setTeacherStudents] = useState<any[]>([]);
  const [selectedStudentUsername, setSelectedStudentUsername] = useState<string | null>(location.state?.student || null);
  const myUsername = localStorage.getItem("Username") || localStorage.getItem("username");
  const [cachedMyPosts, setCachedMyPosts] = useState<any[] | null>(null);

  const [currentView, setCurrentView] = useState(() => {
    // coming back from LinkedIn/Facebook: open Integrations to confirm the connection
    if (new URLSearchParams(location.search).get("social_connect")) return "integrations";
    // Opened from a notification: React state (in-app) or ?view= (device notification)
    rememberSettingsTab(new URLSearchParams(location.search).get("view"));
    const linked = normalizeView(location.state?.targetView) || normalizeView(new URLSearchParams(location.search).get("view"));
    return linked || normalizeView(localStorage.getItem("currentView")) || "Overview";
  });

  const todayDate = new Date().toLocaleDateString('en-US', { 
    weekday: 'long', 
    month: 'short', 
    day: 'numeric' 
  });
  
  const [activeTab, setActiveTab] = useState(() => tabTitleFor(currentView));
  // The last link that opened a page here (a notification, a widget, the profile menu). Its page is
  // loaded again, also when it was open already: the link may be about something new on it.
  const [link, setLink] = useState(location.key);
  // Views this user may open (filled from the sidebar lists below) and whether the
  // async team check has finished, so we know the list is complete (RC3)
  const allowedViewsRef = useRef<string[]>([]);
  const [teamChecked, setTeamChecked] = useState(!!userData?.isAdmin);
  // A parent's child, linked through their admission. No linked child = no child page at all.
  const [linkedChild, setLinkedChild] = useState<{ firstName: string; username: string } | null>(null);
  const [childChecked, setChildChecked] = useState(false);

  const [overviewStats, setOverviewStats] = useState<any>(null);
  const [isOverviewLoading, setIsOverviewLoading] = useState(true);

  useEffect(() => {
    const checkTeamStatus = async () => {
      try {
        const currentUsername = localStorage.getItem("Username") || localStorage.getItem("username");
        if (!currentUsername) return;

        const res = await fetch(`${import.meta.env.VITE_API}team`);
        if (res.ok) {
          const team = await res.json();
          const inTeam = team.some((member: any) => member.username === currentUsername);
          setIsTeamMember(inTeam || !!userData?.isAdmin);
        }
      } catch (error) {
        console.error("Failed to verify team status", error);
      } finally {
        setTeamChecked(true);
      }
    };
    
    checkTeamStatus();
  }, [userData?.isAdmin, link]);

  useEffect(() => {
    if (!userData?._id) return;
    let cancelled = false;
    const checkLinkedChild = async () => {
      try {
        const res = await fetch(`${import.meta.env.VITE_API}api/parent/my-child`, {
          headers: { Authorization: `Bearer ${localStorage.getItem("jwtoken")}` },
        });
        const data = res.ok ? await res.json() : null;
        if (!cancelled) setLinkedChild(data?.linked ? { firstName: data.child?.firstName || "Child", username: data.child?.username || "" } : null);
      } catch {
        if (!cancelled) setLinkedChild(null);
      } finally {
        if (!cancelled) setChildChecked(true);
      }
    };
    checkLinkedChild();
    return () => { cancelled = true; };
  }, [userData?._id, link]);

  useEffect(() => {
    if (exploring || arrived === "POP") return; // Back, or the Explorer was closed: the page stays as it was
    const syncViewWithStorage = () => {
      const savedView = localStorage.getItem("currentView");
      const savedTab = localStorage.getItem("activeTab");
      const normalizedView = savedView === "Overview" ? "Overview" : savedView?.toLowerCase();

      if (normalizedView && normalizedView !== currentView) {
        setCurrentView(normalizedView);
        if (savedTab) setActiveTab(savedTab);
        setSelectedStudentUsername(null);
      }
    };
    syncViewWithStorage();
  }, [location]); 

  const openSyllabus = (username: string | null) => { // null = a teacher's Class Insights
    setSelectedStudentUsername(username);
    setCurrentView("syllabus");
    setActiveTab(tabTitleFor("syllabus"));
    localStorage.setItem("currentView", "syllabus");
    localStorage.setItem("activeTab", tabTitleFor("syllabus"));
  };

  // Loaded again each time the Overview opens or the Explorer over it closes, so its cards show
  // what was just changed (e.g. topics ticked in the Syllabus Tracker). The older numbers show meanwhile.
  useEffect(() => {
      if (currentView !== "Overview" || exploring) return;
      let left = false;
      const fetchOverviewData = async () => {
          try {
              await ticksSaved();
              const token = localStorage.getItem("jwtoken");
              const res = await fetch(`${import.meta.env.VITE_API}dashboard-overview`, {
                  headers: { "Authorization": `Bearer ${token}` }
              });
              if (res.ok) {
                  const stats = await res.json();
                  if (!left) setOverviewStats(stats);
              }
          } catch (err) {
              console.error("Overview fetch failed", err);
          } finally {
              if (!left) setIsOverviewLoading(false); 
          }
      };
      fetchOverviewData();
      return () => { left = true; };
  }, [userData.Role, currentView, exploring, link]);

  // Open the view a link asks for. The same rules serve the bell, the Settings history
  // and device notifications (utils/notificationLinks.ts): in-app links pass the view in
  // React state, device notifications in ?view=. ?portal= opens the Expert Connect chat.
  useEffect(() => {
    if (exploring) return;
    const queryParams = new URLSearchParams(location.search);
    const target = normalizeView(location.state?.targetView) || normalizeView(queryParams.get("view"));
    const portal = queryParams.get("portal");
    rememberSettingsTab(queryParams.get("view"));

    if (target) {
      setCurrentView(target);
      setActiveTab(tabTitleFor(target));
      localStorage.setItem("currentView", target);
      localStorage.setItem("activeTab", tabTitleFor(target));
      setSelectedStudentUsername(location.state?.student || queryParams.get("student") || null);
      if (link !== location.key) {
        setLink(location.key);
        setTeamChecked(!!userData?.isAdmin); // who may open this page is checked again first (RC3)
        setChildChecked(false);
      }
    }
    if (portal) {
      openCommunicationPortal(portal === "open" ? null : portal);
    }
    if (target || portal || queryParams.get("view")) {
      window.history.replaceState({}, document.title, "/dashboard");
    }
  }, [location.state, location.search]);

  useEffect(() => {
    if (isPremiumTeacher) {
      const fetchRoster = async () => {
        try {
          const token = localStorage.getItem("jwtoken");
          const teacherUsername = localStorage.getItem("Username");
          const res = await fetch(`${import.meta.env.VITE_API}my-students/${teacherUsername}`, {
            headers: { "Authorization": `Bearer ${token}` }
          });
          if (res.ok) {
            const data = await res.json();
            setTeacherStudents(data);
          }
        } catch (error) {
          console.error("Failed to fetch teacher roster globally:", error);
        }
      };
      fetchRoster();
      window.addEventListener(ROSTER_CHANGED_EVENT, fetchRoster);
      return () => window.removeEventListener(ROSTER_CHANGED_EVENT, fetchRoster);
    }
  }, [isPremiumTeacher, link]);

  const handleNavigation = React.useCallback((path: string) => navigate(path), [navigate]);

  const handlePhotoInput = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setIsUploading(true);
    try {
      const formData = new FormData();
      formData.append("file", file);
      formData.append("upload_preset", "cute_profiles"); 
      formData.append("cloud_name", "da6jhcsmm");       
      const cloudinaryRes = await fetch("https://api.cloudinary.com/v1_1/da6jhcsmm/image/upload", { method: "POST", body: formData });
      if (!cloudinaryRes.ok) throw new Error("Failed to upload to Cloudinary");
      const cloudinaryData = await cloudinaryRes.json();
      const secureUrl = cloudinaryData.secure_url;
      const dbRes = await fetch(`${import.meta.env.VITE_API}profile-edit`, {
        method: "POST",
        headers: { "Content-Type": "application/json", "Authorization": `Bearer ${localStorage.getItem("jwtoken")}` },
        body: JSON.stringify({ username: localStorage.getItem("Username"), photo: secureUrl }),
      });
      if (!dbRes.ok) throw new Error("Failed to update database");
      setUserData((prevData: any) => ({ ...prevData, Photo: secureUrl }));
      localStorage.setItem("Photo", secureUrl);
      setAlertSeverity("success");
      setAlertMessage("Profile picture updated!");
      setShowAlert(true);
    } catch (err: any) {
      setAlertSeverity("error");
      setAlertMessage(err.message || "Failed to update profile picture");
      setShowAlert(true);
    } finally {
      setIsUploading(false);
      if (fileInputRef.current) fileInputRef.current.value = "";
    }
  };

  // The profile menu, with everyone signed in on this device. It closes on any click outside it.
  const toggleAccounts = (e: React.MouseEvent) => {
    e.stopPropagation();
    setIsSidebarOpen(false);
    setShowProfile((open) => !open);
  };
  const greeting = (
    <button type="button" onClick={toggleAccounts} title="Switch account" className="mt-4 flex items-center gap-1 text-lg font-display font-bold text-brand-blue hover:text-brand-orange transition-colors">
      Hi, {userData.Name ? userData.Name.split(' ')[0] : "Explorer"}! <ChevronDown size={18} aria-hidden="true" />
    </button>
  );

  const SignOut = React.useCallback(() => { signOutHere("/"); }, []);

  const handleRequestApproval = async () => {
    setIsRequesting(true);
    try {
      const token = localStorage.getItem("jwtoken");
      const res = await fetch(`${import.meta.env.VITE_API}admin/request-staff-approval`, {
        method: "POST", 
        headers: { 
          "Content-Type": "application/json", 
          "Authorization": `Bearer ${token}` 
        }
      });
      
      const data = await res.json();
      
      if (res.ok) {
        setAlertSeverity("success"); 
        setAlertMessage(data.message); 
        setShowAlert(true);
        
        if (userData.Role === "Parent") {
          setUserData(prev => ({ ...prev, parentVerificationRequested: true }));
        } else {
          setUserData(prev => ({ ...prev, staffApprovalRequested: true }));
        }
        
        setTimeout(() => setShowUnlockModal(false), 2000); 
      } else {
        setAlertSeverity("error"); 
        setAlertMessage(data.error || "Failed to send request."); 
        setShowAlert(true);
      }
    } catch (error) {
      setAlertSeverity("error"); 
      setAlertMessage("Network error. Please try again later."); 
      setShowAlert(true);
    } finally {
      setIsRequesting(false);
    }
  };

  const getDrawerContent = React.useMemo(() => {
    const basicItems = [
      { text: "Home", icon: <Home size={22} />, path: "/", mobileHidden: true },
      { text: "Overview", icon: <LayoutDashboard size={22} />, view: "Overview" },
      { text: "Schedule", icon: <CalendarClock size={22} />, view: "schedule" },
      { text: "Syllabus Tracker", icon: <ListChecks size={22} />, view: "syllabus" },
      { text: "Profile", icon: <User size={22} />, view: "profile" },
      { text: "Settings", icon: <Settings size={22} />, view: "settings" },
    ];

    // 🚨 ADD INTEGRATIONS (Only for authorized users)
    if (!isStudent || hasAdminOverride) {
      basicItems.push({ text: "Integrations", icon: <Globe size={22} />, view: "integrations" });
    }

    // Add remaining basic items
    basicItems.push(
      { text: "My Posts", icon: <Rss size={22} />, view: "my-posts" },
      { text: "Saved Posts", icon: <Bookmark size={22} />, view: "saved-posts" }
    );

    const premiumItems = [];
    if (!isParent) {
      if (userData.Role === "Student" || isPremiumTeacher) {
        premiumItems.push({ text: "My Courses", icon: <Backpack size={22} />, view: "my-courses" });
      }
      if (userData.Role === "Student") premiumItems.push({ text: "Report", icon: <TrendingUp size={22} />, view: "report" });
      if (isPremiumTeacher) premiumItems.push({ text: "My Students", icon: <GraduationCap size={22} />, view: "management" });
    }

    const parentItems = [];
    if (linkedChild) {
      parentItems.push({ text: `${linkedChild.firstName}'s Progress`, icon: <Sprout size={22} />, view: "child-progress" });
    }
    if (isParent) {
      parentItems.push({ text: "The Village", icon: <Heart size={22} />, view: "the-village" });
      parentItems.push({ text: "Expert Connect", icon: <MessageCircle size={22} />, view: "expert-connect", isLocked: isUnverifiedParent });
    }

    const counselorItems = [];
    if (isCounselor) {
      counselorItems.push({ text: "My Schedule", icon: <CalendarDays size={22} />, view: "counselor-schedule" });
      counselorItems.push({ text: "Admissions Desk", icon: <Users size={22} />, view: "admissions-desk" });
    }

    const teamItems = [];
    if (isTeamMember) {
      teamItems.push({ text: "Publish Blog", icon: <FileText size={22} />, view: "create-blog" });
      teamItems.push({ text: "Manage Blogs", icon: <Settings2 size={22} />, view: "manage-blogs" });
      teamItems.push({ text: "Problems We Solve", icon: <Lightbulb size={22} />, view: "manage-problems" });
    }

    const adminItems = [];
    if (userData.isAdmin) {
      adminItems.push({ text: "Management", icon: <Briefcase size={22} />, view: "crm" });
      adminItems.push({ text: "WhatsApp CRM", icon: <MessageSquare size={22} />, view: "whatsapp-crm" });
      adminItems.push({ text: "Manage Users", icon: <UserCog size={22} />, view: "manage-users" });
      adminItems.push({ text: "Audit Log", icon: <ShieldAlert size={22} />, view: "admin-audit-log" });
      adminItems.push({ text: "Bulk Emails", icon: <Mail size={22} />, view: "bulk-emails" });
      adminItems.push({ text: "Internship Management", icon: <Zap size={22} />, view: "admin-internship" });
    }

    allowedViewsRef.current = [...basicItems, ...parentItems, ...premiumItems, ...counselorItems, ...teamItems, ...adminItems]
      .map((item: any) => item.view)
      .filter(Boolean);

    const renderListItem = (item: any) => {
      // RC4: highlight by the page shown, not the label (links set their own title)
      const isActive = !!item.view && currentView === item.view;
      return (
        <ListItem 
          disablePadding 
          key={item.text} 
          className={`mb-1 ${item.mobileHidden ? 'hidden md:block' : ''}`}
          sx={{ display: item.mobileHidden ? { xs: 'none', md: 'block' } : 'block' }}
        >
          <ListItemButton
            onClick={() => {
              if (item.path) { handleNavigation(item.path); } 
              else {
                setCurrentView(item.view); 
                setActiveTab(item.text);
                localStorage.setItem("currentView", item.view);
                localStorage.setItem("activeTab", item.text);
              }
              setIsSidebarOpen(false); 
            }}
            sx={{
              borderRadius: "12px",
              background: item.isLocked ? "linear-gradient(to bottom right, #fb7185, #e11d48)" : (isActive ? "#fff7ed" : "transparent"),
              color: item.isLocked ? "#ffffff" : (isActive ? "#ed7f23" : "#64748b"),
              "&:hover": { background: item.isLocked ? "linear-gradient(to bottom right, #f43f5e, #be123c)" : (isActive ? "#ffedd5" : "#f1f5f9") },
            }}
          >
            <ListItemIcon sx={{ color: "inherit", minWidth: "40px" }}>{item.icon}</ListItemIcon>
            <ListItemText 
              primary={
                <div className="flex items-center gap-2">
                  <span>{item.text}</span>
                  {item.isLocked && <Lock size={16} strokeWidth={2.5} className="opacity-90" />}
                </div>
              } 
              slotProps={{ 
                primary: { 
                  sx: {
                    fontWeight: isActive || item.isLocked ? 700 : 500, 
                    fontFamily: '"Arimo", sans-serif' 
                  }
                } 
              }}
            />
          </ListItemButton>
        </ListItem>
      );
    };

    const renderGroup = (title: string, items: any[], colorClass: string) => {
      if (items.length === 0) return null;
      return (
        <div className="mb-2">
          {title && (
            <div className="mt-4 mb-2 px-4 flex items-center gap-3">
              <p className={`text-[10px] font-black ${colorClass} uppercase tracking-widest whitespace-nowrap opacity-70`}>
                {title}
              </p>
              <div className="flex-1 h-px bg-slate-100"></div>
            </div>
          )}
          {items.map(renderListItem)}
        </div>
      );
    };

    return (
      <List className="flex-1 overflow-y-auto px-2 py-2 custom-scrollbar flex flex-col">
        {renderGroup("", basicItems, "")}
        {renderGroup("Guidance & Support", parentItems, "text-rose-400")}
        {renderGroup("Academy Tools", premiumItems, "text-slate-400")}
        {renderGroup("Counselor Tools", counselorItems, "text-[#ed7f23]")}
        {renderGroup("Marketing", teamItems, "text-purple-500")}
        {renderGroup("Admin Tools", adminItems, "text-brand-blue")}
        
        {isUnverifiedTeacher && (
          <div className="mt-6 mx-4 bg-linear-to-br from-brand-blue to-blue-600 rounded-2xl p-5 text-white text-center shadow-lg">
            <Lock className="mx-auto mb-2 opacity-80" size={24} />
            <p className="text-xs font-medium mb-3">Official educator tools</p>
            <button 
              onClick={() => { setShowUnlockModal(true); setIsSidebarOpen(false); }} 
              className="w-full bg-white text-brand-blue text-xs font-black py-2.5 rounded-xl active:scale-95 transition"
            >
              UNLOCK ACADEMY
            </button>
          </div>
        )}

        <ListItem disablePadding className="mt-auto pt-8 mb-4 px-2 hidden md:block">
          <ListItemButton onClick={SignOut} sx={{ borderRadius: "12px", color: "#e11d48", "&:hover": { backgroundColor: "#fff1f2" } }}>
            <ListItemIcon sx={{ color: "inherit", minWidth: "40px" }}><LogOut size={22} /></ListItemIcon>
            <ListItemText primary="Sign Out" slotProps={{ primary: { sx: { fontWeight: 700 } } }} />
          </ListItemButton>
        </ListItem>
      </List>
    );
  },[
    activeTab, currentView, isStudent, hasAdminOverride, // 🚨 Dependencies updated
    isPremiumTeacher, isUnverifiedTeacher, isParent, isUnverifiedParent, 
    isCounselor, isTeamMember, userData.isAdmin, handleNavigation, SignOut, linkedChild
  ]);

  // RC3: a page this user can't open (admin link for a non-admin, a page saved before a
  // role change) would show an empty screen, so fall back to Overview. Waits until the
  // user and the team check have loaded, so a slow load never bounces a real page.
  useEffect(() => {
    if (!userData?._id || !teamChecked || !childChecked) return;
    if (currentView !== "Overview" && !allowedViewsRef.current.includes(currentView)) {
      setCurrentView("Overview");
      setActiveTab("Overview");
      localStorage.setItem("currentView", "Overview");
      localStorage.setItem("activeTab", "Overview");
    }
  }, [currentView, userData?._id, teamChecked, childChecked, getDrawerContent]);

  return (
    <>
    <div inert={exploring} className="fixed inset-0 flex h-dvh w-full bg-slate-50 overflow-hidden font-body overscroll-none">
      
      {/* DESKTOP SIDEBAR */}
      <div className="hidden md:flex relative w-72 bg-white border-r border-gray-100 flex-col shadow-lg shrink-0 z-110">
        <div className="h-20 flex items-center justify-center border-b border-gray-100">
          <NavLink to="/" className="cursor-pointer">
            <img src="/logo.svg" alt="CuTe Learning" className="w-26 drop-shadow-md transition transform hover:scale-105" draggable="false" />
          </NavLink>
        </div>

        <div className="flex flex-col items-center py-8 border-b border-gray-100 relative">
          <div className="relative group mx-auto w-20 h-20">
            {isUploading && (
              <div className="absolute inset-0 bg-white/70 backdrop-blur-sm flex items-center justify-center z-10 rounded-full shadow-md border-4 border-white">
                <Loader2 className="w-6 h-6 text-brand-orange animate-spin" />
              </div>
            )}
            <button type="button" onClick={toggleAccounts} aria-label="Switch account" title="Switch account" className="block rounded-full">
              {userData.Photo ? (
                <img src={optimizeImage(userData.Photo)} alt="Profile" className="w-20 h-20 rounded-full shadow-md border-4 border-white object-cover" referrerPolicy="no-referrer" />
              ) : (
                <span className="w-20 h-20 rounded-full bg-brand-orange flex items-center justify-center text-white text-2xl font-bold shadow-md border-4 border-white">
                  {userData.Name ? userData.Name.charAt(0).toUpperCase() : "U"}
                </span>
              )}
            </button>
            <button onClick={() => fileInputRef.current?.click()} className="absolute bottom-0 right-0 bg-brand-blue text-white w-8 h-8 rounded-full flex items-center justify-center shadow-lg hover:bg-blue-700 transition transform hover:scale-110 z-20" title="Change Photo">
              <Pen className="w-3 h-3" />
            </button>
            <input type="file" ref={fileInputRef} className="hidden" onChange={handlePhotoInput} accept="image/*" />
          </div>
          {greeting}
          <p className="text-xs font-bold uppercase tracking-wider mt-1 text-gray-400">
            {userData.Role || "User"}
          </p>
        </div>

        <div className="flex-1 overflow-hidden flex flex-col mt-4">
          {getDrawerContent}
        </div>
      </div>

      {/* MAIN CONTENT AREA */}
      <div className="flex-1 overflow-hidden bg-slate-50 relative flex flex-col pb-16 short:pb-12 md:pb-0 rail:pb-0">
        
        {/* DYNAMIC HEADER */}
        <div className="h-48 md:h-56 bg-slate-900 absolute top-0 left-0 w-full rounded-b-[3rem] shadow-inner overflow-hidden z-0">
          <div className="absolute top-0 right-0 md:right-32 w-96 h-96 bg-brand-orange opacity-10 rounded-full blur-[80px] animate-nebula-drift" style={{ animationDelay: '0s' }}></div>
          <div className="absolute bottom-0 left-10 md:left-48 w-96 h-96 bg-brand-blue opacity-[0.15] rounded-full blur-[80px] animate-nebula-drift" style={{ animationDelay: '-20s', animationDirection: 'reverse' }}></div>
          <div className="absolute inset-0 opacity-30 pointer-events-none animate-star-pan" style={{
            backgroundImage: 'radial-gradient(1px 1px at 15% 25%, white, transparent), radial-gradient(1.5px 1.5px at 45% 65%, rgba(255,255,255,0.8), transparent), radial-gradient(1px 1px at 75% 15%, rgba(255,255,255,0.4), transparent), radial-gradient(2px 2px at 85% 75%, rgba(255,255,255,0.6), transparent), radial-gradient(1px 1px at 25% 85%, white, transparent)',
            backgroundSize: '130px 130px, 190px 190px, 230px 230px, 290px 290px, 110px 110px'
          }}></div>
          <div className="absolute z-10 animate-space-wander opacity-70">
            <Rocket size={32} className="text-white fill-white/5 drop-shadow-[0_0_8px_rgba(255,255,255,0.3)]" strokeWidth={1} />
            <div className="absolute -bottom-2 -left-2 w-6 h-6 bg-brand-orange rounded-full blur-md opacity-30 animate-thruster"></div>
          </div>

          <style>{`
            @keyframes star-pan { 0% { background-position: 0px 0px; } 100% { background-position: -500px 200px; } }
            .animate-star-pan { animation: star-pan 150s linear infinite; }
            @keyframes nebula-drift { 0% { transform: translate(0, 0) scale(1); opacity: 0.08; } 33% { transform: translate(40px, -40px) scale(1.1); opacity: 0.12; } 66% { transform: translate(-30px, 30px) scale(0.95); opacity: 0.05; } 100% { transform: translate(0, 0) scale(1); opacity: 0.08; } }
            .animate-nebula-drift { animation: nebula-drift 45s ease-in-out infinite; }
            @keyframes space-wander { 0% { transform: translate(5vw, 20px) rotate(15deg); } 20% { transform: translate(30vw, 80px) rotate(35deg); } 40% { transform: translate(65vw, 10px) rotate(5deg); } 60% { transform: translate(85vw, 90px) rotate(-15deg); } 80% { transform: translate(40vw, 50px) rotate(-5deg); } 100% { transform: translate(5vw, 20px) rotate(15deg); } }
            .animate-space-wander { animation: space-wander 60s ease-in-out infinite; }
            @keyframes thruster { 0%, 100% { transform: scale(1); opacity: 0.2; } 50% { transform: scale(1.1); opacity: 0.4; } }
            .animate-thruster { animation: thruster 4s ease-in-out infinite; }
          `}</style>
        </div>

        {/* TOP BAR */}
        <div className="absolute top-4 short:top-2 md:top-6 left-4 right-4 md:left-1/2 md:right-auto md:-translate-x-1/2 z-90 flex items-center justify-between md:justify-center">
          <button 
            onClick={() => setIsSidebarOpen(true)}
            className="md:hidden w-10 h-10 flex items-center justify-center bg-white/10 backdrop-blur-md border border-white/20 rounded-full text-white shadow-lg hover:bg-white/20 active:scale-95 transition-all"
          >
            <Menu size={20} strokeWidth={2.5} />
          </button>

          <div className="md:hidden flex items-center bg-white/10 backdrop-blur-md border border-white/20 px-4 py-1.5 rounded-full shadow-lg">
            <span className="text-[11px] font-bold tracking-wider text-white/90 drop-shadow-sm uppercase">{todayDate}</span>
          </div>

          <div className="w-10 md:hidden pointer-events-none"></div>

          <div className="hidden md:flex items-center gap-4 bg-white/10 hover:bg-white/15 backdrop-blur-md border border-white/20 px-6 py-2.5 rounded-full shadow-lg transition-all duration-300">
            <span className="text-sm font-medium text-white/90 tracking-wide drop-shadow-sm whitespace-nowrap">{todayDate}</span>
            <div className="w-px h-5 bg-white/30 rounded-full"></div>
            <button onClick={(e) => { e.stopPropagation(); setShowNotifications(!showNotifications); }} className="relative text-white hover:text-brand-orange hover:scale-110 transition-all" title="Notifications">
              <Bell size={20} className={unreadCount > 0 ? "animate-wiggle" : ""} />
              {unreadCount > 0 && <span className="absolute -top-1.5 -right-1.5 bg-brand-orange text-white text-[9px] font-black w-4 h-4 flex items-center justify-center rounded-full shadow-sm border border-brand-orange">{unreadCount > 9 ? "9+" : unreadCount}</span>}
            </button>
          </div>
        </div>
        
        <div className="absolute top-0 left-0 w-full flex justify-center z-1000 pointer-events-none">
          <div className="pointer-events-auto">
            <Notification 
              showNotifications={showNotifications} 
              setShowNotifications={setShowNotifications}
              closeNotification={() => setShowNotifications(false)}
              setUnreadCount={setUnreadCount} 
              customClasses="fixed bottom-[76px] short:bottom-14 short:max-h-[70vh] left-1/2 -translate-x-1/2 w-[92vw] max-w-sm rounded-2xl shadow-2xl rail:bottom-auto rail:top-20 rail:left-auto rail:right-22 rail:translate-x-0 rail:w-96 md:absolute md:bottom-auto md:top-20 md:left-1/2 md:-translate-x-1/2 md:w-96" 
            />
          </div>
        </div>
        
        <div className="relative z-0 px-0 pt-16 short:pt-12 pb-0 md:p-8 max-w-7xl mx-auto w-full mt-2 short:mt-0 md:mt-8 flex-1 flex flex-col min-h-0">
          
          {currentView === "my-courses" && !isParent && (
            <div className="mb-4 mx-4 md:mx-0 bg-white px-5 md:px-6 py-4 rounded-3xl shadow-sm border border-gray-100 shrink-0">
              <PageHeader icon={<Backpack />} title="My Courses" subtitle="Skill development courses" className="mb-0!" />
            </div>
          )}

          {/* Whose syllabus or courses to show: a teacher's students, or a parent's own and their child's */}
          {((isPremiumTeacher && ["syllabus", "my-courses"].includes(currentView)) || (linkedChild?.username && currentView === "syllabus")) && (
            <div className="mb-6 mx-4 md:mx-0 bg-white px-6 py-4 rounded-3xl shadow-sm border border-gray-100 flex items-center gap-4 overflow-x-auto overscroll-x-contain custom-scrollbar shrink-0">
              <span className="text-sm font-bold text-gray-400 uppercase tracking-wider whitespace-nowrap">Viewing:</span>
              <div className="flex items-center gap-2">
                {isPremiumTeacher && currentView === "syllabus" && (
                  <button onClick={() => setSelectedStudentUsername(null)} className={`flex items-center gap-2 px-4 py-2 rounded-full border transition whitespace-nowrap ${selectedStudentUsername === null ? 'border-brand-orange text-brand-orange bg-orange-50 font-bold' : 'border-gray-200 text-gray-500 font-medium hover:border-brand-orange hover:bg-orange-50/50'}`}>
                    <Zap size={16} /> Class Insights
                  </button>
                )}
                <button 
                  onClick={() => setSelectedStudentUsername(myUsername)} 
                  className={`flex items-center gap-2 px-4 py-2 rounded-full border transition whitespace-nowrap ${(selectedStudentUsername || (isPremiumTeacher ? null : myUsername)) === myUsername ? 'border-slate-900 text-slate-900 bg-slate-100 font-bold' : 'border-gray-200 text-gray-500 font-medium hover:border-slate-900 hover:bg-slate-50'}`}
                >
                  <UserCircle size={16} /> My {currentView === 'syllabus' ? 'Syllabus' : 'Courses'}
                </button>
                {linkedChild?.username && currentView === "syllabus" && (
                  <button onClick={() => setSelectedStudentUsername(linkedChild.username)} className={`flex items-center gap-2 px-4 py-2 rounded-full border transition whitespace-nowrap ${selectedStudentUsername === linkedChild.username ? 'border-brand-blue text-brand-blue bg-blue-50 font-bold' : 'border-gray-200 text-gray-500 font-medium hover:border-brand-blue hover:bg-blue-50/50'}`}>
                    <Sprout size={16} /> {linkedChild.firstName}
                  </button>
                )}
                {isPremiumTeacher && (
                  <>
                    <div className="w-px h-6 bg-gray-200 mx-2 shrink-0" />
                    {teacherStudents.length === 0 ? (
                      <span className="text-sm text-gray-400 italic px-2 whitespace-nowrap">No students in roster</span>
                    ) : (
                      teacherStudents.map(student => {
                        const isSelected = selectedStudentUsername === student.username;
                        return (
                          <button key={student.username} onClick={() => setSelectedStudentUsername(student.username)} className={`flex items-center gap-2 px-3 py-1.5 rounded-full border transition whitespace-nowrap ${isSelected ? 'border-brand-blue bg-blue-50 shadow-sm' : 'border-gray-200 hover:border-brand-blue hover:bg-blue-50/50'}`}>
                            <div className={`w-7 h-7 rounded-full flex items-center justify-center text-xs font-bold overflow-hidden ${isSelected ? 'bg-brand-blue text-white border-2 border-brand-blue' : 'bg-brand-blue/10 text-brand-blue'}`}>
                              {student.photo || student.Photo ? <img src={optimizeImage(student.photo || student.Photo)} alt={student.name} className="w-full h-full object-cover" /> : (student.name ? student.name.charAt(0).toUpperCase() : 'U')}
                            </div>
                            <span className={`text-sm ${isSelected ? 'font-bold text-brand-blue' : 'font-medium text-gray-700'}`}>{student.name ? student.name.split(' ')[0] : student.username}</span>
                          </button>
                        );
                      })
                    )}
                    <div className="w-px h-6 bg-gray-200 mx-1 shrink-0" />
                    <button 
                      onClick={() => {
                        setCurrentView("management");
                        setActiveTab("Management");
                        localStorage.setItem("currentView", "management");
                        localStorage.setItem("activeTab", "Management");
                      }}
                      className="flex items-center gap-1.5 px-4 py-1.5 rounded-full border-2 border-dashed border-gray-300 text-gray-400 hover:text-brand-blue hover:border-brand-blue hover:bg-blue-50 transition whitespace-nowrap"
                      title="Manage Students"
                    >
                      <Plus size={16} />
                      <span className="text-sm font-bold">Add Student</span>
                    </button>
                  </>
                )}
              </div>
            </div>
          )}
        
          <div key={link} className={`relative flex-1 min-h-0 flex flex-col bg-white transition-all duration-300
              rounded-t-4xl md:rounded-4xl border-t md:border border-gray-100 border-x-0 md:border-x
              shadow-[0_-10px_40px_-15px_rgba(0,0,0,0.1)] md:shadow-xl
              ${(currentView === "report" || currentView === "whatsapp-crm" || currentView === "schedule" || currentView === "admin-audit-log" || currentView === "admin-internship" || currentView === "crm") 
                  ? "p-0 overflow-hidden"
                  : (currentView === "integrations" || currentView === "manage-users")
                    ? "p-0 overflow-y-auto dashboard-content-scroll" // edge to edge like Calendar, but it still scrolls
                    : "pt-4 px-4 md:pt-6 md:px-6 overflow-y-auto dashboard-content-scroll"}
          `}>
            <div className={`relative w-full ${(currentView === "report" || currentView === "whatsapp-crm" || currentView === "schedule" || currentView === "admin-audit-log" || currentView === "admin-internship" || currentView === "crm") 
              ? "h-full" : (currentView === "integrations" || currentView === "manage-users") ? "min-h-full" : "min-h-full pb-8 md:pb-10"} rounded-lg
            `}>
              <Suspense fallback={
                <div className="flex justify-center items-center h-64">
                  <Loader2 className="w-10 h-10 animate-spin text-brand-orange" />
                </div>
              }>
                {/* 🚨 COMPONENT RENDERING ROUTER */}
                {currentView === "Overview" && (
                  isOverviewLoading ? (
                    <div className="flex justify-center items-center h-64">
                      <Loader2 className="w-10 h-10 animate-spin text-brand-orange" />
                    </div>
                  ) : (
                    <Overview
                      // Another role has other cards
                      key={[userData.Role, userData.isAdmin, userData.isCuTeTeam, userData.isVerifiedStaff, userData.isVerifiedParent].join()}
                      user={userData} data={overviewStats} onOpenSyllabus={openSyllabus}
                    />
                  )
                )}
                {currentView === "profile" && <Profile />}
                {currentView === "schedule" && <Calendar role={userData.Role || "student"} currentUserId={userData._id} />}
                {currentView === "settings" && <SettingsPanel userData={userData} setUserData={setUserData} />}
                
                {/* 🚨 MOUNTED INTEGRATIONS */}
                {currentView === "integrations" && (!isStudent || hasAdminOverride) && (
                  <SocialIntegrations userData={userData} />
                )}

                {currentView === "saved-posts" && <SavedPosts />}
                {currentView === "my-posts" && <MyPosts preloadedPosts={cachedMyPosts} onPostsUpdate={setCachedMyPosts} />}
                {currentView === "counselor-schedule" && isCounselor && <CounselorSchedule />}
                {currentView === "admissions-desk" && isCounselor && <CounselorAdmissionsDesk userData={userData} />}
                {currentView === "syllabus" && <SyllabusTracker userData={userData} selectedStudentUsername={selectedStudentUsername} onSelectStudent={setSelectedStudentUsername} />}
                {currentView === "my-courses" && !isParent && <MyCourses role={userData.Role} selectedStudentUsername={selectedStudentUsername || undefined} />}
                {currentView === "report" && userData?.Role?.toLowerCase() === "student" && <PlanetryPath />}
                {currentView === "management" && isPremiumTeacher && <StudentManagement userData={userData} />}
                {currentView === "manage-users" && userData?.isAdmin && <Admin />}
                {currentView === "admin-audit-log" && userData?.isAdmin && <AdminAuditLog />}
                {currentView === "whatsapp-crm" && userData?.isAdmin && <WhatsAppChat />}
                {currentView === "crm" && userData?.isAdmin && <CRM />}
                {currentView === "manage-problems" && isTeamMember && <ManageProblems />}
                {currentView === "bulk-emails" && userData?.isAdmin && <BulkEmails userData={userData} />}
                {currentView === "admin-internship" && userData?.isAdmin && <AdminInternship />}
                {currentView === "create-blog" && isTeamMember && <CreateBlog userData={userData} />}
                {currentView === "manage-blogs" && isTeamMember && <ManageBlogs userData={userData} />}

                {currentView === "child-progress" && linkedChild && <ChildProgress />}

                {currentView === "the-village" && isParent && (
                  <>
                    <PageHeader icon={<Heart />} title="The Village" subtitle="Coming soon" />
                    <EmptyState
                      icon={<Heart />}
                      title="A safe space for parents is on its way"
                      text="Ask parenting questions anonymously and get answers from experts and students."
                    />
                  </>
                )}
                {currentView === "expert-connect" && isParent && (
                  isVerifiedParent ? (
                    <ExpertConnect userData={userData} />
                  ) : (
                    <>
                      <PageHeader icon={<MessageCircle />} title="Expert Connect" subtitle="One-to-one messages with experts" />
                      <EmptyState
                        icon={<ShieldAlert />}
                        title="Verification needed"
                        text="To keep the community safe, ask an admin to verify your account. Then you can message experts directly."
                        action={<button onClick={() => setShowUnlockModal(true)} className={headerButtonPrimary}>Request verification</button>}
                      />
                    </>
                  )
                )}
              </Suspense>
            </div>
          </div>
        </div>
      </div>

      {/* MOBILE NAVBAR */}
      <div className="md:hidden fixed bottom-0 left-0 right-0 h-16 short:h-12 bg-white flex items-center z-1000 pb-safe shadow-[0_-10px_20px_-5px_rgba(0,0,0,0.1)] border-t border-gray-100 rail:static rail:order-last rail:h-full rail:w-18 rail:shrink-0 rail:flex-col rail:justify-center rail:gap-2 rail:pb-0 rail:border-t-0 rail:border-l rail:shadow-[-10px_0_20px_-5px_rgba(0,0,0,0.08)]">
        <button onClick={() => navigate("/")} className="flex flex-col items-center justify-center flex-1 h-full rail:flex-none rail:h-18 rail:w-full text-gray-400 hover:text-brand-orange transition-colors">
          <Home size={24} strokeWidth={2} />
          <span className="text-[10px] font-bold mt-1 short:hidden">Home</span>
        </button>
        <button onClick={(e) => { e.stopPropagation(); setShowNotifications(!showNotifications); }} className="flex flex-col items-center justify-center flex-1 h-full rail:flex-none rail:h-18 rail:w-full text-gray-400 hover:text-brand-orange transition-colors">
          <div className="relative">
            <Bell size={24} strokeWidth={2} className={unreadCount > 0 ? "text-brand-orange" : ""} />
            {unreadCount > 0 && <span className="absolute -top-1 -right-1 bg-brand-orange text-white text-[9px] font-black w-4 h-4 flex items-center justify-center rounded-full border border-white">{unreadCount > 9 ? "9+" : unreadCount}</span>}
          </div>
          <span className="text-[10px] font-bold mt-1 short:hidden">Alerts</span>
        </button>
        <button onClick={(e) => { e.stopPropagation(); setShowProfile(!showProfile); }} className={`flex flex-col items-center justify-center flex-1 h-full rail:flex-none rail:h-18 rail:w-full transition-colors ${showProfile ? "text-brand-orange" : "text-gray-400 hover:text-brand-orange"}`}>
          <div className={`w-6 h-6 rounded-full flex items-center justify-center overflow-hidden border-[1.5px] ${showProfile ? "border-brand-orange" : "border-transparent"}`}>
            {userData?.Photo ? <img src={optimizeImage(userData.Photo)} alt="Profile" className="w-full h-full object-cover" /> : <User size={20} strokeWidth={2} className={showProfile ? "text-brand-orange" : "text-gray-400"} />}
          </div>
          <span className="text-[10px] font-bold mt-1 short:hidden">Profile</span>
        </button>
      </div>

      {/* MODALS & ALERTS */}
      {showUnlockModal && (
        <div className="fixed inset-0 z-999 flex items-center justify-center bg-slate-900/60 backdrop-blur-sm p-4">
          <div className="bg-white rounded-4xl p-8 max-w-sm w-full text-center shadow-2xl relative animate-in zoom-in duration-200">
            <button onClick={() => setShowUnlockModal(false)} className="absolute top-4 right-4 text-slate-400 hover:text-slate-700 w-8 h-8 flex items-center justify-center rounded-full hover:bg-slate-100 transition">✕</button>
            <div className={`w-16 h-16 rounded-full flex items-center justify-center mx-auto mb-4 ${isUnverifiedParent ? 'bg-rose-50' : 'bg-blue-50'}`}>
              {isUnverifiedParent ? <ShieldAlert className="text-rose-500 w-8 h-8" /> : <Lock className="text-brand-blue w-8 h-8" />}
            </div>
            <h3 className="text-xl font-black text-slate-800 mb-2">
              {isUnverifiedParent ? "Verify Your Account" : "Unlock Academy"}
            </h3>
            <p className="text-sm text-slate-500 mb-6 font-medium">
              {isUnverifiedParent 
                ? "Protecting our community is our top priority. Request verification to unlock direct messaging with our Verified Educators."
                : "Are you an official educator at Cute Learning? Request admin approval to manage students, give them syllabuses and see their doubts."}
            </p>
            {(() => {
              const isPending = isUnverifiedParent ? userData.parentVerificationRequested : userData.staffApprovalRequested;
              return (
                <button 
                  onClick={handleRequestApproval}
                  disabled={isRequesting || isPending}
                  className={`w-full py-3.5 rounded-xl font-black transition active:scale-95 shadow-lg ${
                    isPending 
                      ? "bg-slate-200 text-slate-500 cursor-not-allowed shadow-none" 
                      : isUnverifiedParent 
                        ? "bg-rose-500 text-white hover:bg-rose-600 shadow-rose-500/20" 
                        : "bg-brand-orange text-white hover:bg-orange-600 shadow-orange-500/20"
                  }`}
                >
                  {isRequesting ? (
                    <span className="flex items-center justify-center gap-2"><Loader2 className="w-5 h-5 animate-spin" /> SENDING...</span>
                  ) : isPending ? "REQUEST PENDING" : isUnverifiedParent ? "REQUEST VERIFICATION" : "REQUEST APPROVAL"}
                </button>
              );
            })()}
          </div>
        </div>
      )}
      
      <Navprofile besideMenu setShowProfile={setShowProfile} showProfile={showProfile} closeNavProfile={() => setShowProfile(false)} userData={userData} setUserData={setUserData} />

      {/* MOBILE SLIDE-OVER SIDEBAR */}
      <AnimatePresence>
        {isSidebarOpen && (
          <>
            <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} onClick={() => setIsSidebarOpen(false)} className="md:hidden fixed inset-0 bg-slate-900/60 backdrop-blur-sm z-2000" />
            <motion.div initial={{ x: "-100%" }} animate={{ x: 0 }} exit={{ x: "-100%" }} transition={{ type: "spring", damping: 25, stiffness: 250 }} className="md:hidden fixed top-0 left-0 bottom-0 w-[80%] max-w-75 bg-white z-2100 shadow-2xl flex flex-col">
              <div className="h-16 flex items-center justify-center border-b border-gray-100 relative shrink-0">
                <img src="/logo.svg" alt="CuTe Learning" className="w-22 drop-shadow-md" draggable="false" />
              </div>
              <div className="flex flex-col items-center py-6 border-b border-gray-100 relative shrink-0">
                <button type="button" onClick={toggleAccounts} aria-label="Switch account" className="w-20 h-20 rounded-full border-4 border-white shadow-md overflow-hidden bg-brand-orange text-white flex items-center justify-center text-2xl font-bold">
                  {userData.Photo ? <img src={optimizeImage(userData.Photo)} alt="Profile" className="w-full h-full object-cover" /> : (userData.Name?.charAt(0).toUpperCase() || "U")}
                </button>
                {greeting}
                <p className="text-[10px] font-bold uppercase tracking-wider mt-1 text-gray-400">{userData.Role || "User"}</p>
              </div>
              <div className="flex-1 overflow-y-auto custom-scrollbar flex flex-col pt-2 pb-6">
                {getDrawerContent} 
              </div>
            </motion.div>
          </>
        )}
      </AnimatePresence>

      <HandshakeDrawer />
      {showAlert && <Muialert message={alertMessage} severity={alertSeverity} onClose={() => setShowAlert(false)} />}
    </div>

    {exploring && (
      // Opened from here, it slides over this page, so that stays visible while the Explorer loads
      <Suspense fallback={<div className={`fixed inset-0 z-1500 flex items-center justify-center ${arrived === "PUSH" ? "bg-white/70" : "bg-white"}`}><Loader2 className="w-10 h-10 animate-spin text-brand-orange" /></div>}>
        <Outlet context={openSyllabus} />
      </Suspense>
    )}
    </>
  );
};

export default Dashboard;