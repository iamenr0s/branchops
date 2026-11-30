"use client";

import { CircleCheck, CircleX, GitMerge, ListChecks } from "lucide-react";
import { LabelChip } from "@/components/shared/label-chip";
import { Markdown } from "@/components/shared/markdown";
import { UserAvatar } from "@/components/shared/user-avatar";
import { MERGE_METHOD_LABEL, mergeBlockers } from "@/lib/pr/eligibility";
import type { PullRequestDetail } from "@/types/pr-detail";

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex flex-col gap-1">
      <dt className="text-xs font-medium text-muted-foreground">{label}</dt>
      <dd className="flex flex-wrap items-center gap-1.5 text-sm">{children}</dd>
    </div>
  );
}

const none = <span className="text-muted-foreground">None</span>;

export function OverviewTab({ detail }: { detail: PullRequestDetail }) {
  const { pr } = detail;
  const blockers = mergeBlockers(detail);
  const required = detail.checks.filter((c) => c.required);
  return (
    <div className="flex flex-col gap-4">
      <section aria-label="Merge requirements" className="rounded-md border p-3">
        <h3 className="mb-2 flex items-center gap-1.5 text-xs font-semibold"><ListChecks className="size-3.5" aria-hidden />Merge requirements</h3>
        {pr.state !== "OPEN" ? (
          <p className="text-sm text-muted-foreground">This pull request is {pr.state.toLowerCase()}.</p>
        ) : (
          <ul className="flex flex-col gap-1 text-sm">
            {blockers.length === 0 ? (
              <li className="flex items-center gap-1.5"><CircleCheck className="size-3.5 text-success" aria-hidden />All requirements met</li>
            ) : (
              blockers.map((b) => <li key={b} className="flex items-center gap-1.5"><CircleX className="size-3.5 text-failure" aria-hidden />{b}</li>)
            )}
            {detail.requiredApprovals > 0 ? <li className="text-xs text-muted-foreground">Required approvals: {detail.requiredApprovals} (has {pr.approvals})</li> : null}
            {required.length > 0 ? <li className="text-xs text-muted-foreground">Required checks: {required.map((c) => c.name).join(", ")}</li> : null}
            {detail.requireConversationResolution ? <li className="text-xs text-muted-foreground">Conversations must be resolved</li> : null}
            {detail.requireUpToDate ? <li className="text-xs text-muted-foreground">Branch must be up to date</li> : null}
            {detail.mergeQueueEnabled ? <li className="text-xs text-pending">Base branch uses a merge queue</li> : null}
            <li className="flex items-center gap-1.5 text-xs text-muted-foreground">
              <GitMerge className="size-3.5" aria-hidden />
              {detail.allowedMergeMethods.length ? detail.allowedMergeMethods.map((m) => MERGE_METHOD_LABEL[m]).join(" · ") : "No merge methods enabled"}
            </li>
          </ul>
        )}
      </section>

      <dl className="grid grid-cols-2 gap-3">
        <Field label="Author"><UserAvatar user={pr.author} />{pr.author.login}</Field>
        <Field label="Your permission"><span className="capitalize">{detail.viewerPermission.toLowerCase()}</span></Field>
        <Field label="Requested reviewers">{pr.requestedReviewers.length ? pr.requestedReviewers.join(", ") : none}</Field>
        <Field label="Assignees">{pr.assignees.length ? pr.assignees.join(", ") : none}</Field>
        <Field label="Labels">{pr.labels.length ? pr.labels.map((l) => <LabelChip key={l.name} label={l} />) : none}</Field>
        <Field label="Branches"><code className="font-mono text-xs">{pr.headRef} → {pr.baseRef}</code></Field>
      </dl>

      <section aria-label="Description">
        <h3 className="mb-2 text-xs font-semibold">Description</h3>
        <Markdown>{detail.body}</Markdown>
      </section>
    </div>
  );
}
