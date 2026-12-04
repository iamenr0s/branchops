"use client";

import { cn } from "cn";
import { Command, Keyboard, Menu, PanelLeftClose, PanelLeftOpen } from "lucide-react";
import { Suspense, useCallback, useState } from "react";
import { CommandPalette } from "@/components/command-palette/command-palette";
import { ShortcutsDialog } from "@/components/command-palette/shortcuts-dialog";
import { AccountMenu } from "@/components/layout/account-menu";
import { NotificationBell } from "@/components/notifications/notification-bell";
import { DemoBanner } from "@/components/layout/demo-banner";
import { GLOBAL_SEARCH_ID, GlobalSearch } from "@/components/layout/global-search";
import { RefreshButton } from "@/components/layout/refresh-button";
import { SidebarNav } from "@/components/layout/sidebar-nav";
import { BrandLogo } from "@/components/shared/brand-logo";
import { ThemeToggle } from "@/components/layout/theme-toggle";
import { Button } from "@/components/ui/button";
import { Sheet, SheetContent, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { useHotkey } from "@/hooks/use-hotkey";
import { useLocalStorage } from "@/hooks/use-local-storage";
import { usePulls } from "@/hooks/use-pulls";
import { useRefresh } from "@/hooks/use-refresh";
import { PREF_KEYS, type Density } from "@/lib/preferences";

function Brand({ collapsed }: { collapsed: boolean }) {
  return (
    <div className={cn("flex h-12 items-center gap-2 px-3 font-semibold", collapsed && "justify-center px-0")}>
      <BrandLogo className="size-6 shrink-0" />
      {collapsed ? <span className="sr-only">BranchOps</span> : <span className="truncate text-sm">BranchOps</span>}
    </div>
  );
}

export function AppShell({ children, canLeaveDemo }: { children: React.ReactNode; canLeaveDemo: boolean }) {
  const [collapsed, setCollapsed] = useLocalStorage(PREF_KEYS.sidebarCollapsed, false);
  const [density, setDensity] = useLocalStorage<Density>(PREF_KEYS.density, "compact");
  const [mobileOpen, setMobileOpen] = useState(false);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  const { data } = usePulls();
  const refresh = useRefresh();

  const toggleSidebar = useCallback(() => setCollapsed(!collapsed), [collapsed, setCollapsed]);
  const toggleDensity = useCallback(() => setDensity(density === "compact" ? "comfortable" : "compact"), [density, setDensity]);
  useHotkey("mod+k", useCallback(() => setPaletteOpen((o) => !o), []));
  useHotkey("/", useCallback(() => document.getElementById(GLOBAL_SEARCH_ID)?.focus(), []));
  useHotkey("?", useCallback(() => setShortcutsOpen(true), []));
  useHotkey("[", toggleSidebar);
  useHotkey("d", toggleDensity);
  useHotkey("r", useCallback(() => void refresh(), [refresh]));

  return (
    <div id="app-shell" className="flex h-dvh overflow-hidden">
      <aside
        className={cn("hidden shrink-0 flex-col border-r bg-sidebar transition-[width] md:flex", collapsed ? "w-14" : "w-60")}
        aria-label="Sidebar"
      >
        <Brand collapsed={collapsed} />
        <div className="flex-1 overflow-y-auto px-2 py-2">
          <Suspense>
            <SidebarNav collapsed={collapsed} />
          </Suspense>
        </div>
        <div className="border-t p-2">
          <Button
            variant="ghost"
            size="sm"
            className={cn("w-full justify-start text-muted-foreground", collapsed && "justify-center")}
            onClick={toggleSidebar}
            aria-label={collapsed ? "Expand sidebar ([)" : "Collapse sidebar ([)"}
            aria-expanded={!collapsed}
          >
            {collapsed ? <PanelLeftOpen className="size-4" aria-hidden /> : <PanelLeftClose className="size-4" aria-hidden />}
            {collapsed ? null : "Collapse"}
          </Button>
        </div>
      </aside>

      <Sheet open={mobileOpen} onOpenChange={setMobileOpen}>
        <SheetContent side="left" className="w-64 p-0">
          <SheetHeader className="p-0">
            <SheetTitle asChild>
              <div><Brand collapsed={false} /></div>
            </SheetTitle>
          </SheetHeader>
          <div className="px-2">
            <Suspense>
              <SidebarNav collapsed={false} onNavigate={() => setMobileOpen(false)} />
            </Suspense>
          </div>
        </SheetContent>
      </Sheet>

      <div className="flex min-w-0 flex-1 flex-col">
        {data?.mode === "demo" ? <DemoBanner /> : null}
        <header className="flex h-12 shrink-0 items-center gap-2 border-b px-3">
          <Button variant="ghost" size="icon" className="size-8 md:hidden" onClick={() => setMobileOpen(true)} aria-label="Open navigation">
            <Menu className="size-4" aria-hidden />
          </Button>
          <Suspense>
            <GlobalSearch />
          </Suspense>
          <div className="ml-auto flex items-center gap-1">
            <Button variant="outline" size="sm" className="hidden h-8 gap-1.5 text-muted-foreground sm:inline-flex" onClick={() => setPaletteOpen(true)} aria-keyshortcuts="Meta+K Control+K">
              <Command className="size-3.5" aria-hidden />
              <span>Command</span>
              <kbd className="font-mono text-xs">⌘/Ctrl K</kbd>
            </Button>
            <Button variant="ghost" size="icon" className="size-8 sm:hidden" onClick={() => setPaletteOpen(true)} aria-label="Open command palette">
              <Command className="size-4" aria-hidden />
            </Button>
            <RefreshButton />
            <NotificationBell />
            <Button variant="ghost" size="icon" className="size-8" onClick={() => setShortcutsOpen(true)} aria-label="Keyboard shortcuts (?)">
              <Keyboard className="size-4" aria-hidden />
            </Button>
            <ThemeToggle />
            {data ? <AccountMenu viewer={data.viewer} mode={data.mode} canLeaveDemo={canLeaveDemo} /> : null}
          </div>
        </header>
        <main className="min-h-0 flex-1 overflow-y-auto">{children}</main>
      </div>

      <Suspense>
        <CommandPalette
          open={paletteOpen}
          onOpenChange={setPaletteOpen}
          onToggleSidebar={toggleSidebar}
          onToggleDensity={toggleDensity}
          onShowShortcuts={() => setShortcutsOpen(true)}
        />
      </Suspense>
      <ShortcutsDialog open={shortcutsOpen} onOpenChange={setShortcutsOpen} />
    </div>
  );
}
