import React, { lazy, Suspense, useCallback, useEffect, useRef, useState } from "react";
import {
  Route,
  Routes,
  useLocation,
  Navigate,
  useNavigate,
  useSearchParams
} from "react-router-dom";
import { openNotificationLink, markNotificationRead } from "./utils/notificationLinks";

import { registerSW } from 'virtual:pwa-register';

import PwaInstallPrompt from "./PwaInstallPrompt";
import Home from "./components/Home";
import Navbar from "./components/Navbar";
import Popup from "./components/Popup";
import NotFound from "./components/NotFound";

const Dashboard = lazy(() => import("./components/Dashboard"));
const Signin = lazy(() => import("./components/Signin"));
const Signup = lazy(() => import("./components/Signup"));
const Explore = lazy(() => import("./components/Explore"));
const Publicprofile = lazy(() => import("./components/Publicprofile"));
const SinglePost = lazy(() => import("./components/SinglePost"));
const CommunicationPortal = lazy(() => import("./components/CommunicationPortal"));

const SyllabusExplorer = lazy(() => import("./components/SyllabusExplorer"));
const SharedSyllabus = lazy(() => import("./components/SharedSyllabus"));
const TaskForm = lazy(() => import("./components/TaskForm"));
const PlanViewer = lazy(() => import("./components/PlanViewer"));

const AdmissionPortal = lazy(() => import("./components/Admission/AdmissionPortal"));
const InternshipPortal = lazy(() => import("./components/InternshipPortal"));

const PaymentHistory = lazy(() => import("./components/PaymentHistory"));
const PaymentStatus = lazy(() => import("./components/PaymentStatus"));
const EnrollPage = lazy(() => import("./components/Enrol"));
const ForgetPassword = lazy(() => import("./components/Forget_password"));

// --- TYPESCRIPT DEFINITIONS ---
export interface UserData {
  _id: string;
  Name: string;
  Photo: string;
  Role: string;
  isAdmin: boolean;
  isVerifiedStaff: boolean;
  staffApprovalRequested: boolean;
  isVerifiedParent: boolean;
  parentVerificationRequested: boolean;
  dashboardLayout?: any[];
  isCuTeTeam?: boolean;
  isCounselor?: boolean;
  askRole?: boolean; // new account that hasn't chosen a role or skipped yet
}

// Helper for Web Push VAPID keys
const urlBase64ToUint8Array = (base64String: string) => {

  const padding =
    '='.repeat((4 - base64String.length % 4) % 4);

  const base64 =
    (base64String + padding)
      .replace(/\-/g, '+')
      .replace(/_/g, '/');

  const rawData = window.atob(base64);

  return new Uint8Array(
    [...rawData].map((char) =>
      char.charCodeAt(0)
    )
  );
};

// Sends a message to the active service worker, even if this tab isn't controlled yet
const tellServiceWorker = (message: any) => {
  if (!("serviceWorker" in navigator)) return;
  const sw = navigator.serviceWorker.controller;
  if (sw) { sw.postMessage(message); return; }
  navigator.serviceWorker.ready.then((reg) => reg.active?.postMessage(message)).catch(() => {});
};

function App() {

  const [userData, setUserData] =
    useState<UserData>({
      _id: "",
      Name: "",
      Photo: "",
      Role: "",
      isAdmin: false,
      isVerifiedStaff: false,
      staffApprovalRequested: false,
      isVerifiedParent: false,
      parentVerificationRequested: false,
      dashboardLayout: [],
      isCuTeTeam: false,
      isCounselor: false
    });

  const [isAuthLoading, setIsAuthLoading] =
    useState(true);

  const [isOnline, setIsOnline] =
    useState(navigator.onLine);

  const [isServerVerified, setIsServerVerified] =
    useState(false);

  const [searchParams, setSearchParams] =
    useSearchParams();

  const location = useLocation();
  const navigateTo = useNavigate();

  // Device (push) notification tapped while the app is open: sw.js hands the link
  // here, so it opens exactly like a click on the bell
  useEffect(() => {
    if (!("serviceWorker" in navigator)) return;
    const onMessage = (event: MessageEvent) => {
      if (event.data?.type !== "open-notification") return;
      // Tell the service worker it's handled, so it isn't sent again (RC6)
      tellServiceWorker({ type: "notification-handled" });
      markNotificationRead(event.data.notifId);
      openNotificationLink(event.data.link, navigateTo);
    };
    navigator.serviceWorker.addEventListener("message", onMessage);
    return () => navigator.serviceWorker.removeEventListener("message", onMessage);
  }, [navigateTo]);

  // RC6: if a notification was tapped while this tab was still loading, its message may
  // have been missed; ask the service worker for it once we're listening (runs once)
  useEffect(() => {
    if (!("serviceWorker" in navigator)) return;
    tellServiceWorker({ type: "app-ready" });
  }, []);

  // App opened from a device notification: mark that notification read
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const notifId = params.get("notif");
    if (!notifId) return;
    markNotificationRead(notifId);
    params.delete("notif");
    const rest = params.toString();
    window.history.replaceState(window.history.state, "", `${window.location.pathname}${rest ? `?${rest}` : ""}${window.location.hash}`);
  }, []);

  const isAuth =
    !!localStorage.getItem("jwtoken");

  useEffect(() => {

    const handleOnline = () => setIsOnline(true);
    const handleOffline = () => setIsOnline(false);
    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    return () => {

      window.removeEventListener(
        'online',
        handleOnline
      );

      window.removeEventListener(
        'offline',
        handleOffline
      );

    };
  }, []);

  // Silent Push Sync
  useEffect(() => {

    if (!isAuth) return;

    const silentlySyncPushSubscription =
      async () => {

        if (
          !("serviceWorker" in navigator) ||
          !("PushManager" in window)
        ) return;

        if (Notification.permission !== "granted")
          return;

        try {

          const registration =
            await navigator.serviceWorker.ready;

          let subscription =
            await registration.pushManager
              .getSubscription();

          if (!subscription) {

            const publicVapidKey =
              import.meta.env.VITE_VAPID_PUBLIC_KEY;

            if (!publicVapidKey) return;

            subscription =
              await registration.pushManager
                .subscribe({
                  userVisibleOnly: true,
                  applicationServerKey:
                    urlBase64ToUint8Array(
                      publicVapidKey
                    ),
                });

          }

          const token =
            localStorage.getItem("jwtoken");

          if (!token || !subscription) return;

          await fetch(
            `${import.meta.env.VITE_API}save-subscription`,
            {
              method: "POST",
              headers: {
                "Content-Type": "application/json",
                "Authorization":
                  `Bearer ${token}`
              },
              body: JSON.stringify({
                subscription
              }),
            }
          );

          console.log(
            "✅ Push subscription synced!"
          );

        } catch (error) {

          console.error(
            "Silent push sync failed:",
            error
          );

        }

      };

    const syncTimeout =
      setTimeout(() => {
        silentlySyncPushSubscription();
      }, 2000);

    return () => clearTimeout(syncTimeout);

  }, [isAuth]);

  useEffect(() => {

    if ('serviceWorker' in navigator) {

      registerSW({
        immediate: true
      });

    }

  }, []);

  // ==========================================
  // Who is signed in: always read the full profile (role, verified badges, admin...)
  // from the server for the CURRENT token. Before, it was read only once when the app
  // first opened, so after signing in without a reload the dashboard showed only the
  // name, photo and admin flag, and "verified" stayed false until a refresh.
  // ==========================================
  const [profileUser, setProfileUser] = useState<string | null>(null); // username whose profile is loaded
  const [profileFailed, setProfileFailed] = useState(false); // server unreachable: don't hold pages forever
  const loadedTokenRef = useRef<string | null>(null);
  const loadingTokenRef = useRef<string | null>(null);
  const failedTokenRef = useRef<string | null>(null);

  const loadProfile = useCallback(async (activeToken: string) => {
    loadingTokenRef.current = activeToken;
    const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
    const delays = [0, 1500, 4000]; // try again on a network slip or a server hiccup

    for (const delay of delays) {
      if (delay) await wait(delay);
      // Signed out, or someone else signed in meanwhile: this load is no longer wanted
      if (localStorage.getItem("jwtoken") !== activeToken) break;

      try {
        const res = await fetch(`${import.meta.env.VITE_API}profile`, {
          method: "GET",
          headers: { "Content-Type": "application/json", "Authorization": `Bearer ${activeToken}` }
        });

        // 🚨 Intercept expired/invalid tokens and auto-logout!
        if (res.status === 401) {
          console.warn("Token expired. Auto-logging out...");
          ["jwtoken", "Username", "userId", "Photo", "Name"].forEach((k) => localStorage.removeItem(k));
          window.location.href = "/signin";
          return;
        }

        if (res.status >= 500) continue;
        const data = await res.json();
        if (!res.ok || !data.user) break;

        // 🚨 SMART RENEWAL: Save the new token if backend provided one
        let savedToken = activeToken;
        if (data.newToken && localStorage.getItem("jwtoken") === activeToken) {
          console.log("Session automatically extended for 14 days.");
          localStorage.setItem("jwtoken", data.newToken);
          savedToken = data.newToken;
        }

        localStorage.setItem("Username", data.user.username);
        localStorage.setItem("userId", data.user._id);
        localStorage.setItem("Photo", data.user.photo || "");
        localStorage.setItem("Name", data.user.name || "");

        setUserData({
          _id: data.user._id,
          Photo: data.user.photo?.toString() || "",
          Name: data.user.name?.toString() || "",
          Role: data.user.role?.toString() || "",
          isAdmin: data.user.isAdmin || false,
          isVerifiedStaff: data.user.isVerifiedStaff || false,
          staffApprovalRequested: data.user.staffApprovalRequested || false,
          isVerifiedParent: data.user.isVerifiedParent || false,
          parentVerificationRequested: data.user.parentVerificationRequested || false,
          dashboardLayout: data.user.dashboardLayout || [],
          isCuTeTeam: data.user.isCuTeTeam || false,
          isCounselor: data.user.isCounselor || false,
          askRole: data.user.askRole || false,
        });

        loadedTokenRef.current = savedToken;
        setProfileUser(data.user.username);
        setProfileFailed(false);
        setIsServerVerified(true);
        if (loadingTokenRef.current === activeToken) loadingTokenRef.current = null;
        setIsAuthLoading(false);
        return;
      } catch (error) {
        console.error("Network error fetching user profile:", error);
      }
    }

    // Couldn't load it: let pages open as before, and try again on the next page change,
    // when the tab comes back into view or when the internet returns
    if (loadingTokenRef.current === activeToken) loadingTokenRef.current = null;
    failedTokenRef.current = activeToken;
    setProfileFailed(true);
    setIsAuthLoading(false);
  }, []);

  // Load the profile whenever the saved token isn't the one we loaded it for
  // (first open, sign-in, sign-up, switching accounts)
  const syncProfile = useCallback(() => {
    const token = localStorage.getItem("jwtoken");
    if (!token) {
      loadedTokenRef.current = null;
      setProfileUser(null);
      setIsAuthLoading(false);
      return;
    }
    if (token === loadedTokenRef.current || token === loadingTokenRef.current) return;
    // A different sign-in than the one that failed: hold its pages until it loads
    if (token !== failedTokenRef.current) setProfileFailed(false);
    loadProfile(token);
  }, [loadProfile]);

  useEffect(() => {
    const urlParams = new URLSearchParams(window.location.search);
    const tokenFromUrl = urlParams.get('token');

    if (tokenFromUrl) {
      localStorage.setItem("jwtoken", tokenFromUrl);
    }

    if (tokenFromUrl) {
      window.history.replaceState({}, document.title, window.location.pathname);
    }

    syncProfile();
  }, [syncProfile]);

  // Every page change: a sign-in done inside the app saves a new token and moves on
  useEffect(() => { syncProfile(); }, [location.key, syncProfile]);

  // Coming back to the tab, internet returning, or another tab signing in
  useEffect(() => {
    const onVisible = () => { if (document.visibilityState === "visible") syncProfile(); };
    window.addEventListener("online", syncProfile);
    window.addEventListener("storage", syncProfile);
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      window.removeEventListener("online", syncProfile);
      window.removeEventListener("storage", syncProfile);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [syncProfile]);

  // A signed-in page waits for this person's profile, so the dashboard never opens with
  // half the details (e.g. the "Unlock Academy" card for a verified teacher). A new token
  // for the SAME person (password change, renewal) doesn't hold the page.
  const savedUsername = (localStorage.getItem("Username") || "").toLowerCase();
  const waitingForProfile =
    !!localStorage.getItem("jwtoken") &&
    !profileFailed &&
    (!profileUser || profileUser.toLowerCase() !== savedUsername);

  const hideNavbar =

    location.pathname.startsWith("/dashboard") ||

    location.pathname.startsWith("/admin") ||

    location.pathname.startsWith("/assign-task");

  const PublicRoute = ({
    children
  }: {
    children: React.ReactElement
  }) => {

    if (isAuthLoading) {

      return (

        <div
          className="
          min-h-screen
          bg-slate-50
          flex
          items-center
          justify-center"
        >

          <div
            className="
            w-8
            h-8
            border-4
            border-brand-orange
            border-t-transparent
            rounded-full
            animate-spin"
          />

        </div>

      );

    }

    if (localStorage.getItem("jwtoken")) {

      return (
        <Navigate
          to="/dashboard"
          replace
        />
      );

    }

    return children;

  };

  const ProtectedRoute = ({
    children
  }: {
    children: React.ReactElement
  }) => {

    if (isAuthLoading || waitingForProfile) {

      return (

        <div
          className="
          min-h-screen
          bg-slate-50
          flex
          items-center
          justify-center"
        >

          <div
            className="
            w-8
            h-8
            border-4
            border-brand-orange
            border-t-transparent
            rounded-full
            animate-spin"
          />

        </div>

      );

    }

    if (!localStorage.getItem("jwtoken")) {

      sessionStorage.setItem(
        "redirectPath",
        location.pathname
      );

      return (
        <Navigate
          to="/signin"
          replace
        />
      );

    }

    return children;

  };

  return (

    <div
      className={`
      min-h-screen
      bg-slate-50
      text-gray-900
      font-sans
      selection:bg-brand-orange
      selection:text-white
      ${!hideNavbar && localStorage.getItem("jwtoken") ? "rail:pr-18" : ""}`}
    >

      <PwaInstallPrompt />

      {!hideNavbar && (

        <Navbar
          userData={userData}
          setUserData={setUserData}
        />

      )}

      <Popup
        // Every new user, until they choose a role or skip. An admin or our team may have set one already.
        isOpen={isAuth && !waitingForProfile && !!userData.askRole && userData.Role === "User"}
        onRoleSelected={(newRole) => {

          setUserData(prev => ({
            ...prev,
            Role: newRole,
            askRole: false
          }));

        }}
      />

      {!isOnline ? (

        <NotFound mode="offline" />

      ) : (

        <>
          <Suspense fallback={
            <div className="min-h-screen bg-slate-50 flex items-center justify-center">
              <div className="w-8 h-8 border-4 border-brand-orange border-t-transparent rounded-full animate-spin" />
            </div>
          }>
            <Routes>

              <Route
                path="/post/:postId"
                element={
                  <SinglePost
                    userData={userData}
                  />
                }
              />

              <Route
                path="/profile/:username"
                element={<Publicprofile />}
              />

              <Route
                path="/"
                element={
                  <Home userData={userData} />
                }
              />

              <Route
                path="/signup"
                element={
                  <PublicRoute>
                    <Signup />
                  </PublicRoute>
                }
              />

              <Route
                path="/signin"
                element={
                  <PublicRoute>
                    <Signin
                      userData={userData}
                      setUserData={setUserData}
                    />
                  </PublicRoute>
                }
              />

              <Route
                path="/dashboard/*"
                element={
                  <ProtectedRoute>
                    <Dashboard
                      userData={userData}
                      setUserData={setUserData}
                    />
                  </ProtectedRoute>
                }
              />

              <Route
                path="/update-report/:username"
                element={
                  <ProtectedRoute>
                    <TaskForm />
                  </ProtectedRoute>
                }
              />

              <Route
                path="/forget-password/:token"
                element={<ForgetPassword />}
              />

              <Route
                path="/edit-syllabus"
                element={
                  <SyllabusExplorer
                    userData={userData}
                  />
                }
              />

              <Route 
                path="/explore" 
                element={
                  <Explore 
                    currentUser={{ 
                      id: localStorage.getItem("userId"), 
                      photo: userData?.Photo 
                    }} 
                  />
                } 
              />

              <Route
                path="/edit-syllabus/:username"
                element={
                  <SyllabusExplorer
                    userData={userData}
                  />
                }
              />

              {/* A syllabus opened from its share link */}
              <Route
                path="/syllabus/:shareId"
                element={
                  <SharedSyllabus
                    userData={userData}
                  />
                }
              />

              {/* PAYMENT SUCCESS */}
              <Route
                path="/payment-status"
                element={<PaymentStatus />}
              />

              {/* PAYMENT HISTORY */}
              <Route
                path="/payment-history"
                element={<PaymentHistory />}
              />

              {/* ENROLLMENT PAGE */}
              <Route
                path="/enroll"
                element={<EnrollPage />}
              />
              {/* INTERNSHIP PORTAL */}
              <Route
                path="/work-with-us"
                element={<InternshipPortal />}
              />

              <Route 
                path="/plan-details/:id" 
                element={<PlanViewer />} 
              />

              <Route
                path="//homeschool-application"
                element={<AdmissionPortal />}
              />

              {/* NOT FOUND */}
              <Route
                path="*"
                element={<NotFound />}
              />

            </Routes>

            {isAuth && (
              <CommunicationPortal />
            )}
          </Suspense>
        </>
      )}
    </div>
  );
}

export default App;