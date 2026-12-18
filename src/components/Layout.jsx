import { useEffect, useMemo, useState } from "react";
import { NavLink, Outlet, useLocation, useNavigate } from "react-router-dom";
import {
  Award,
  BarChart3,
  Bell,
  BookOpen,
  Building2,
  CalendarDays,
  CheckSquare,
  ClipboardList,
  FileText,
  GraduationCap,
  LayoutDashboard,
  LogOut,
  Megaphone,
  Menu,
  Sparkles,
  Users,
  X,
} from "lucide-react";
import { arrayUnion, doc, updateDoc } from "firebase/firestore";
import { useAuth } from "../context/useAuth";
import { db } from "../services/firebase";
import { subscribeCollection } from "../services/firestoreService";
import {
  formatDateTime,
  getLocalDateString,
  getTodayDayName,
  ROLES,
  teacherMatchesClass,
  toDate,
} from "../utils/academicUtils";

const NAV_BY_ROLE = {
  [ROLES.ADMIN]: [
    { to: "/admin", label: "Dashboard", icon: LayoutDashboard, end: true },
    { to: "/admin/college", label: "College Structure", icon: Building2 },
    { to: "/admin/users", label: "Users & Approvals", icon: Users },
    { to: "/attendance", label: "Attendance", icon: CheckSquare },
    { to: "/assignments", label: "Assignments", icon: ClipboardList },
    { to: "/marks", label: "Exams & Marks", icon: Award },
    { to: "/timetable", label: "Timetable & Schedule", icon: CalendarDays },
    { to: "/resources", label: "Notes & PYQ Papers", icon: BookOpen },
    { to: "/communication", label: "Notices & Alerts", icon: Megaphone },
    { to: "/reports", label: "Reports & Exports", icon: BarChart3 },
    { to: "/assistant", label: "AI Assistant", icon: Sparkles },
  ],
  [ROLES.TEACHER]: [
    { to: "/teacher", label: "Dashboard", icon: LayoutDashboard, end: true },
    { to: "/teacher/students", label: "Students & Approvals", icon: Users },
    { to: "/attendance", label: "Attendance", icon: CheckSquare },
    { to: "/assignments", label: "Assignments", icon: ClipboardList },
    { to: "/marks", label: "Exams & Marks", icon: Award },
    { to: "/timetable", label: "Timetable & Extra Class", icon: CalendarDays },
    { to: "/resources", label: "Notes & PYQ Papers", icon: BookOpen },
    { to: "/communication", label: "Announcements & Alerts", icon: Megaphone },
    { to: "/reports", label: "Class Reports", icon: BarChart3 },
    { to: "/assistant", label: "AI Assistant", icon: Sparkles },
  ],
  [ROLES.STUDENT]: [
    { to: "/student", label: "Dashboard", icon: LayoutDashboard, end: true },
    { to: "/attendance", label: "My Attendance", icon: CheckSquare },
    { to: "/assignments", label: "Assignments", icon: ClipboardList },
    { to: "/marks", label: "Exam Results", icon: Award },
    { to: "/timetable", label: "My Timetable", icon: CalendarDays },
    { to: "/resources", label: "Study Material & PYQs", icon: FileText },
    { to: "/communication", label: "Notices & Alerts", icon: Megaphone },
    { to: "/assistant", label: "AI Assistant", icon: Sparkles },
  ],
};

export default function Layout() {
  const { userProfile, logout } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const [mobileOpen, setMobileOpen] = useState(false);
  const [notifOpen, setNotifOpen] = useState(false);
  const [notifications, setNotifications] = useState([]);
  const [todayClasses, setTodayClasses] = useState([]);
  const [upcomingDeadlines, setUpcomingDeadlines] = useState([]);

  const role = userProfile?.role || ROLES.STUDENT;
  const navItems = useMemo(() => NAV_BY_ROLE[role] || [], [role]);

  const uid = userProfile?.uid || "";
  const dept = userProfile?.department || "";
  const sem = userProfile?.semester || "";
  const sec = userProfile?.section || "";
  const assignedSem = userProfile?.assignedSemester || "";
  const assignedSec = userProfile?.assignedSection || "";
  const assignedSectionsKey = JSON.stringify(userProfile?.assignedSections || []);

  useEffect(() => {
    if (!uid) return undefined;
    let parsedAssignedSections;
    try {
      parsedAssignedSections = JSON.parse(assignedSectionsKey);
    } catch {
      parsedAssignedSections = [];
    }
    const teacherProfileSnapshot = {
      role,
      department: dept,
      assignedSemester: assignedSem,
      assignedSection: assignedSec,
      assignedSections: parsedAssignedSections,
    };

    const unsubNotifs = subscribeCollection(
      "notifications",
      [],
      (docs) => {
        const filtered = docs.filter((n) => {
          if (n.targetUserId && n.targetUserId === uid) return true;
          if (n.targetRole && n.targetRole !== "all" && n.targetRole !== role) return false;
          if (n.department && dept && n.department !== dept) return false;
          if (n.section && role === ROLES.STUDENT && n.section !== sec) return false;
          return !n.targetUserId;
        });
        filtered.sort((a, b) => (toDate(b.createdAt)?.getTime() || 0) - (toDate(a.createdAt)?.getTime() || 0));
        setNotifications(filtered.slice(0, 20));
      },
      () => {}
    );

    const todayName = getTodayDayName();
    const unsubTt = subscribeCollection(
      "timetables",
      [{ field: "day", value: todayName }],
      (docs) => {
        const mine = docs.filter((t) => {
          if (role === ROLES.ADMIN) return true;
          if (role === ROLES.TEACHER) return t.teacherId === uid;
          return (
            t.department === dept &&
            String(t.semester) === String(sem) &&
            t.section === sec
          );
        });
        setTodayClasses(mine);
      },
      () => {}
    );

    const unsubAssign = subscribeCollection(
      "assignments",
      [],
      (docs) => {
        const now = Date.now();
        const in48h = now + 48 * 60 * 60 * 1000;
        const soon = docs.filter((a) => {
          const d = toDate(a.deadline)?.getTime();
          if (!d || d < now || d > in48h) return false;
          if (role === ROLES.ADMIN) return true;
          if (role === ROLES.TEACHER) {
            return a.teacherId === uid || teacherMatchesClass(teacherProfileSnapshot, a);
          }
          return (
            a.department === dept &&
            String(a.semester) === String(sem) &&
            a.section === sec
          );
        });
        setUpcomingDeadlines(soon);
      },
      () => {}
    );

    return () => {
      unsubNotifs();
      unsubTt();
      unsubAssign();
    };
  }, [uid, dept, sem, sec, assignedSem, assignedSec, assignedSectionsKey, role]);

  const unreadCount = useMemo(() => {
    const uid = userProfile?.uid;
    if (!uid) return 0;
    return notifications.filter((n) => !(n.readBy || []).includes(uid)).length;
  }, [notifications, userProfile?.uid]);

  const currentRouteTitle = useMemo(() => {
    const match = navItems.find((item) =>
      item.end ? location.pathname === item.to : location.pathname.startsWith(item.to)
    );
    return match?.label || "CampusIQ";
  }, [navItems, location.pathname]);

  async function markNotificationRead(id) {
    if (!db || !userProfile?.uid) return;
    try {
      await updateDoc(doc(db, "notifications", id), {
        readBy: arrayUnion(userProfile.uid),
      });
    } catch {
      // ignore
    }
  }

  async function handleLogout() {
    await logout();
    if (role === ROLES.ADMIN) {
      navigate("/auth/admin", { replace: true });
    } else if (role === ROLES.TEACHER) {
      navigate("/auth/teacher", { replace: true });
    } else {
      navigate("/auth", { replace: true });
    }
  }

  const todayStr = getLocalDateString();

  return (
    <div className="app-shell">
      <div
        className={`sidebar-backdrop ${mobileOpen ? "open" : ""}`}
        onClick={() => setMobileOpen(false)}
      />

      <aside className={`sidebar ${mobileOpen ? "open" : ""}`}>
        <div className="sidebar-brand">
          <div className="brand-mark">
            <GraduationCap size={20} />
          </div>
          <div style={{ flex: 1, minWidth: 0 }}>
            <div className="brand-title">CampusIQ</div>
            <div className="brand-subtitle">{role} portal</div>
          </div>
          <button
            type="button"
            className="mobile-menu-btn"
            style={{ color: "#fff", borderColor: "rgba(255,255,255,0.2)" }}
            onClick={() => setMobileOpen(false)}
            aria-label="Close navigation"
          >
            <X size={18} />
          </button>
        </div>

        <nav className="sidebar-nav" aria-label="Main Navigation">
          <div className="nav-section-label">Academic Workspace</div>
          {navItems.map((item) => {
            const Icon = item.icon;
            return (
              <NavLink
                key={item.to}
                to={item.to}
                end={item.end}
                onClick={() => setMobileOpen(false)}
                className={({ isActive }) => `nav-link ${isActive ? "active" : ""}`}
              >
                <Icon size={18} />
                <span>{item.label}</span>
              </NavLink>
            );
          })}
        </nav>

        <div className="sidebar-footer">
          <div style={{ minWidth: 0 }}>
            <div
              style={{
                fontSize: "0.85rem",
                fontWeight: 600,
                color: "#fff",
                overflow: "hidden",
                textOverflow: "ellipsis",
                whiteSpace: "nowrap",
              }}
            >
              {userProfile?.fullName || "User"}
            </div>
            <div
              style={{
                fontSize: "0.73rem",
                color: "#94a3b8",
                overflow: "hidden",
                textOverflow: "ellipsis",
                whiteSpace: "nowrap",
              }}
            >
              {userProfile?.department || userProfile?.email}
            </div>
          </div>
          <button
            type="button"
            className="btn btn-ghost btn-sm"
            onClick={handleLogout}
            style={{ color: "#e2e8f0", padding: "6px 8px" }}
            title="Sign out"
            aria-label="Sign out"
          >
            <LogOut size={17} />
          </button>
        </div>
      </aside>

      <div className="main-area">
        <header className="topbar">
          <div className="topbar-left">
            <button
              type="button"
              className="mobile-menu-btn"
              onClick={() => setMobileOpen(true)}
              aria-label="Open navigation"
            >
              <Menu size={20} />
            </button>
            <h1 className="topbar-title">{currentRouteTitle}</h1>
          </div>

          <div className="topbar-right">
            <span className="badge badge-info" style={{ textTransform: "uppercase" }}>
              {role}
              {role === ROLES.STUDENT && userProfile?.section ? ` · Sec ${userProfile.section}` : ""}
            </span>

            <div className="notif-wrapper">
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={() => setNotifOpen((v) => !v)}
                aria-label="Toggle alerts"
                style={{ position: "relative", padding: "7px 10px" }}
              >
                <Bell size={17} />
                {(unreadCount > 0 || upcomingDeadlines.length > 0) && (
                  <span className="notif-dot">{unreadCount + upcomingDeadlines.length}</span>
                )}
              </button>

              {notifOpen && (
                <div className="notif-popover">
                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 10 }}>
                    <strong style={{ fontSize: "0.9rem" }}>Smart Alerts ({todayStr})</strong>
                    <button
                      type="button"
                      className="btn btn-ghost btn-sm"
                      onClick={() => {
                        setNotifOpen(false);
                        navigate("/communication");
                      }}
                    >
                      View all
                    </button>
                  </div>

                  {todayClasses.length > 0 && (
                    <div className="alert alert-info" style={{ marginBottom: 8, padding: "8px 10px" }}>
                      <div>
                        <strong>{todayClasses.length} lecture(s) today</strong>
                        <div style={{ fontSize: "0.78rem" }}>
                          Next: {todayClasses[0].subjectName} ({todayClasses[0].startTime})
                        </div>
                      </div>
                    </div>
                  )}

                  {upcomingDeadlines.map((a) => (
                    <div key={a.id} className="alert alert-warning" style={{ marginBottom: 8, padding: "8px 10px" }}>
                      <div>
                        <strong>Deadline Soon: {a.title}</strong>
                        <div style={{ fontSize: "0.78rem" }}>Due {formatDateTime(a.deadline)}</div>
                      </div>
                    </div>
                  ))}

                  {notifications.length === 0 ? (
                    <div style={{ fontSize: "0.82rem", color: "var(--text-muted)", padding: "8px 0" }}>
                      No new notifications.
                    </div>
                  ) : (
                    <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
                      {notifications.slice(0, 6).map((n) => {
                        const isRead = (n.readBy || []).includes(userProfile?.uid);
                        return (
                          <div
                            key={n.id}
                            onClick={() => markNotificationRead(n.id)}
                            style={{
                              padding: "8px 10px",
                              borderRadius: 6,
                              background: isRead ? "var(--surface-muted)" : "var(--primary-soft)",
                              cursor: "pointer",
                              fontSize: "0.82rem",
                            }}
                          >
                            <div style={{ fontWeight: 600 }}>{n.title}</div>
                            <div style={{ color: "var(--text-muted)" }}>{n.message}</div>
                            <div style={{ fontSize: "0.72rem", color: "var(--text-subtle)", marginTop: 2 }}>
                              {formatDateTime(n.createdAt)}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              )}
            </div>
          </div>
        </header>

        <main className="page-content">
          <Outlet />
        </main>
      </div>
    </div>
  );
}
