import { useEffect, useRef, useState, type ReactNode } from "react";
import { NavLink } from "react-router-dom";
// 🚨 Swapped 'Menu' for 'AlignRight'
import {
  X, Bell, LayoutDashboard, User, AlignRight, ChevronDown, ArrowRight, Download, FileText,
  Puzzle, MessageCircleQuestion, PlayCircle, BookOpen, Heart, HandHeart, type LucideIcon,
} from "lucide-react";
import GlobalSearch from "./GlobalSearch";
import { UserData } from "../App"; 

import Navprofile from "./Navprofile";
import Notification from "./Notification";
import { optimizeImage } from "../utils/image";

interface NavbarProps {
  userData: UserData;
  setUserData: React.Dispatch<React.SetStateAction<UserData>>;
}

// 🚨 Define your main website URL here so it's easy to change!
const MAIN_SITE = "https://curiousteamlearning.com";
const site = (path: string) => `${MAIN_SITE}${path}`;

// Same menu as the website's top bar (website repo: src/templates/base.html). Keep the two in step.
const PROGRAMS = [
  { label: "Early Years", sub: "Ages 4–6", href: site("/online-homeschooling-ages-4-6") },
  { label: "Growing Years", sub: "Ages 7–14", href: site("/online-homeschooling-ages-7-14") },
  { label: "Teen Years", sub: "Ages 15–19", href: site("/online-homeschooling-for-teenagers") },
];
const PROGRAM_EXTRAS = [
  { label: "Build a custom plan", href: site("/custom-homeschooling-plan") },
  { label: "Pricing", href: site("/#plans") },
  { label: "How joining works", href: site("/admission") },
];
// LKG and UKG, then Class (NIOS) or Grade (Cambridge) 1 to 12, matching the website's /syllabus pages.
const YEARS: (string | number)[] = ["lkg", "ukg", ...Array.from({ length: 12 }, (_, i) => i + 1)];
const ROUTES = [
  { key: "nios", name: "NIOS route", sub: "LKG to Class 12, NCERT and OBE", unit: "class", unitName: "Class",
    guide: { label: "NIOS guide 2026-27", href: site("/guides/nios-homeschooling-guide") } },
  { key: "igcse", name: "Cambridge (IGCSE) route", sub: "LKG to Grade 12: Early Years to A Level", unit: "grade", unitName: "Grade",
    guide: { label: "IGCSE guide 2026-27", href: site("/guides/igcse-homeschooling-guide") } },
];
const yearHref = (route: (typeof ROUTES)[number], y: string | number) =>
  site(`/syllabus/${route.key}/${typeof y === "string" ? y : `${route.unit}-${y}`}`);
const yearLabel = (y: string | number) => (typeof y === "string" ? y.toUpperCase() : String(y));
const FREE_GUIDE = { label: "Download our free homeschooling guide", sub: "Your first month, ages 6 to 8", href: site("/guides/starting-homeschooling-first-month") };
const MORE: { label: string; sub: string; href: string; icon: LucideIcon }[] = [
  { label: "Problems we solve", sub: "Real worries parents bring to us", href: site("/problems-we-solve"), icon: Puzzle },
  { label: "Children with special needs", sub: "What we can and can't do", href: site("/extra-support"), icon: HandHeart },
  { label: "FAQ", sub: "Fees, boards, classes and more", href: site("/faq"), icon: MessageCircleQuestion },
  { label: "Real classes", sub: "Clips from our 1:1 classes", href: site("/real-classes"), icon: PlayCircle },
  { label: "Blog", sub: "Guides on homeschooling in India", href: site("/blog/"), icon: BookOpen },
  { label: "A note for parents", sub: "Why we started CuTe", href: site("/parents-note"), icon: Heart },
];
const ext = { target: "_blank", rel: "noopener noreferrer" } as const;

const staticLinkStyle = "text-gray-600 hover:text-brand-orange font-medium transition-colors";
const mobileLinkStyle = "block px-3 py-3 rounded-xl text-base font-medium text-gray-700 hover:text-brand-orange hover:bg-gray-50 transition-colors";
const mobileSubLink = "block py-1.5 text-[15px] text-gray-700 hover:text-brand-orange";

// One desktop dropdown: opens on hover or click, panel centred under the button.
function NavDropdown({ label, open, onOpen, onClose, onToggle, children }: {
  label: string; open: boolean; onOpen: () => void; onClose: () => void; onToggle: () => void; children: ReactNode;
}) {
  return (
    <div className="relative" onMouseEnter={onOpen} onMouseLeave={onClose}>
      <button type="button" onClick={onToggle} aria-expanded={open} aria-haspopup="true"
        className={`${staticLinkStyle} inline-flex items-center gap-1 whitespace-nowrap ${open ? "text-brand-orange" : ""}`}>
        {label} <ChevronDown className={`w-4 h-4 transition-transform ${open ? "rotate-180" : ""}`} />
      </button>
      {open && <div className="absolute left-1/2 -translate-x-1/2 top-full pt-3 z-50">{children}</div>}
    </div>
  );
}

function YearChips({ route, cols, onPick }: { route: (typeof ROUTES)[number]; cols: string; onPick?: () => void }) {
  return (
    <div className={`grid ${cols} gap-1.5`}>
      {YEARS.map((y) => (
        <a key={y} href={yearHref(route, y)} {...ext} onClick={onPick}
          title={`${route.name} ${typeof y === "string" ? y.toUpperCase() : `${route.unitName} ${y}`}`}
          className={`text-center rounded-lg border border-gray-200 py-1.5 font-semibold text-gray-700 hover:border-brand-orange hover:text-brand-orange ${typeof y === "string" ? "text-xs leading-5" : ""}`}>
          {yearLabel(y)}
        </a>
      ))}
    </div>
  );
}

function Navbar({ userData, setUserData }: NavbarProps) {
  const [showLinks, setShowLinks] = useState(false);
  const [showProfile, setShowProfile] = useState(false);
  const [showNotifications, setShowNotifications] = useState(false);
  const [unreadCount, setUnreadCount] = useState(0); 
  const [openMenu, setOpenMenu] = useState<string | null>(null);
  const [mobileMenu, setMobileMenu] = useState<string | null>(null);
  const navRef = useRef<HTMLElement>(null);

  // Close an open desktop menu on a click outside it or on Escape.
  useEffect(() => {
    if (!openMenu) return;
    const onDown = (e: MouseEvent) => {
      if (navRef.current && !navRef.current.contains(e.target as Node)) setOpenMenu(null);
    };
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") setOpenMenu(null); };
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [openMenu]);

  const menuProps = (id: string) => ({
    open: openMenu === id,
    onOpen: () => setOpenMenu(id),
    onClose: () => setOpenMenu((m) => (m === id ? null : m)),
    onToggle: () => setOpenMenu((m) => (m === id ? null : id)),
  });
  const closeMenu = () => setOpenMenu(null);

  const toggleLinks = () => setShowLinks(!showLinks);

  // The phone menu closes on a tap anywhere outside it (or on Escape), not only on its button.
  const mobileMenuRef = useRef<HTMLDivElement>(null);
  const mobileMenuBtnRef = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!showLinks) return;
    const onDown = (e: PointerEvent) => {
      const t = e.target as Node;
      if (mobileMenuRef.current?.contains(t) || mobileMenuBtnRef.current?.contains(t)) return;
      setShowLinks(false);
    };
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") setShowLinks(false); };
    document.addEventListener("pointerdown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [showLinks]);

  const toggleNotifications = () => {
    setShowNotifications(!showNotifications);
    if (showProfile) setShowProfile(false);
  };

  const closeNotification = () => setShowNotifications(false);
  const closeNavProfile = () => setShowProfile(false);

  const isLoggedIn = !!localStorage.getItem("jwtoken");

  const mobileSection = (id: string, label: string, children: ReactNode) => (
    <div>
      <button type="button" onClick={() => setMobileMenu((m) => (m === id ? null : id))} aria-expanded={mobileMenu === id}
        className={`${mobileLinkStyle} w-full flex items-center justify-between`}>
        {label} <ChevronDown className={`w-4 h-4 transition-transform ${mobileMenu === id ? "rotate-180" : ""}`} />
      </button>
      {mobileMenu === id && <div className="pl-6 pr-3 pb-3">{children}</div>}
    </div>
  );

  return (
    <>
      <header className="sticky top-0 z-50 bg-white shadow-md font-body">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="flex justify-between items-center h-20 short:h-14">
            
            {/* 🚨 LOGO (Restored to just being a Home Link) */}
            <a href={`${MAIN_SITE}/`} className="shrink-0 flex items-center gap-2 cursor-pointer">
              <img className="w-16 md:w-20 h-auto block drop-shadow-[0_4px_6px_rgba(0,0,0,0.3)] transition-all" src="/logo.svg" alt="CuTe Learning" draggable="false" />
            </a>

            <GlobalSearch />

            {/* Desktop Nav */}
            <nav ref={navRef} className="hidden lg:flex items-center gap-6 xl:gap-7 mx-6" aria-label="Main">
              <a href={site("/about")} {...ext} className={`${staticLinkStyle} whitespace-nowrap`}>About Us</a>

              <NavDropdown label="Programs" {...menuProps("programs")}>
                <div className="w-72 bg-white rounded-2xl shadow-xl border border-gray-100 p-2 text-sm">
                  {PROGRAMS.map((p) => (
                    <a key={p.href} href={p.href} {...ext} onClick={closeMenu} className="block rounded-xl px-3 py-2 hover:bg-[#f7f4f1]">
                      <span className="block font-semibold text-gray-900">{p.label}</span><span className="text-gray-500">{p.sub}</span>
                    </a>
                  ))}
                  <div className="border-t border-gray-100 my-1" />
                  {PROGRAM_EXTRAS.map((p) => (
                    <a key={p.href} href={p.href} {...ext} onClick={closeMenu} className="block rounded-xl px-3 py-2 text-gray-700 hover:bg-[#f7f4f1] hover:text-brand-orange">{p.label}</a>
                  ))}
                </div>
              </NavDropdown>

              <NavDropdown label="Resources" {...menuProps("resources")}>
                <div className="w-[34rem] bg-white rounded-2xl shadow-xl border border-gray-100 p-5 text-sm">
                  <div className="grid grid-cols-2 gap-6">
                    {ROUTES.map((r) => (
                      <div key={r.key}>
                        <a href={site(`/syllabus/${r.key}`)} {...ext} onClick={closeMenu} className="font-bold text-brand-blue hover:text-brand-orange">{r.name}</a>
                        <p className="text-gray-500 text-xs mt-0.5 mb-3">{r.sub}</p>
                        <YearChips route={r} cols="grid-cols-5" onPick={closeMenu} />
                        <a href={r.guide.href} {...ext} onClick={closeMenu} className="mt-3 inline-flex items-center gap-1.5 text-xs font-semibold text-brand-blue hover:text-brand-orange">
                          <FileText className="w-4 h-4" /> {r.guide.label}
                        </a>
                      </div>
                    ))}
                  </div>
                  <a href={site("/syllabus")} {...ext} onClick={closeMenu} className="mt-4 flex items-center justify-between rounded-xl bg-[#f7f4f1] px-4 py-2.5 font-semibold text-brand-blue hover:text-brand-orange">
                    Compare both routes <ArrowRight className="w-4 h-4" />
                  </a>
                  <a href={FREE_GUIDE.href} {...ext} onClick={closeMenu} className="mt-2 flex items-center justify-between gap-3 rounded-xl bg-brand-orange text-white px-4 py-3 hover:bg-[#e66000] transition">
                    <span className="flex items-center gap-2 font-semibold"><Download className="w-5 h-5" /> {FREE_GUIDE.label}</span>
                    <span className="text-white/85 text-xs">{FREE_GUIDE.sub}</span>
                  </a>
                </div>
              </NavDropdown>

              <NavDropdown label="More" {...menuProps("more")}>
                <div className="w-72 bg-white rounded-2xl shadow-xl border border-gray-100 p-2 text-sm">
                  {MORE.map(({ label, sub, href, icon: Icon }) => (
                    <a key={href} href={href} {...ext} onClick={closeMenu} className="flex gap-3 rounded-xl px-3 py-2 hover:bg-[#f7f4f1]">
                      <Icon className="w-5 h-5 text-brand-orange shrink-0 mt-0.5" />
                      <span><span className="block font-semibold text-gray-900">{label}</span><span className="text-gray-500">{sub}</span></span>
                    </a>
                  ))}
                </div>
              </NavDropdown>

              <a href={site("/contact")} {...ext} className={`${staticLinkStyle} whitespace-nowrap`}>Contact Us</a>
            </nav>

            {/* Desktop Login Button / Profile Actions & Mobile Menu Button */}
            <div className="flex items-center gap-4">
              {isLoggedIn ? (
                <div className="hidden md:flex items-center space-x-6">
                  
                  {/* Dashboard Link */}
                  <NavLink 
                    to="/dashboard" 
                    className="text-gray-400 hover:text-brand-blue transition transform hover:scale-110"
                    onClick={() => {
                      localStorage.setItem("currentView", "Overview");
                      localStorage.setItem("activeTab", "Overview");
                    }}
                  >
                    <LayoutDashboard className="w-5 h-5" />
                  </NavLink>

                  {/* Notifications Button */}
                  <button 
                    onClick={(e) => {
                      e.stopPropagation(); 
                      toggleNotifications();
                    }}
                    className="text-gray-400 hover:text-brand-orange transition transform hover:scale-110 relative"
                  >
                    <Bell className="w-5 h-5" />
                    {unreadCount > 0 && (
                      <span className="absolute -top-2 -right-2 bg-red-500 text-white text-[10px] font-bold w-4 h-4 flex items-center justify-center rounded-full shadow-sm">
                        {unreadCount}
                      </span>
                    )}
                  </button>

                  {/* Profile Picture */}
                  <button 
                    onClick={(e) => {
                      e.stopPropagation();
                      setShowProfile(!showProfile);
                      setShowNotifications(false);
                      setShowLinks(false);
                    }}
                    className="w-10 h-10 rounded-full border-2 border-brand-orange p-0.5 overflow-hidden focus:outline-none transition transform hover:scale-105 relative"
                  >
                    {userData.Photo ? (
                      <img src={optimizeImage(userData.Photo)} alt="Profile" className="w-full h-full rounded-full object-cover" />
                    ) : (
                      <div className="w-full h-full bg-brand-orange/10 rounded-full flex items-center justify-center text-brand-orange">
                         <User className="w-5 h-5" />
                      </div>
                    )}
                  </button>
                </div>
              ) : (
                <div className="hidden md:flex items-center gap-3">
                <NavLink to="/homeschool-application" className="hidden xl:inline-flex bg-brand-orange text-white px-6 py-2 rounded-full font-semibold hover:bg-[#e66000] transition shadow-lg whitespace-nowrap">
                  Book a free call
                </NavLink>
                <NavLink to="/signin" className="inline-flex bg-brand-blue text-white px-6 py-2 rounded-full font-semibold hover:bg-blue-700 transition shadow-lg hover:shadow-xl transform hover:-translate-y-0.5">
                  Login
                </NavLink>
                </div>
              )}

              {/* 🚨 Mobile Menu Toggle Button (Restored to the right side with new icon!) */}
              <button id="mobile-menu-btn" ref={mobileMenuBtnRef} onClick={toggleLinks} aria-expanded={showLinks} aria-label={showLinks ? "Close menu" : "Open menu"} className="lg:hidden text-gray-600 hover:text-brand-orange p-2 focus:outline-none transition-colors">
                {showLinks ? <X className="w-6 h-6" /> : <AlignRight className="w-6 h-6" />}
              </button>
            </div>

          </div>
        </div>
        
        {/* Mobile Nav Dropdown */}
        {showLinks && (
          <div ref={mobileMenuRef} className="lg:hidden bg-white border-t border-gray-100 shadow-xl absolute w-full left-0 max-h-[calc(100vh-5rem)] short:max-h-[calc(100dvh-3.5rem-3rem)] overflow-y-auto">
            <div className="px-4 pt-2 pb-4 space-y-1">
              <a href={site("/about")} {...ext} onClick={toggleLinks} className={mobileLinkStyle}>About Us</a>
              {mobileSection("programs", "Programs", (
                <>
                  {PROGRAMS.map((p) => (
                    <a key={p.href} href={p.href} {...ext} onClick={toggleLinks} className={mobileSubLink}>{p.label} ({p.sub.toLowerCase()})</a>
                  ))}
                  {PROGRAM_EXTRAS.map((p) => (
                    <a key={p.href} href={p.href} {...ext} onClick={toggleLinks} className={mobileSubLink}>{p.label}</a>
                  ))}
                </>
              ))}
              {mobileSection("resources", "Resources", (
                <>
                  {ROUTES.map((r) => (
                    <div key={r.key} className="mb-3">
                      <a href={site(`/syllabus/${r.key}`)} {...ext} onClick={toggleLinks} className="block py-1.5 text-[15px] font-semibold text-brand-blue">{r.name}</a>
                      <YearChips route={r} cols="grid-cols-7" onPick={toggleLinks} />
                    </div>
                  ))}
                  {ROUTES.map((r) => (
                    <a key={r.guide.href} href={r.guide.href} {...ext} onClick={toggleLinks} className={mobileSubLink}>{r.guide.label}</a>
                  ))}
                  <a href={site("/syllabus")} {...ext} onClick={toggleLinks} className={mobileSubLink}>Compare both routes</a>
                  <a href={FREE_GUIDE.href} {...ext} onClick={toggleLinks} className="flex items-center gap-2 mt-1 rounded-xl bg-brand-orange text-white px-3 py-2.5 text-[15px] font-semibold">
                    <Download className="w-4 h-4" /> {FREE_GUIDE.label}
                  </a>
                </>
              ))}
              {mobileSection("more", "More", (
                <>
                  {MORE.map((m) => (
                    <a key={m.href} href={m.href} {...ext} onClick={toggleLinks} className={mobileSubLink}>{m.label}</a>
                  ))}
                </>
              ))}
              <a href={site("/contact")} {...ext} onClick={toggleLinks} className={mobileLinkStyle}>Contact Us</a>
              <NavLink to="/homeschool-application" onClick={toggleLinks} className="block px-3 py-3 rounded-xl text-base font-bold text-brand-orange hover:bg-orange-50 transition-colors">Book a free discovery call</NavLink>

              {/* If NOT logged in, show the login button here */}
              {!isLoggedIn && (
                <div className="pt-4 px-2">
                  <NavLink to="/signin" onClick={toggleLinks} className="flex justify-center w-full bg-brand-blue text-white px-6 py-3 rounded-full font-semibold hover:bg-blue-700 transition shadow-md">
                    Login
                  </NavLink>
                </div>
              )}
            </div>
          </div>
        )}

        {/* --- POPUPS --- */}
        {showProfile && isLoggedIn && (
          <Navprofile 
            setShowProfile={setShowProfile} 
            showProfile={showProfile} 
            closeNavProfile={closeNavProfile} 
            userData={userData} 
            setUserData={setUserData} 
          />
        )}

        {isLoggedIn && (
          <Notification 
            setShowNotifications={setShowNotifications} 
            showNotifications={showNotifications} 
            closeNotification={closeNotification} 
            setUnreadCount={setUnreadCount} 
          />
        )}
      </header>

      {/* =========================================
          📱 MOBILE BOTTOM NAVBAR (Social Context)
          ========================================= */}
      {isLoggedIn && (
        <nav className="md:hidden fixed bottom-0 left-0 right-0 h-16 short:h-12 bg-white flex items-center z-1000 pb-safe shadow-[0_-15px_30px_-5px_rgba(0,0,0,0.15)] border-t border-gray-100 rail:top-0 rail:left-auto rail:h-auto rail:w-18 rail:flex-col rail:justify-center rail:gap-2 rail:pb-0 rail:border-t-0 rail:border-l rail:shadow-[-10px_0_20px_-5px_rgba(0,0,0,0.08)]">
          
          {/* Dashboard Bottom Button */}
          <NavLink 
            to="/dashboard" 
            onClick={() => {
              localStorage.setItem("currentView", "Overview");
              localStorage.setItem("activeTab", "Overview");
              setShowLinks(false);
              setShowProfile(false);
              setShowNotifications(false);
            }} 
            className="flex flex-col items-center justify-center flex-1 h-full rail:flex-none rail:h-18 rail:w-full text-gray-400 hover:text-brand-blue transition-colors"
          >
            <LayoutDashboard size={24} strokeWidth={2} />
            <span className="text-[10px] font-bold mt-1 short:hidden">Dashboard</span>
          </NavLink>

          {/* Notifications Bottom Button */}
          <button 
            onClick={(e) => {
              e.stopPropagation(); 
              toggleNotifications();
              setShowLinks(false);
            }}
            className={`flex flex-col items-center justify-center flex-1 h-full rail:flex-none rail:h-18 rail:w-full transition-colors ${showNotifications ? 'text-brand-orange' : 'text-gray-400 hover:text-brand-orange'}`}
          >
            <div className="relative">
              <Bell size={24} strokeWidth={2} className={unreadCount > 0 ? "text-brand-orange" : ""} />
              {unreadCount > 0 && (
                <span className="absolute -top-1 -right-1 bg-red-500 text-white text-[9px] font-black w-4 h-4 flex items-center justify-center rounded-full shadow-sm">
                  {unreadCount > 9 ? "9+" : unreadCount}
                </span>
              )}
            </div>
            <span className="text-[10px] font-bold mt-1 short:hidden">Alerts</span>
          </button>

          {/* Profile Bottom Button */}
          <button 
            onClick={(e) => {
              e.stopPropagation(); 
              setShowProfile(!showProfile);
              setShowNotifications(false);
              setShowLinks(false);
            }}
            className={`flex flex-col items-center justify-center flex-1 h-full rail:flex-none rail:h-18 rail:w-full transition-colors ${showProfile ? 'text-brand-orange' : 'text-gray-400 hover:text-brand-orange'}`}
          >
            <div className={`w-6 h-6 rounded-full flex items-center justify-center overflow-hidden border-[1.5px] ${showProfile ? "border-brand-orange" : "border-transparent"}`}>
              {userData?.Photo ? (
                <img src={optimizeImage(userData.Photo)} alt="Profile" className="w-full h-full object-cover" />
              ) : (
                <User size={20} strokeWidth={2} className={showProfile ? "text-brand-orange" : "text-gray-400"} />
              )}
            </div>
            <span className="text-[10px] font-bold mt-1 short:hidden">Profile</span>
          </button>

        </nav>
      )}
    </>
  );
}

export default Navbar;