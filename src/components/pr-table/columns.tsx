"use client";

import { createColumnHelper, type Row } from "@tanstack/react-table";
import { GitPullRequestDraft, MessageSquare, TriangleAlert } from "lucide-react";
import { OpenPrButton } from "@/components/pr-table/open-pr-button";
import { RowActions } from "@/components/pr-table/row-actions";
import type { PrFeatures } from "@/components/pr-table/table-features";
import { CIStatus } from "@/components/shared/ci-status";
import { LabelChip } from "@/components/shared/label-chip";
import { ReadinessBadge } from "@/components/shared/readiness-badge";
import { RelativeTime } from "@/components/shared/relative-time";
import { ReviewStatus } from "@/components/shared/review-status";
import { UserAvatar } from "@/components/shared/user-avatar";
import { Checkbox } from "@/components/ui/checkbox";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { CI_ORDER, READINESS_ORDER, REVIEW_ORDER, CI_DISPLAY, REVIEW_DISPLAY, READINESS_DISPLAY } from "@/lib/pr/display";
import { mergeReadiness } from "@/lib/pr/status";
import { CATEGORY_LABEL, CATEGORY_ORDER, type Category, type PriorityScore } from "@/lib/scoring/score";
import type { FilterState } from "@/lib/validation/filters";
import type { PullRequest } from "@/types/pr";

const byOrder = <T,>(order: T[]) => (a: Row<PrFeatures, PullRequest>, b: Row<PrFeatures, PullRequest>, id: string) =>
  order.indexOf(a.getValue<T>(id)) - order.indexOf(b.getValue<T>(id));

export const COLUMN_LABELS: Record<string, string> = {
  repo: "Repository",
  org: "Organisation",
  priority: "Priority",
  title: "Pull request",
  author: "Author",
  branches: "Branches",
  review: "Review",
  ci: "CI/CD",
  readiness: "Merge readiness",
  category: "Category",
  conflicts: "Conflicts",
  conversations: "Conversations",
  changes: "Changes",
  labels: "Labels",
  created: "Created",
  updated: "Last activity",
};

/** Human-readable group header value per groupable column. */
export const GROUP_VALUE_LABEL: Record<string, (v: unknown) => string> = {
  review: (v) => REVIEW_DISPLAY[v as PullRequest["reviewDecision"]].label,
  ci: (v) => CI_DISPLAY[v as PullRequest["ciStatus"]].label,
  readiness: (v) => READINESS_DISPLAY[v as ReturnType<typeof mergeReadiness>].label,
  category: (v) => CATEGORY_LABEL[v as Category],
};

/** Per-PR prioritisation computed once per data refresh (see src/lib/scoring). */
export type PrScores = Map<string, PriorityScore & { category: Category }>;

function PriorityCell({ score }: { score: PriorityScore | undefined }) {
  if (!score) return null;
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <button type="button" className="rounded px-1 font-mono text-xs tabular-nums outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring" aria-label={`Priority ${score.score}, show breakdown`}>
          {score.score}
        </button>
      </TooltipTrigger>
      <TooltipContent side="right" className="text-xs">
        <p className="mb-1 font-medium">Priority {score.score}</p>
        {score.parts.length === 0 ? <p>No factors apply</p> : null}
        <ul>
          {score.parts.map((p) => (
            <li key={p.label} className="flex justify-between gap-4">
              <span>{p.label}</span>
              <span className="tabular-nums">{p.points > 0 ? `+${p.points}` : p.points}</span>
            </li>
          ))}
        </ul>
        {score.multiplier !== 1 ? <p className="mt-1 border-t pt-1">× {score.multiplier} repository importance</p> : null}
      </TooltipContent>
    </Tooltip>
  );
}

const helper = createColumnHelper<PrFeatures, PullRequest>();

export function buildColumns(now: Date, onPatchFilters: (p: Partial<FilterState>) => void, scores: PrScores) {
  return helper.columns([
    helper.display({
      id: "select",
      header: ({ table }) => (
        <Checkbox
          checked={table.getIsAllPageRowsSelected() || (table.getIsSomePageRowsSelected() && "indeterminate")}
          onCheckedChange={(v) => table.toggleAllPageRowsSelected(!!v)}
          aria-label="Select all on this page"
        />
      ),
      cell: ({ row }) => (
        <Checkbox checked={row.getIsSelected()} onCheckedChange={(v) => row.toggleSelected(!!v)} aria-label={`Select ${row.original.id}`} />
      ),
      enableSorting: false,
      enableHiding: false,
      enableGrouping: false,
    }),
    helper.accessor((pr) => pr.repoFullName, {
      id: "repo",
      header: "Repository",
      cell: ({ row }) => (
        <span className="whitespace-nowrap">
          <span className="text-muted-foreground">{row.original.owner}/</span>
          {row.original.repo}
        </span>
      ),
    }),
    helper.accessor((pr) => pr.owner, { id: "org", header: "Organisation" }),
    helper.accessor((pr) => pr.title, {
      id: "title",
      header: "Pull request",
      enableGrouping: false,
      cell: ({ row }) => {
        const pr = row.original;
        return (
          <div className="flex min-w-64 items-center gap-1.5">
            {pr.isDraft ? <GitPullRequestDraft className="size-3.5 shrink-0 text-draft" aria-label="Draft" /> : null}
            <span className="shrink-0 text-muted-foreground tabular-nums">#{pr.number}</span>
            <OpenPrButton pr={pr} />
          </div>
        );
      },
    }),
    helper.accessor((pr) => scores.get(pr.id)?.score ?? 0, {
      id: "priority",
      header: "Priority",
      enableGrouping: false,
      sortDescFirst: true,
      cell: ({ row }) => <PriorityCell score={scores.get(row.original.id)} />,
    }),
    helper.accessor((pr) => pr.author.login, {
      id: "author",
      header: "Author",
      cell: ({ row }) => (
        <span className="flex items-center gap-1.5 whitespace-nowrap">
          <UserAvatar user={row.original.author} />
          {row.original.author.login}
        </span>
      ),
    }),
    helper.accessor((pr) => pr.headRef, {
      id: "branches",
      header: "Branches",
      enableGrouping: false,
      cell: ({ row }) => (
        <span className="flex max-w-56 items-center gap-1 font-mono text-xs" title={`${row.original.headRef} → ${row.original.baseRef}`}>
          <span className="truncate">{row.original.headRef}</span>
          <span className="text-muted-foreground">→</span>
          <span className="shrink-0">{row.original.baseRef}</span>
        </span>
      ),
    }),
    helper.accessor((pr) => pr.reviewDecision, {
      id: "review",
      header: "Review",
      sortFn: byOrder(REVIEW_ORDER),
      cell: ({ row }) => <ReviewStatus decision={row.original.reviewDecision} approvals={row.original.approvals} />,
    }),
    helper.accessor((pr) => pr.ciStatus, {
      id: "ci",
      header: "CI/CD",
      sortFn: byOrder(CI_ORDER),
      cell: ({ row }) => <CIStatus status={row.original.ciStatus} />,
    }),
    helper.accessor((pr) => mergeReadiness(pr), {
      id: "readiness",
      header: "Merge readiness",
      sortFn: byOrder(READINESS_ORDER),
      cell: ({ getValue }) => <ReadinessBadge readiness={getValue<ReturnType<typeof mergeReadiness>>()} />,
    }),
    helper.accessor((pr) => scores.get(pr.id)?.category ?? "waiting", {
      id: "category",
      header: "Category",
      sortFn: byOrder(CATEGORY_ORDER),
      cell: ({ getValue }) => <span className="text-xs whitespace-nowrap">{CATEGORY_LABEL[getValue<Category>()]}</span>,
    }),
    helper.accessor((pr) => (pr.mergeable === "CONFLICTING" ? 1 : 0), {
      id: "conflicts",
      header: "Conflicts",
      enableGrouping: false,
      cell: ({ row }) =>
        row.original.mergeable === "CONFLICTING" ? (
          <span className="inline-flex items-center gap-1 text-xs text-failure"><TriangleAlert className="size-3.5" aria-hidden />Conflicts</span>
        ) : row.original.mergeable === "UNKNOWN" && row.original.state === "OPEN" ? (
          <span className="text-xs text-pending">Checking…</span>
        ) : (
          <span className="text-xs text-muted-foreground">None</span>
        ),
    }),
    helper.accessor((pr) => pr.unresolvedThreads, {
      id: "conversations",
      header: "Conversations",
      enableGrouping: false,
      cell: ({ getValue }) => {
        const n = getValue<number>();
        return (
          <span className={n > 0 ? "inline-flex items-center gap-1 text-xs text-pending" : "inline-flex items-center gap-1 text-xs text-muted-foreground"}>
            <MessageSquare className="size-3.5" aria-hidden />
            {n}<span className="sr-only"> unresolved</span>
          </span>
        );
      },
    }),
    helper.accessor((pr) => pr.additions + pr.deletions, {
      id: "changes",
      header: "Changes",
      enableGrouping: false,
      cell: ({ row }) => (
        <span className="font-mono text-xs whitespace-nowrap tabular-nums">
          <span className="text-success">+{row.original.additions}</span> <span className="text-failure">−{row.original.deletions}</span>
        </span>
      ),
    }),
    helper.accessor((pr) => pr.labels.map((l) => l.name).join(", "), {
      id: "labels",
      header: "Labels",
      enableSorting: false,
      enableGrouping: false,
      cell: ({ row }) => (
        <div className="flex items-center gap-1" title={row.original.labels.map((l) => l.name).join(", ")}>
          {row.original.labels.slice(0, 2).map((l) => <LabelChip key={l.name} label={l} />)}
          {row.original.labels.length > 2 ? <span className="text-xs text-muted-foreground">+{row.original.labels.length - 2}</span> : null}
        </div>
      ),
    }),
    helper.accessor((pr) => pr.createdAt, {
      id: "created",
      header: "Created",
      enableGrouping: false,
      cell: ({ row }) => <RelativeTime iso={row.original.createdAt} now={now} />,
    }),
    helper.accessor((pr) => pr.updatedAt, {
      id: "updated",
      header: "Last activity",
      enableGrouping: false,
      cell: ({ row }) => <RelativeTime iso={row.original.updatedAt} now={now} />,
    }),
    helper.display({
      id: "actions",
      header: () => <span className="sr-only">Quick actions</span>,
      enableSorting: false,
      enableHiding: false,
      enableGrouping: false,
      cell: ({ row }) => <RowActions pr={row.original} onPatchFilters={onPatchFilters} />,
    }),
  ]);
}
