"use client";

import { cn } from "cn";
import { Building2, FolderGit2, LayoutDashboard, ScrollText, Star, User, Users } from "lucide-react";
import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { useMemo } from "react";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { VIEW_ICONS } from "@/components/layout/view-icons";
import { usePulls } from "@/hooks/use-pulls";
import { countViews, PREDEFINED_VIEW_IDS, VIEWS } from "@/lib/filters/views";
import { DEFAULT_STALE_DAYS } from "@/lib/pr/status";

function NavItem({ href, label, icon: Icon, active, count, collapsed }: { href: string; label: string; icon: typeof LayoutDashboard; active: boolean; count?: number; collapsed: boolean }) {
  const link = (
    <Link
      href={href}
      aria-current={active ? "page" : undefined}
      className={cn(
        "flex h-8 items-center gap-2 rounded-md px-2 text-sm text-muted-foreground outline-none hover:bg-accent hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring",
        active && "bg-accent font-medium text-foreground",
        collapsed && "justify-center px-0",
      )}
    >
      <Icon className="size-4 shrink-0" aria-hidden />
      {collapsed ? <span className="sr-only">{label}</span> : <span className="truncate">{label}</span>}
      {!collapsed && count !== undefined ? <span className="ml-auto text-xs tabular-nums">{count}</span> : null}
    </Link>
  );
  if (!collapsed) return link;
  return (
    <Tooltip>
      <TooltipTrigger asChild>{link}</TooltipTrigger>
      <TooltipContent side="right">
        {label}
        {count !== undefined ? ` · ${count}` : ""}
      </TooltipContent>
    </Tooltip>
  );
}

export function SidebarNav({ collapsed, onNavigate }: { collapsed: boolean; onNavigate?: () => void }) {
  const pathname = usePathname();
  const params = useSearchParams();
  const { data } = usePulls();
  const activeView = pathname === "/" ? (params.get("view") ?? "all") : null;
  // A single org/repo param (and nothing else) is the "switched to" state for that entry.
  const onlyParam = (key: string, value: string) => pathname === "/" && params.size === 1 && params.get(key) === value;
  const favourites = data?.repositories.filter((r) => r.favourite && r.included) ?? [];
  const counts = useMemo(
    () =>
      data
        ? countViews(data.pullRequests, PREDEFINED_VIEW_IDS, { viewer: data.viewer.login, now: new Date(data.fetchedAt), staleDays: DEFAULT_STALE_DAYS })
        : null,
    [data],
  );

  return (
    <nav aria-label="Main" className="flex flex-col gap-4" onClick={onNavigate}>
      <div className="flex flex-col gap-0.5">
        <NavItem href="/" label="Dashboard" icon={LayoutDashboard} active={pathname === "/" && !params.toString()} collapsed={collapsed} />
      </div>
      <div className="flex flex-col gap-0.5">
        {!collapsed ? <p className="px-2 pb-1 text-xs font-medium text-muted-foreground">Views</p> : null}
        {PREDEFINED_VIEW_IDS.map((id) => (
          <NavItem
            key={id}
            href={id === "all" ? "/?view=all" : `/?view=${id}`}
            label={VIEWS[id].label}
            icon={VIEW_ICONS[id]}
            active={activeView === id && (id !== "all" || params.has("view"))}
            count={counts?.[id]}
            collapsed={collapsed}
          />
        ))}
      </div>
      {data && data.organisations.length > 0 ? (
        <div className="flex flex-col gap-0.5">
          {!collapsed ? <p className="px-2 pb-1 text-xs font-medium text-muted-foreground">Organisations</p> : null}
          {data.organisations.map((o) => (
            <NavItem
              key={o.login}
              href={`/?org=${encodeURIComponent(o.login)}`}
              label={o.name}
              icon={o.kind === "ORGANIZATION" ? Building2 : User}
              active={onlyParam("org", o.login)}
              collapsed={collapsed}
            />
          ))}
        </div>
      ) : null}
      {favourites.length > 0 ? (
        <div className="flex flex-col gap-0.5">
          {!collapsed ? <p className="px-2 pb-1 text-xs font-medium text-muted-foreground">Favourites</p> : null}
          {favourites.map((r) => (
            <NavItem key={r.id} href={`/?repo=${encodeURIComponent(r.fullName)}`} label={r.fullName} icon={Star} active={onlyParam("repo", r.fullName)} collapsed={collapsed} />
          ))}
        </div>
      ) : null}
      <div className="flex flex-col gap-0.5">
        {!collapsed ? <p className="px-2 pb-1 text-xs font-medium text-muted-foreground">Settings</p> : null}
        <NavItem href="/settings/accounts" label="Accounts" icon={Users} active={pathname === "/settings/accounts"} collapsed={collapsed} />
        <NavItem href="/settings/repositories" label="Repositories" icon={FolderGit2} active={pathname === "/settings/repositories"} collapsed={collapsed} />
        <NavItem href="/settings/audit-log" label="Audit log" icon={ScrollText} active={pathname === "/settings/audit-log"} collapsed={collapsed} />
      </div>
    </nav>
  );
}
