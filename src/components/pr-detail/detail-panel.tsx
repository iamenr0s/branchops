"use client";

import { ExternalLink, X } from "lucide-react";
import dynamic from "next/dynamic";
import { createPortal } from "react-dom";
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { ActionBar } from "@/components/pr-detail/action-bar";
import { ChecksTab } from "@/components/pr-detail/checks-tab";
import { CommitsTab } from "@/components/pr-detail/commits-tab";
import { ConversationTab } from "@/components/pr-detail/conversation-tab";
import { OverviewTab } from "@/components/pr-detail/overview-tab";
import { TimelineTab } from "@/components/pr-detail/timeline-tab";
import { CIStatus } from "@/components/shared/ci-status";
import { ErrorState } from "@/components/shared/error-state";
import { ReadinessBadge } from "@/components/shared/readiness-badge";
import { ReviewStatus } from "@/components/shared/review-status";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useLocalStorage } from "@/hooks/use-local-storage";
import { usePrDetail, usePrParam, useRunAction } from "@/hooks/use-pr-detail";
import { usePulls } from "@/hooks/use-pulls";
import { mergeReadiness } from "@/lib/pr/status";
import { PREF_KEYS } from "@/lib/preferences";
import type { PullRequestAction } from "@/types/pr-detail";

// Diff highlighting (lowlight + grammars) loads only when the Files tab is opened.
const FilesTab = dynamic(() => import("@/components/pr-detail/files-tab").then((m) => m.FilesTab), {
  ssr: false,
  loading: () => <Skeleton className="h-24 w-full" />,
});

const MIN_WIDTH = 420;
const DEFAULT_WIDTH = 720;
const STEP = 32;
const maxWidth = () => (typeof window === "undefined" ? 1600 : Math.max(MIN_WIDTH, window.innerWidth - 240));
const clamp = (w: number) => Math.min(maxWidth(), Math.max(MIN_WIDTH, Math.round(w)));

function ResizeHandle({ width, onResize }: { width: number; onResize: (w: number) => void }) {
  const drag = useRef<{ x: number; w: number } | null>(null);
  return (
    <div
      role="separator"
      aria-orientation="vertical"
      aria-label="Resize details panel"
      aria-valuemin={MIN_WIDTH}
      aria-valuemax={maxWidth()}
      aria-valuenow={width}
      tabIndex={0}
      className="absolute inset-y-0 -left-1 z-10 hidden w-2 cursor-col-resize outline-none hover:bg-ring/30 focus-visible:bg-ring/50 md:block"
      onKeyDown={(e) => {
        if (e.key === "ArrowLeft") onResize(clamp(width + STEP));
        else if (e.key === "ArrowRight") onResize(clamp(width - STEP));
        else if (e.key === "Home") onResize(maxWidth());
        else if (e.key === "End") onResize(MIN_WIDTH);
        else return;
        e.preventDefault();
      }}
      onPointerDown={(e) => {
        drag.current = { x: e.clientX, w: width };
        e.currentTarget.setPointerCapture(e.pointerId);
      }}
      onPointerMove={(e) => {
        if (drag.current) onResize(clamp(drag.current.w + drag.current.x - e.clientX));
      }}
      onPointerUp={() => (drag.current = null)}
    />
  );
}

function PanelBody({ prId, onClose }: { prId: string; onClose: () => void }) {
  const { data: pulls } = usePulls();
  const { data: detail, isPending, isError, error, refetch } = usePrDetail(prId);
  const mutation = useRunAction(prId);
  const run = useCallback((a: PullRequestAction) => mutation.mutateAsync(a), [mutation]);
  const [tab, setTab] = useState("overview");
  const now = useMemo(() => new Date(), [detail]); // eslint-disable-line react-hooks/exhaustive-deps -- recompute relative times when data changes

  if (isPending) {
    return (
      <div className="flex flex-col gap-3 p-4" aria-busy="true" aria-label="Loading pull request">
        <Skeleton className="h-6 w-3/4" />
        <Skeleton className="h-4 w-1/2" />
        <Skeleton className="h-8 w-full" />
        <Skeleton className="h-40 w-full" />
      </div>
    );
  }
  if (isError || !detail || !pulls) {
    return <ErrorState title="Pull request could not be loaded" message={error?.message ?? "No data."} onRetry={() => void refetch()} />;
  }
  const { pr } = detail;
  const viewer = pulls.viewer.login;
  const simulated = pulls.mode === "demo";

  return (
    <>
      <header className="flex flex-col gap-2 border-b p-3">
        <div className="flex items-start gap-2">
          <div className="min-w-0 flex-1">
            <p className="text-xs text-muted-foreground">{pr.repoFullName} #{pr.number}</p>
            <h2 id="pr-detail-title" tabIndex={-1} className="text-base leading-snug font-semibold outline-none">{pr.title}</h2>
          </div>
          {pr.url ? (
            <Button asChild variant="ghost" size="icon" className="size-8">
              <a href={pr.url} target="_blank" rel="noopener noreferrer" aria-label="Open on GitHub"><ExternalLink className="size-4" aria-hidden /></a>
            </Button>
          ) : null}
          <Button variant="ghost" size="icon" className="size-8" onClick={onClose} aria-label="Close details (Esc)">
            <X className="size-4" aria-hidden />
          </Button>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <ReadinessBadge readiness={mergeReadiness(pr)} />
          <ReviewStatus decision={pr.reviewDecision} approvals={pr.approvals} />
          <CIStatus status={pr.ciStatus} />
          <span className="text-xs tabular-nums"><span className="text-success">+{pr.additions}</span> <span className="text-failure">−{pr.deletions}</span></span>
          {simulated ? <span className="rounded border px-1.5 text-xs text-muted-foreground">Simulated actions</span> : null}
        </div>
        <ActionBar detail={detail} viewer={viewer} run={run} pending={mutation.isPending} simulated={simulated} />
      </header>
      <Tabs value={tab} onValueChange={setTab} className="flex min-h-0 flex-1 flex-col gap-0">
        <TabsList className="mx-3 mt-2 h-8 w-auto justify-start overflow-x-auto">
          <TabsTrigger value="overview" className="text-xs">Overview</TabsTrigger>
          <TabsTrigger value="conversation" className="text-xs">Conversation <span className="tabular-nums text-muted-foreground">{detail.reviews.length + detail.comments.length}</span></TabsTrigger>
          <TabsTrigger value="files" className="text-xs">Files <span className="tabular-nums text-muted-foreground">{pr.changedFiles}</span></TabsTrigger>
          <TabsTrigger value="commits" className="text-xs">Commits <span className="tabular-nums text-muted-foreground">{detail.commits.length}</span></TabsTrigger>
          <TabsTrigger value="checks" className="text-xs">Checks <span className="tabular-nums text-muted-foreground">{detail.checks.length}</span></TabsTrigger>
          <TabsTrigger value="timeline" className="text-xs">Timeline</TabsTrigger>
        </TabsList>
        <div className="min-h-0 flex-1 overflow-y-auto p-3">
          <TabsContent value="overview"><OverviewTab detail={detail} /></TabsContent>
          <TabsContent value="conversation"><ConversationTab detail={detail} viewer={viewer} run={run} pending={mutation.isPending} now={now} /></TabsContent>
          <TabsContent value="files">{tab === "files" ? <FilesTab prId={prId} /> : null}</TabsContent>
          <TabsContent value="commits"><CommitsTab detail={detail} now={now} /></TabsContent>
          <TabsContent value="checks"><ChecksTab detail={detail} /></TabsContent>
          <TabsContent value="timeline"><TimelineTab detail={detail} now={now} /></TabsContent>
        </div>
      </Tabs>
    </>
  );
}

const noopSubscribe = () => () => {};

/** Resizable side panel for the PR named in `?pr=`; the dashboard stays in place behind it. */
export function DetailPanel() {
  const { prId, setPr } = usePrParam();
  const [width, setWidth] = useLocalStorage(PREF_KEYS.detailWidth, DEFAULT_WIDTH);
  const panelRef = useRef<HTMLElement>(null);
  const opener = useRef<HTMLElement | null>(null);
  const close = useCallback(() => setPr(null), [setPr]);
  // Return focus to whatever opened the panel once the URL change has committed (focusing earlier loses
  // the race with the navigation), if that element is still on the page.
  const lastPr = useRef<string | null>(null);
  useEffect(() => {
    if (prId) {
      lastPr.current = prId;
      return;
    }
    const el = opener.current;
    const id = lastPr.current;
    opener.current = lastPr.current = null;
    // Rows can re-render on navigation; fall back to the open button for the same PR.
    const target = el?.isConnected ? el : id ? document.querySelector<HTMLElement>(`[data-open-pr="${CSS.escape(id)}"]`) : null;
    target?.focus();
  }, [prId]);
  // Client-only: width depends on the viewport and localStorage, and detail data loads in the browser anyway.
  const isClient = useSyncExternalStore(noopSubscribe, () => true, () => false);

  useEffect(() => {
    if (!prId) return;
    const onKey = (e: KeyboardEvent) => {
      // Radix dialogs, popovers, selects and tooltips preventDefault the Escape they handle; text fields keep
      // Escape for themselves so drafts are never lost by closing the panel.
      if (e.key !== "Escape" || e.defaultPrevented) return;
      if ((e.target as HTMLElement | null)?.closest("input, textarea, select, [contenteditable=true]")) return;
      close();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [prId, close]);

  useEffect(() => {
    if (!prId || !isClient) return;
    const active = document.activeElement as HTMLElement | null;
    if (active && !panelRef.current?.contains(active) && active !== document.body) opener.current = active;
    panelRef.current?.focus();
  }, [prId, isClient]);

  // Desktop: reserve the panel's width so nothing focusable sits hidden underneath it (non-modal panel).
  // Mobile: the panel covers the screen, so the rest of the app is made inert (modal behaviour).
  const panelWidth = clamp(width);
  useEffect(() => {
    if (!prId || !isClient) return;
    const root = document.documentElement;
    const shell = document.getElementById("app-shell");
    const mobile = window.matchMedia("(max-width: 767px)");
    const apply = () => {
      root.style.setProperty("--pr-panel-width", `${panelWidth}px`);
      if (shell) shell.inert = mobile.matches;
    };
    apply();
    mobile.addEventListener("change", apply);
    return () => {
      mobile.removeEventListener("change", apply);
      root.style.removeProperty("--pr-panel-width");
      if (shell) shell.inert = false;
    };
  }, [prId, isClient, panelWidth]);

  // Re-clamp when the window shrinks.
  useEffect(() => {
    const onResize = () => setWidth(clamp(width));
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, [width, setWidth]);

  if (!prId || !isClient) return null;
  // Portalled out of the app shell so the shell can be made inert on mobile without hiding the panel.
  return createPortal(
    <aside
      ref={panelRef}
      tabIndex={-1}
      aria-labelledby="pr-detail-title"
      className="fixed inset-y-0 right-0 z-40 flex w-full flex-col border-l bg-background shadow-xl outline-none md:w-[var(--panel-width)]"
      style={{ "--panel-width": `${panelWidth}px` } as React.CSSProperties}
    >
      <ResizeHandle width={panelWidth} onResize={setWidth} />
      <PanelBody key={prId} prId={prId} onClose={close} />
    </aside>,
    document.body,
  );
}
