import React from "react";
import { NavLink, useLocation, useNavigate } from "react-router-dom";
import { motion } from "framer-motion";
import {
  BarChart3,
  BookOpenCheck,
  CalendarClock,
  ClipboardCheck,
  FileSearch,
  GraduationCap,
  LayoutDashboard,
  LogOut,
  QrCode,
  Settings,
  ShieldCheck,
  UserCog,
  Users,
} from "lucide-react";
import { useAuth } from "../lib/auth";

interface NavItem {
  to: string;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
  roles: Array<"student" | "teacher" | "admin" | "auditor">;
}

const NAV_ITEMS: NavItem[] = [
  { to: "/dashboard", label: "Dashboard", icon: LayoutDashboard, roles: ["student", "teacher", "admin", "auditor"] },
  { to: "/attendance/take", label: "Take Attendance", icon: ClipboardCheck, roles: ["teacher", "admin"] },
  { to: "/checkin", label: "QR Check-in", icon: QrCode, roles: ["student"] },
  { to: "/attendance/history", label: "History", icon: CalendarClock, roles: ["student", "teacher", "admin", "auditor"] },
  { to: "/students", label: "Students", icon: GraduationCap, roles: ["teacher", "admin", "auditor"] },
  { to: "/classes", label: "Classes", icon: BookOpenCheck, roles: ["teacher", "admin", "auditor"] },
  { to: "/staff", label: "Staff", icon: Users, roles: ["teacher", "admin", "auditor"] },
  { to: "/reports", label: "Reports", icon: BarChart3, roles: ["teacher", "admin", "auditor"] },
  { to: "/consent", label: "Biometric Consent", icon: ShieldCheck, roles: ["student", "teacher", "admin", "auditor"] },
  { to: "/audit", label: "Audit Log", icon: FileSearch, roles: ["teacher", "admin", "auditor"] },
  { to: "/settings", label: "Settings", icon: Settings, roles: ["teacher", "admin", "auditor"] },
];

export function AppShell({ children }: { children: React.ReactNode }) {
  const { user, logout } = useAuth();
  const location = useLocation();
  const navigate = useNavigate();

  const visibleItems = user
    ? NAV_ITEMS.filter((item) => item.roles.includes(user.role))
    : [];

  const handleLogout = async () => {
    await logout();
    navigate("/login");
  };

  return (
    <div className="min-h-screen bg-[#EDEDEA] flex">
      {/* Left 64px Icon Rail */}
      <aside
        aria-label="Primary Navigation"
        className="fixed inset-y-0 left-0 z-30 w-[64px] bg-[#1E3A2F] hidden md:flex flex-col items-center py-4 gap-3 border-r border-[#162C23]"
      >
        <button
          type="button"
          onClick={() => navigate("/dashboard")}
          title="AttendanceOne — Green Valley High"
          aria-label="AttendanceOne Home"
          className="w-10 h-10 rounded-[12px] bg-[#7DD8B0] text-[#1E3A2F] flex items-center justify-center font-bold text-sm tracking-tight mb-2 hover:brightness-95 transition"
        >
          A1
        </button>

        {/* Mint vertical pill container */}
        <nav className="flex-1 w-[46px] rounded-full bg-[#7DD8B0]/15 py-2 flex flex-col items-center gap-1.5 overflow-y-auto">
          {visibleItems.map((item) => {
            const Icon = item.icon;
            const active =
              location.pathname === item.to ||
              (item.to !== "/dashboard" && location.pathname.startsWith(item.to));
            return (
              <NavLink
                key={item.to}
                to={item.to}
                aria-label={item.label}
                className="group relative w-9 h-9 rounded-full flex items-center justify-center transition-colors"
              >
                {active && (
                  <motion.span
                    layoutId="rail-active-pill"
                    transition={{ duration: 0.25, ease: [0.22, 1, 0.36, 1] }}
                    className="absolute inset-0 rounded-full bg-white shadow-sm"
                  />
                )}
                <Icon
                  className={`relative z-10 w-[18px] h-[18px] transition-colors ${
                    active ? "text-[#1E3A2F]" : "text-[#D1FAE5] group-hover:text-white"
                  }`}
                />
                {/* Tooltip */}
                <span className="pointer-events-none opacity-0 group-hover:opacity-100 group-focus-visible:opacity-100 transition-opacity absolute left-12 z-50 whitespace-nowrap rounded-[8px] bg-[#1E3A2F] px-2.5 py-1.5 text-[12px] font-medium text-white shadow-lift border border-[#7DD8B0]/30">
                  {item.label}
                </span>
              </NavLink>
            );
          })}
        </nav>

        <div className="flex flex-col items-center gap-2 pt-2">
          <div
            title={`${user?.name} (${user?.role})`}
            aria-label={`Signed in as ${user?.name}`}
            className="w-9 h-9 rounded-full bg-[#1E5E3F] text-[#E3F7EE] flex items-center justify-center text-xs font-semibold"
          >
            {user?.name
              ? user.name
                  .split(" ")
                  .map((p) => p[0])
                  .slice(0, 2)
                  .join("")
                  .toUpperCase()
              : <UserCog className="w-4 h-4" />}
          </div>
          <button
            type="button"
            onClick={handleLogout}
            aria-label="Sign out"
            title="Sign out"
            className="group relative w-9 h-9 rounded-full flex items-center justify-center text-[#A7F3D0] hover:bg-white/10 hover:text-white transition"
          >
            <LogOut className="w-4 h-4" />
            <span className="pointer-events-none opacity-0 group-hover:opacity-100 transition-opacity absolute left-12 z-50 whitespace-nowrap rounded-[8px] bg-[#1E3A2F] px-2.5 py-1.5 text-[12px] font-medium text-white shadow-lift">
              Sign out
            </span>
          </button>
        </div>
      </aside>

      {/* Main Content Area */}
      <div className="flex-1 md:pl-[64px] flex flex-col min-w-0">
        {/* Compact mobile header */}
        <header className="md:hidden sticky top-0 z-20 bg-[#1E3A2F] text-white px-4 py-3 flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-[10px] bg-[#7DD8B0] text-[#1E3A2F] flex items-center justify-center text-xs font-bold">
              A1
            </div>
            <div>
              <div className="text-sm font-semibold leading-tight">AttendanceOne</div>
              <div className="text-[11px] text-[#A7F3D0] leading-tight">Green Valley High</div>
            </div>
          </div>
          <button
            type="button"
            onClick={handleLogout}
            className="rounded-[10px] bg-white/10 px-3 py-1.5 text-xs font-medium text-white"
          >
            Sign out
          </button>
        </header>

        {/* Mobile scrollable nav pills */}
        <nav className="md:hidden flex gap-1.5 overflow-x-auto px-4 py-2.5 bg-white border-b border-[#E5E7EB]">
          {visibleItems.map((item) => {
            const active = location.pathname === item.to;
            return (
              <NavLink
                key={item.to}
                to={item.to}
                className={`whitespace-nowrap px-3 py-1.5 rounded-full text-xs font-medium transition ${
                  active
                    ? "bg-[#1E3A2F] text-white"
                    : "bg-[#F3F4F2] text-[#4B5563]"
                }`}
              >
                {item.label}
              </NavLink>
            );
          })}
        </nav>

        <main className="flex-1 p-4 md:p-8 max-w-[1400px] w-full mx-auto">
          {children}
        </main>
      </div>
    </div>
  );
}
