import { RelativeTime } from "@/components/shared/relative-time";
import type { PullRequestDetail, TimelineKind } from "@/types/pr-detail";

const TEXT: Record<TimelineKind, (detail: string | null) => string> = {
  OPENED: () => "opened the pull request",
  COMMITTED: (d) => `pushed a commit${d ? `: ${d}` : ""}`,
  REVIEWED: (d) => (d ? d : "reviewed"),
  COMMENTED: () => "commented",
  REVIEW_REQUESTED: (d) => `requested a review from ${d ?? "someone"}`,
  ASSIGNED: (d) => `assigned ${d ?? "someone"}`,
  UNASSIGNED: (d) => `unassigned ${d ?? "someone"}`,
  LABELED: (d) => `added the label ${d ?? ""}`,
  UNLABELED: (d) => `removed the label ${d ?? ""}`,
  CONVERTED_TO_DRAFT: () => "converted it to a draft",
  READY_FOR_REVIEW: () => "marked it ready for review",
  BRANCH_UPDATED: (d) => `updated the branch with ${d ?? "the base branch"}`,
  MERGED: (d) => `merged the pull request${d ? ` (${d})` : ""}`,
  CLOSED: () => "closed the pull request",
  REOPENED: () => "reopened the pull request",
};

export function TimelineTab({ detail, now }: { detail: PullRequestDetail; now: Date }) {
  const events = [...detail.timeline].sort((a, b) => b.at.localeCompare(a.at));
  if (events.length === 0) return <p className="text-sm text-muted-foreground">No activity.</p>;
  return (
    <ol className="flex flex-col gap-1.5 border-l pl-3">
      {events.map((e) => (
        <li key={e.id} className="relative text-sm before:absolute before:top-2 before:-left-[17px] before:size-2 before:rounded-full before:bg-border">
          <span className="font-medium">{e.actor}</span> {TEXT[e.kind](e.detail)} <RelativeTime iso={e.at} now={now} />
        </li>
      ))}
    </ol>
  );
}
