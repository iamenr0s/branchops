"use client";

import { BarChart3, Bell, Bookmark, Eraser, GitPullRequest, Keyboard, Moon, PanelLeft, RefreshCw, Rows3, Sun } from "lucide-react";
import { useTheme } from "next-themes";
import { useRouter } from "next/navigation";
import { CommandDialog, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList, CommandSeparator, CommandShortcut } from "@/components/ui/command";
import { VIEW_ICONS } from "@/components/layout/view-icons";
import { useFilters } from "@/hooks/use-filters";
import { usePulls } from "@/hooks/use-pulls";
import { useRefresh } from "@/hooks/use-refresh";
import { SUMMARY_CARD_IDS, PREDEFINED_VIEW_IDS, VIEWS } from "@/lib/filters/views";
import { DEFAULT_FILTERS } from "@/lib/validation/filters";

const PALETTE_VIEWS = [...new Set([...PREDEFINED_VIEW_IDS, ...SUMMARY_CARD_IDS])];

export function CommandPalette({
  open,
  onOpenChange,
  onToggleSidebar,
  onToggleDensity,
  onShowShortcuts,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onToggleSidebar: () => void;
  onToggleDensity: () => void;
  onShowShortcuts: () => void;
}) {
  const { data } = usePulls();
  const { setFilters } = useFilters();
  const { resolvedTheme, setTheme } = useTheme();
  const refresh = useRefresh();
  const router = useRouter();
  const run = (fn: () => void) => () => {
    onOpenChange(false);
    fn();
  };
  const openPrs = data?.pullRequests.filter((p) => p.state === "OPEN") ?? [];

  return (
    <CommandDialog open={open} onOpenChange={onOpenChange} title="Command palette" description="Jump to a view, find a pull request or run a command">
      <CommandInput placeholder="Type a command or search…" />
      <CommandList>
        <CommandEmpty>No results.</CommandEmpty>
        <CommandGroup heading="Views">
          {PALETTE_VIEWS.map((id) => {
            const Icon = VIEW_ICONS[id];
            return (
              <CommandItem key={id} value={`view ${VIEWS[id].label}`} onSelect={run(() => setFilters({ ...DEFAULT_FILTERS, view: id }, { savedView: null }))}>
                <Icon aria-hidden />
                {VIEWS[id].label}
              </CommandItem>
            );
          })}
        </CommandGroup>
        {data && data.savedViews.length > 0 ? (
          <CommandGroup heading="Saved views">
            {data.savedViews.map((v) => (
              <CommandItem key={v.id} value={`saved view ${v.name}`} onSelect={run(() => setFilters(v.filters, { savedView: v.id }))}>
                <Bookmark aria-hidden />
                {v.name}
              </CommandItem>
            ))}
          </CommandGroup>
        ) : null}
        <CommandSeparator />
        <CommandGroup heading="Actions">
          <CommandItem value="open notifications" onSelect={run(() => router.push("/notifications"))}>
            <Bell aria-hidden />Open notifications
          </CommandItem>
          <CommandItem value="open analytics metrics" onSelect={run(() => router.push("/analytics"))}>
            <BarChart3 aria-hidden />Open analytics
          </CommandItem>
          <CommandItem value="refresh data" onSelect={run(refresh)}>
            <RefreshCw aria-hidden />Refresh data<CommandShortcut>R</CommandShortcut>
          </CommandItem>
          <CommandItem value="clear filters" onSelect={run(() => setFilters(DEFAULT_FILTERS, { savedView: null }))}>
            <Eraser aria-hidden />Clear all filters
          </CommandItem>
          <CommandItem value="toggle theme dark light" onSelect={run(() => setTheme(resolvedTheme === "dark" ? "light" : "dark"))}>
            {resolvedTheme === "dark" ? <Sun aria-hidden /> : <Moon aria-hidden />}Switch to {resolvedTheme === "dark" ? "light" : "dark"} mode
          </CommandItem>
          <CommandItem value="toggle density compact comfortable" onSelect={run(onToggleDensity)}>
            <Rows3 aria-hidden />Toggle table density<CommandShortcut>D</CommandShortcut>
          </CommandItem>
          <CommandItem value="toggle sidebar" onSelect={run(onToggleSidebar)}>
            <PanelLeft aria-hidden />Toggle sidebar<CommandShortcut>[</CommandShortcut>
          </CommandItem>
          <CommandItem value="keyboard shortcuts help" onSelect={run(onShowShortcuts)}>
            <Keyboard aria-hidden />Keyboard shortcuts<CommandShortcut>?</CommandShortcut>
          </CommandItem>
        </CommandGroup>
        {openPrs.length > 0 ? (
          <>
            <CommandSeparator />
            <CommandGroup heading="Pull requests">
              {openPrs.map((pr) => (
                <CommandItem
                  key={pr.id}
                  value={`${pr.repoFullName} #${pr.number} ${pr.title} ${pr.author.login}`}
                  onSelect={run(() => setFilters({ ...DEFAULT_FILTERS, repos: [pr.repoFullName], q: `#${pr.number}` }))}
                >
                  <GitPullRequest aria-hidden />
                  <span className="truncate">{pr.title}</span>
                  <span className="ml-auto shrink-0 text-xs text-muted-foreground">{pr.repoFullName}#{pr.number}</span>
                </CommandItem>
              ))}
            </CommandGroup>
          </>
        ) : null}
      </CommandList>
    </CommandDialog>
  );
}
