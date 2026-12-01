"use client";

import {
  BriefcaseBusiness,
  CalendarClock,
  LayoutDashboard,
  LogOut,
  Menu,
  Search,
  Users,
  UserPlus,
  X,
} from "lucide-react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import Image from "next/image";
import { useCallback, useEffect, useState } from "react";
import { ThemeToggle } from "./theme-toggle";
import { logoutAction } from "@/src/features/auth/actions";
import { can, type AuthRole } from "@/src/lib/auth/rbac";

const navItems = [
  { href: "/dashboard", label: "Dashboard", icon: LayoutDashboard },
  { href: "/leads", label: "Leads", icon: Users },
  { href: "/follow-ups", label: "Follow-ups", icon: CalendarClock },
  { href: "/leads/add", label: "Add Leads", icon: UserPlus },
  { href: "/packages", label: "Packages", icon: BriefcaseBusiness },
  { href: "/users", label: "Create User", icon: UserPlus },
];

export function AppShell({
  children,
  role,
  userName,
}: {
  children: React.ReactNode;
  role: AuthRole;
  userName: string;
}) {
  const pathname = usePathname();
  const router = useRouter();
  const [sidebarHovered, setSidebarHovered] = useState(false);
  const [sidebarFocused, setSidebarFocused] = useState(false);
  const [mobileOpenPath, setMobileOpenPath] = useState<string | null>(null);
  const [paletteOpenPath, setPaletteOpenPath] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  const [activeResultIndex, setActiveResultIndex] = useState(0);
  const mobileOpen = mobileOpenPath === pathname;
  const paletteOpen = paletteOpenPath === pathname;
  const collapsed = !sidebarHovered && !sidebarFocused && !mobileOpen;
  const visibleNavItems = navItems.filter(
    (item) =>
      (item.href !== "/packages" || can(role, "packages.manage")) &&
      (item.href !== "/leads/add" || can(role, "leads.create")) &&
      (item.href !== "/users" || role === "SUPER_ADMIN"),
  );
  const matchingNavItems = visibleNavItems.filter((item) =>
    item.label.toLowerCase().includes(search.toLowerCase()),
  );
  const openPalette = useCallback(() => {
    setSearch("");
    setActiveResultIndex(0);
    setPaletteOpenPath(pathname);
  }, [pathname]);
  const userInitials =
    userName
      .trim()
      .split(/\s+/)
      .slice(0, 2)
      .map((part) => part[0]?.toUpperCase() ?? "")
      .join("") || "U";

  useEffect(() => {
    document.addEventListener("open-command-palette", openPalette);
    return () => document.removeEventListener("open-command-palette", openPalette);
  }, [openPalette]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        openPalette();
      }
      if (event.key === "Escape") {
        setPaletteOpenPath(null);
        setMobileOpenPath(null);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [openPalette]);

  useEffect(() => {
    const closeNavigationOverlays = () => {
      setMobileOpenPath(null);
      setPaletteOpenPath(null);
    };
    window.addEventListener("popstate", closeNavigationOverlays);
    return () => window.removeEventListener("popstate", closeNavigationOverlays);
  }, []);

  return (
    <div
      className="min-h-screen bg-background"
      onClickCapture={(event) => {
        if (event.target instanceof Element && event.target.closest("a[href]")) {
          setMobileOpenPath(null);
          setPaletteOpenPath(null);
        }
      }}
    >
      {mobileOpen && (
        <button
          type="button"
          aria-label="Close navigation"
          aria-controls="primary-navigation"
          className="fixed inset-0 z-40 bg-black/40 lg:hidden"
          onClick={() => setMobileOpenPath(null)}
        />
      )}
      <button
        type="button"
        onClick={() => setMobileOpenPath(pathname)}
        className="fixed left-3 top-3 z-30 grid h-10 w-10 place-items-center rounded-xl bg-card/95 shadow-lg shadow-slate-950/10 backdrop-blur transition-all hover:scale-105 hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring lg:hidden"
        aria-label="Open sidebar"
        aria-controls="primary-navigation"
        aria-expanded={mobileOpen}
      >
        <Menu className="h-4 w-4" />
      </button>
      <aside
        id="primary-navigation"
        onMouseEnter={() => setSidebarHovered(true)}
        onMouseLeave={() => {
          setSidebarHovered(false);
          setSidebarFocused(false);
        }}
        onFocus={() => setSidebarFocused(true)}
        onBlur={(event) => {
          if (!event.currentTarget.contains(event.relatedTarget as Node | null)) {
            setSidebarFocused(false);
          }
        }}
        className={`fixed inset-y-0 left-0 z-50 flex flex-col overflow-hidden bg-gradient-to-b from-sidebar via-sidebar to-sidebar/95 text-sidebar-foreground shadow-[18px_0_55px_-35px_rgba(2,6,23,0.8)] transition-[width,transform] duration-300 ease-in-out ${
          collapsed ? "w-[72px]" : "w-[260px]"
        } ${mobileOpen ? "translate-x-0" : "-translate-x-full lg:translate-x-0"}`}
      >
        <div aria-hidden="true" className="pointer-events-none absolute -right-24 -top-24 h-72 w-72 rounded-full bg-sidebar-primary/10 blur-3xl" />
        <div aria-hidden="true" className="pointer-events-none absolute -bottom-28 -left-24 h-64 w-64 rounded-full bg-blue-500/10 blur-3xl" />
        <div className="relative flex h-[76px] shrink-0 items-center gap-3 px-3.5">
          <div className="grid h-10 w-10 shrink-0 place-items-center overflow-hidden rounded-xl bg-white shadow-lg shadow-black/25">
            <Image
              src="/assets/logo.svg"
              alt="JMT"
              width={36}
              height={36}
              className="h-9 w-9 object-contain"
              priority
            />
          </div>
          {!collapsed && <div className="min-w-0">
            <p className="truncate text-sm font-bold tracking-tight">JMT CRM</p>
            <p className="mt-0.5 truncate text-[9px] font-semibold uppercase tracking-[0.18em] text-sidebar-foreground/45">Sales workspace</p>
          </div>}
          <button
            type="button"
            onClick={() => setMobileOpenPath(null)}
            className="ml-auto grid h-9 w-9 place-items-center rounded-lg lg:hidden"
            aria-label="Close sidebar"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <nav aria-label="Primary navigation" className="relative flex-1 space-y-1 overflow-y-auto px-2.5 py-4">
          {!collapsed && (
            <div className="mb-3 flex items-center gap-2 px-3">
              <span className="h-1.5 w-1.5 rounded-full bg-sidebar-primary shadow-[0_0_8px] shadow-sidebar-primary/40" />
              <p className="text-[9px] font-bold uppercase tracking-[0.2em] text-sidebar-foreground/40">
                Workspace
              </p>
            </div>
          )}
          <button
            type="button"
            data-command-trigger
            aria-label="Open page navigation"
            aria-keyshortcuts="Control+K Meta+K"
            onClick={openPalette}
            className={`group flex h-11 w-full items-center gap-3 rounded-xl px-3 text-[13px] text-sidebar-foreground/65 transition-all duration-200 hover:bg-sidebar-accent/65 hover:text-sidebar-accent-foreground hover:shadow-lg hover:shadow-black/10 ${collapsed ? "justify-center" : ""}`}
            title={collapsed ? "Search pages" : undefined}
          >
            <span className="grid h-8 w-8 shrink-0 place-items-center rounded-lg bg-sidebar-accent/45 transition-colors group-hover:bg-sidebar-primary/10 group-hover:text-sidebar-primary">
              <Search className="h-[17px] w-[17px]" aria-hidden="true" />
            </span>
            {!collapsed && <span className="truncate">Search pages</span>}
            {!collapsed && <kbd className="ml-auto rounded-md bg-sidebar-accent/70 px-1.5 py-0.5 font-mono text-[9px] text-sidebar-foreground/55">Ctrl K</kbd>}
          </button>
          {visibleNavItems.map((item) => {
            const active =
              item.href === "/leads"
                ? pathname === item.href ||
                  (pathname.startsWith(`${item.href}/`) && !pathname.startsWith("/leads/add"))
                : pathname === item.href || pathname.startsWith(`${item.href}/`);
            const Icon = item.icon;
            return (
              <Link
                key={item.href}
                href={item.href}
                onClick={() => setMobileOpenPath(null)}
                title={collapsed ? item.label : undefined}
                aria-current={active ? "page" : undefined}
                className={`group relative flex h-11 items-center gap-3 rounded-xl px-3 text-[13px] transition-all duration-200 ${
                  active
                    ? "bg-gradient-to-r from-sidebar-accent/95 via-sidebar-accent/70 to-transparent font-semibold text-sidebar-accent-foreground shadow-lg shadow-black/10"
                    : "text-sidebar-foreground/65 hover:translate-x-0.5 hover:bg-sidebar-accent/45 hover:text-sidebar-accent-foreground"
                } ${collapsed ? "justify-center" : ""}`}
              >
                {active && <span aria-hidden="true" className="absolute -left-2 top-1/2 h-6 w-1 -translate-y-1/2 rounded-r-full bg-sidebar-primary shadow-[0_0_10px] shadow-sidebar-primary/50" />}
                <span className={`grid h-8 w-8 shrink-0 place-items-center rounded-lg transition-all duration-200 ${active ? "bg-sidebar-primary/15 text-sidebar-primary shadow-inner shadow-sidebar-primary/10" : "text-sidebar-foreground/65 group-hover:scale-110 group-hover:bg-sidebar-accent group-hover:text-sidebar-accent-foreground"}`}>
                  <Icon className="h-[17px] w-[17px] transition-transform group-hover:scale-105" />
                </span>
                {!collapsed && <span className="truncate">{item.label}</span>}
                {!collapsed && active && (
                  <span aria-hidden="true" className="ml-auto h-1.5 w-1.5 rounded-full bg-sidebar-primary shadow-[0_0_10px] shadow-sidebar-primary/60" />
                )}
              </Link>
            );
          })}
        </nav>

        <div className="space-y-2.5 p-3">
          <div className={`flex items-center ${collapsed ? "justify-center" : "gap-2 px-2"}`}>
            <ThemeToggle />
            {!collapsed && <span className="text-xs font-medium text-sidebar-foreground/65">Appearance</span>}
          </div>
          <div
            role="group"
            aria-label={`Signed in as ${userName}, ${role.replaceAll("_", " ")}`}
            title={`${userName} · JMT ${role.replaceAll("_", " ")}`}
            className={`flex min-h-12 items-center gap-2.5 rounded-xl bg-gradient-to-br from-sidebar-accent/70 to-sidebar-accent/25 p-2.5 shadow-inner shadow-black/10 transition-colors ${collapsed ? "justify-center" : ""}`}
          >
            <span
              aria-hidden="true"
              className="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-gradient-to-br from-sidebar-primary to-sidebar-primary/70 text-[10px] font-bold text-sidebar-primary-foreground shadow-md shadow-black/20"
            >
              {userInitials}
            </span>
            {!collapsed && (
              <span className="min-w-0">
                <span className="block truncate text-xs font-semibold">{userName}</span>
                <span className="mt-0.5 block truncate text-[9px] font-semibold uppercase tracking-[0.1em] text-sidebar-primary">
                  JMT CRM · {role.replaceAll("_", " ")}
                </span>
              </span>
            )}
          </div>
          <button
            type="button"
            onClick={() => void logoutAction()}
            className={`flex h-11 w-full items-center gap-3 rounded-xl px-3 text-[13px] font-medium text-sidebar-foreground/60 transition-all hover:translate-x-0.5 hover:bg-destructive/10 hover:text-red-300 ${collapsed ? "justify-center" : ""}`}
            aria-label="Sign out"
            title={collapsed ? "Sign out" : undefined}
          >
            <LogOut className="h-4 w-4" />
            {!collapsed && "Sign out"}
          </button>
        </div>
      </aside>

      <div className={`transition-[padding] duration-300 ease-in-out ${collapsed ? "lg:pl-[72px]" : "lg:pl-[260px]"}`}>
        <main className="min-h-screen p-[clamp(1rem,2vw,2rem)] pt-14 lg:pt-[clamp(1rem,2vw,2rem)]">{children}</main>
      </div>

      {paletteOpen && (
        <div className="fixed inset-0 z-[80] flex items-start justify-center bg-black/35 px-4 pt-[12vh] backdrop-blur-sm" role="dialog" aria-modal="true" aria-label="Page navigation">
          <button type="button" aria-label="Close search" className="absolute inset-0" onClick={() => setPaletteOpenPath(null)} />
          <div className="relative w-full max-w-xl overflow-hidden rounded-2xl border bg-card shadow-2xl ring-1 ring-black/5">
            <div className="flex items-center gap-3 border-b px-4">
              <Search className="h-5 w-5 text-muted-foreground" />
              <input
                autoFocus
                aria-label="Search pages"
                value={search}
                onChange={(event) => {
                  setSearch(event.target.value);
                  setActiveResultIndex(0);
                }}
                onKeyDown={(event) => {
                  if (event.key === "ArrowDown" && matchingNavItems.length > 0) {
                    event.preventDefault();
                    setActiveResultIndex((index) => (index + 1) % matchingNavItems.length);
                  }
                  if (event.key === "ArrowUp" && matchingNavItems.length > 0) {
                    event.preventDefault();
                    setActiveResultIndex(
                      (index) => (index - 1 + matchingNavItems.length) % matchingNavItems.length,
                    );
                  }
                  if (event.key === "Enter" && matchingNavItems[activeResultIndex]) {
                    event.preventDefault();
                    router.push(matchingNavItems[activeResultIndex].href);
                    setPaletteOpenPath(null);
                  }
                }}
                placeholder="Search available pages..."
                className="h-14 flex-1 bg-transparent text-sm outline-none placeholder:text-muted-foreground/70"
              />
              <kbd className="rounded border bg-muted px-2 py-1 text-[10px] text-muted-foreground">ESC</kbd>
            </div>
            <div className="max-h-80 overflow-y-auto p-2">
              {matchingNavItems.length === 0 ? (
                <p className="px-3 py-8 text-center text-sm text-muted-foreground">
                  No matching pages.
                </p>
              ) : (
                matchingNavItems.map((item, index) => {
                  const Icon = item.icon;
                  return (
                    <Link
                      key={item.href}
                      href={item.href}
                      onClick={() => setPaletteOpenPath(null)}
                      onMouseMove={() => setActiveResultIndex(index)}
                      aria-current={pathname === item.href ? "page" : undefined}
                      className={`flex items-center gap-3 rounded-xl px-3 py-3 text-sm transition-colors ${
                        index === activeResultIndex
                          ? "bg-accent text-accent-foreground"
                          : "text-foreground hover:bg-accent"
                      }`}
                    >
                      <span className="grid h-9 w-9 place-items-center rounded-lg border bg-background shadow-sm">
                        <Icon className="h-4 w-4" />
                      </span>
                      <span className="font-medium">{item.label}</span>
                      {pathname === item.href && (
                        <span className="ml-auto text-xs text-muted-foreground">Current page</span>
                      )}
                    </Link>
                  );
                })
              )}
            </div>
            <div className="flex items-center gap-4 border-t bg-muted/40 px-4 py-2.5 text-[10px] text-muted-foreground">
              <span><kbd className="rounded border bg-background px-1 py-0.5 font-mono">↑</kbd> <kbd className="rounded border bg-background px-1 py-0.5 font-mono">↓</kbd> to navigate</span>
              <span><kbd className="rounded border bg-background px-1 py-0.5 font-mono">Enter</kbd> to open</span>
              <span className="ml-auto">JMT CRM</span>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
