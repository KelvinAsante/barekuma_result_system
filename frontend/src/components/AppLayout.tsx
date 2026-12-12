import { useEffect, useRef, useState } from "react";
import {
  BookOpen,
  CalendarDays,
  ChevronDown,
  ClipboardCheck,
  FileText,
  GraduationCap,
  LayoutDashboard,
  LogOut,
  Menu,
  Settings,
  Moon,
  Sun,
  UserRound,
  UsersRound,
  X,
} from "lucide-react";
import { NavLink, Outlet, useLocation } from "react-router-dom";
import { useAuth, type UserRole } from "../auth/AuthProvider";
import { BrandMark } from "./Brand";
import { supabase } from "../lib/supabase";

type NavItem = { label: string; path: string; icon: typeof LayoutDashboard };

const navigation: Record<UserRole, NavItem[]> = {
  admin: [
    { label: "Dashboard", path: "/", icon: LayoutDashboard },
    { label: "Students", path: "/students", icon: UsersRound },
    { label: "Teachers", path: "/teachers", icon: GraduationCap },
    { label: "Classes & subjects", path: "/classes", icon: BookOpen },
    { label: "Academic years", path: "/academic-years", icon: CalendarDays },
    { label: "Examinations", path: "/examinations", icon: ClipboardCheck },
    { label: "Results", path: "/results", icon: FileText },
    { label: "Reports", path: "/reports", icon: FileText },
    { label: "School settings", path: "/settings", icon: Settings },
  ],
  teacher: [
    { label: "Dashboard", path: "/", icon: LayoutDashboard },
    { label: "My classes", path: "/classes", icon: UsersRound },
    { label: "Enter marks", path: "/examinations", icon: ClipboardCheck },
    { label: "My submissions", path: "/submissions", icon: FileText },
    { label: "Results", path: "/results", icon: GraduationCap },
  ],
  headteacher: [
    { label: "Dashboard", path: "/", icon: LayoutDashboard },
    { label: "Review results", path: "/results", icon: ClipboardCheck },
    { label: "Examination progress", path: "/examinations", icon: CalendarDays },
    { label: "Students", path: "/students", icon: UsersRound },
    { label: "Teachers", path: "/teachers", icon: GraduationCap },
  ],
};

const pageNames: Record<string, string> = {
  "/students": "Students",
  "/teachers": "Teachers",
  "/classes": "Classes & subjects",
  "/academic-years": "Academic years",
  "/examinations": "Examinations",
  "/results": "Results",
  "/reports": "Reports",
  "/profile": "My profile",
  "/settings": "School settings",
  "/submissions": "My submissions",
};

function roleName(role: UserRole) {
  return role === "admin" ? "Administrator" : role === "headteacher" ? "Headteacher" : "Teacher";
}

export function AppLayout() {
  const { profile } = useAuth();
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [loggingOut, setLoggingOut] = useState(false);
  const [logoutError, setLogoutError] = useState<string | null>(null);
  const [profileMenuOpen, setProfileMenuOpen] = useState(false);
  const [theme, setTheme] = useState<"light" | "dark">(() =>
    window.localStorage.getItem("barekuma-theme") === "dark" ? "dark" : "light",
  );
  const profileMenuRef = useRef<HTMLDivElement>(null);
  const location = useLocation();

  useEffect(() => {
    function closeProfileMenu(event: MouseEvent) {
      if (event.target instanceof Node && !profileMenuRef.current?.contains(event.target)) {
        setProfileMenuOpen(false);
      }
    }
    document.addEventListener("mousedown", closeProfileMenu);
    return () => document.removeEventListener("mousedown", closeProfileMenu);
  }, []);

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    window.localStorage.setItem("barekuma-theme", theme);
  }, [theme]);

  if (!profile) return null;
  const name = profile.full_name || profile.email;
  const initials = name.split(/\s+/).slice(0, 2).map((part) => part[0]?.toUpperCase()).join("");
  const currentPage = location.pathname === "/" ? "Dashboard" : pageNames[location.pathname] ?? "School workspace";

  async function handleSignOut() {
    setProfileMenuOpen(false);
    setLoggingOut(true);
    setLogoutError(null);
    try {
      const { error } = await supabase.auth.signOut();
      if (error) {
        setLogoutError(error.message);
        setLoggingOut(false);
      }
    } catch (error) {
      setLogoutError(error instanceof Error ? error.message : "Could not sign out.");
      setLoggingOut(false);
    }
  }

  return (
    <div className="app-shell">
      {sidebarOpen && <button className="sidebar-backdrop" aria-label="Close navigation" onClick={() => setSidebarOpen(false)} />}
      <aside className={`sidebar ${sidebarOpen ? "sidebar-open" : ""}`}>
        <div className="sidebar-brand">
          <BrandMark />
          <div className="sidebar-brand-copy">
            <strong>BAREKUMA D/A J.H.S</strong>
            <span>Examination portal</span>
          </div>
          <button className="sidebar-close" aria-label="Close navigation" onClick={() => setSidebarOpen(false)}><X size={19} /></button>
        </div>

        <div className="school-chip">
          <span className="school-chip-dot" />
          <span>School workspace</span>
        </div>

        <p className="nav-section-label">MENU</p>
        <nav className="main-nav" aria-label="Main navigation">
          {navigation[profile.role].map((item) => {
            const Icon = item.icon;
            return (
              <NavLink
                key={`${item.path}-${item.label}`}
                to={item.path}
                end={item.path === "/"}
                className={({ isActive }) => `nav-link ${isActive ? "nav-link-active" : ""}`}
                onClick={() => setSidebarOpen(false)}
              >
                <Icon size={18} strokeWidth={1.8} />
                <span>{item.label}</span>
              </NavLink>
            );
          })}
        </nav>

        <div className="sidebar-help">
          <div className="help-icon"><BookOpen size={17} /></div>
          <strong>Need a hand?</strong>
          <p>Contact your school administrator for account support.</p>
          <span className="support-label">Ask your administrator</span>
        </div>

        <div className="sidebar-user">
          <span className="user-avatar">{initials || "U"}</span>
          <div className="user-details">
            <strong>{name}</strong>
            <span>{roleName(profile.role)}</span>
          </div>
          <button className="logout-button" onClick={handleSignOut} disabled={loggingOut} aria-label="Sign out">
            <LogOut size={17} />
          </button>
        </div>
      </aside>

      <div className="main-column">
        <header className="topbar">
          <div className="topbar-start">
            <button className="mobile-menu" aria-label="Open navigation" onClick={() => setSidebarOpen(true)}><Menu size={21} /></button>
            <div className="breadcrumb">
              <span>School portal</span>
              <span className="breadcrumb-divider">/</span>
              <strong>{currentPage}</strong>
            </div>
          </div>
          <div className="topbar-right">
            <button
              className="theme-toggle"
              type="button"
              aria-label={`Switch to ${theme === "dark" ? "light" : "dark"} mode`}
              title={`Switch to ${theme === "dark" ? "light" : "dark"} mode`}
              onClick={() => setTheme((current) => current === "dark" ? "light" : "dark")}
            >
              {theme === "dark" ? <Sun size={17} /> : <Moon size={17} />}
              <span>{theme === "dark" ? "Light" : "Dark"}</span>
            </button>
            <span className="topbar-date">{new Intl.DateTimeFormat(undefined, { weekday: "short", day: "numeric", month: "short" }).format(new Date())}</span>
            <div className="profile-menu-wrap" ref={profileMenuRef}>
              <button
                className="profile-menu-trigger"
                type="button"
                aria-label="Open profile menu"
                aria-haspopup="menu"
                aria-expanded={profileMenuOpen}
                onClick={() => setProfileMenuOpen((open) => !open)}
                onKeyDown={(event) => { if (event.key === "Escape") setProfileMenuOpen(false); }}
              >
                <span className="topbar-avatar">{initials || "U"}</span>
                <ChevronDown size={13} />
              </button>
              {profileMenuOpen && (
                <div className="profile-menu" role="menu">
                  <div className="profile-menu-summary">
                    <strong>{name}</strong>
                    <span>{profile.email}</span>
                    <small>{roleName(profile.role)}</small>
                  </div>
                  <NavLink className="profile-menu-item" role="menuitem" to="/profile" onClick={() => setProfileMenuOpen(false)}>
                    <UserRound size={16} /> My profile
                  </NavLink>
                  <button className="profile-menu-item profile-menu-logout" type="button" role="menuitem" onClick={() => void handleSignOut()} disabled={loggingOut}>
                    <LogOut size={16} /> {loggingOut ? "Signing out…" : "Sign out"}
                  </button>
                </div>
              )}
            </div>
          </div>
        </header>
        {logoutError && <div className="logout-error" role="alert">{logoutError}</div>}
        <main className="page-content"><Outlet /></main>
      </div>
    </div>
  );
}

export function ModulePage() {
  const { profile } = useAuth();
  const location = useLocation();
  const moduleName = pageNames[location.pathname] ?? "This section";

  return (
    <section className="module-page">
      <p className="eyebrow">{profile ? roleName(profile.role).toUpperCase() : "SCHOOL PORTAL"}</p>
      <h1>{moduleName}</h1>
      <div className="panel module-panel">
        <span className="module-icon"><BookOpen size={22} /></span>
        <div>
          <h2>{moduleName} workspace</h2>
          <p>
            This section is being connected to your Supabase school records. Your account is signed in and access is limited by your school role.
          </p>
        </div>
      </div>
    </section>
  );
}
