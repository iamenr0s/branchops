"use client";

import { GitBranchPlus, GitMerge, GitPullRequestClosed, GitPullRequestDraft, RotateCcw, Send, Tags, UserPlus, Users } from "lucide-react";
import { useState } from "react";
import { ActionButton } from "@/components/pr-detail/action-button";
import { Picker } from "@/components/pr-detail/picker";
import { ReviewDialog } from "@/components/pr-detail/review-dialog";
import { LabelChip } from "@/components/shared/label-chip";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter,
  AlertDialogHeader, AlertDialogTitle, AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { checkAction, MERGE_METHOD_LABEL } from "@/lib/pr/eligibility";
import type { MergeMethod } from "@/types/pr";
import type { PullRequestAction, PullRequestDetail } from "@/types/pr-detail";

interface Props {
  detail: PullRequestDetail;
  viewer: string;
  run: (a: PullRequestAction) => Promise<unknown>;
  pending: boolean;
  simulated: boolean;
}

const SHORT_METHOD: Record<MergeMethod, string> = { MERGE: "Merge commit", SQUASH: "Squash", REBASE: "Rebase" };

function MergeControl({ detail, viewer, run, pending, simulated }: Props) {
  const methods = detail.allowedMergeMethods;
  const [method, setMethod] = useState<MergeMethod>(methods[0] ?? "MERGE");
  const verdict = methods.length
    ? checkAction(detail, viewer, { type: "merge", method })
    : ({ allowed: false, reason: "No merge methods are enabled for this repository" } as const);
  return (
    <div className="flex items-center gap-1">
      {methods.length > 1 ? (
        <Select value={method} onValueChange={(v) => setMethod(v as MergeMethod)}>
          <SelectTrigger size="sm" className="h-7 w-28 text-xs" aria-label="Merge method"><SelectValue /></SelectTrigger>
          <SelectContent>
            {methods.map((m) => <SelectItem key={m} value={m}>{SHORT_METHOD[m]}</SelectItem>)}
          </SelectContent>
        </Select>
      ) : null}
      <AlertDialog>
        <AlertDialogTrigger asChild>
          <ActionButton eligibility={verdict} pending={pending} variant="default">
            <GitMerge className="size-3.5" aria-hidden />{methods.length === 1 ? MERGE_METHOD_LABEL[method] : "Merge"}
          </ActionButton>
        </AlertDialogTrigger>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{MERGE_METHOD_LABEL[method]}?</AlertDialogTitle>
            <AlertDialogDescription>
              {detail.pr.repoFullName}#{detail.pr.number} into <code className="font-mono">{detail.pr.baseRef}</code>.
              Eligibility is checked again against GitHub immediately before merging; protection rules are never bypassed.
              {simulated ? " Simulated: nothing is sent to GitHub." : ""}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction onClick={() => void run({ type: "merge", method }).catch(() => undefined)}>Merge</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}

export function ActionBar(props: Props) {
  const { detail, viewer, run, pending, simulated } = props;
  const { pr } = detail;
  const can = (a: PullRequestAction) => checkAction(detail, viewer, a);
  const people = detail.assignableUsers.filter((u) => u !== pr.author.login);
  const draftAction: PullRequestAction = pr.isDraft ? { type: "markReady" } : { type: "convertToDraft" };
  // Opening the labels picker only needs the permission check: probe with a label that exists, since unknown names are refused.
  const labelProbe = detail.availableLabels[0]?.name;
  const canOpenLabels = labelProbe ? can({ type: "setLabels", add: [labelProbe], remove: [] }) : ({ allowed: false, reason: "This repository has no labels" } as const);

  return (
    <div className="flex flex-wrap items-center gap-1.5" role="toolbar" aria-label="Pull request actions" aria-busy={pending || undefined}>
      <ReviewDialog detail={detail} viewer={viewer} run={run} pending={pending} simulated={simulated} />
      <Picker
        label="Reviewers"
        icon={Users}
        options={people.map((u) => ({ value: u, label: u }))}
        selected={pr.requestedReviewers}
        allowRemove={false}
        canOpen={can({ type: "requestReviewers", reviewers: ["x"] })}
        canApply={(add) => can({ type: "requestReviewers", reviewers: add })}
        onApply={(add) => run({ type: "requestReviewers", reviewers: add })}
        pending={pending}
      />
      <Picker
        label="Assignees"
        icon={UserPlus}
        options={detail.assignableUsers.map((u) => ({ value: u, label: u }))}
        selected={pr.assignees}
        canOpen={can({ type: "setAssignees", add: ["x"], remove: [] })}
        canApply={(add, remove) => can({ type: "setAssignees", add, remove })}
        onApply={(add, remove) => run({ type: "setAssignees", add, remove })}
        pending={pending}
      />
      <Picker
        label="Labels"
        icon={Tags}
        options={detail.availableLabels.map((l) => ({ value: l.name, label: <LabelChip label={l} /> }))}
        selected={pr.labels.map((l) => l.name)}
        canOpen={canOpenLabels}
        canApply={(add, remove) => can({ type: "setLabels", add, remove })}
        onApply={(add, remove) => run({ type: "setLabels", add, remove })}
        pending={pending}
      />
      <ActionButton eligibility={can(draftAction)} pending={pending} onClick={() => void run(draftAction).catch(() => undefined)}>
        {pr.isDraft ? <Send className="size-3.5" aria-hidden /> : <GitPullRequestDraft className="size-3.5" aria-hidden />}
        {pr.isDraft ? "Ready for review" : "Convert to draft"}
      </ActionButton>
      <ActionButton eligibility={can({ type: "updateBranch" })} pending={pending} onClick={() => void run({ type: "updateBranch" }).catch(() => undefined)}>
        <GitBranchPlus className="size-3.5" aria-hidden />Update branch
      </ActionButton>
      {pr.state === "OPEN" ? (
        <AlertDialog>
          <AlertDialogTrigger asChild>
            <ActionButton eligibility={can({ type: "close" })} pending={pending}>
              <GitPullRequestClosed className="size-3.5" aria-hidden />Close
            </ActionButton>
          </AlertDialogTrigger>
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>Close this pull request?</AlertDialogTitle>
              <AlertDialogDescription>
                {pr.repoFullName}#{pr.number} will be closed without merging. It can be reopened later.{simulated ? " Simulated: nothing is sent to GitHub." : ""}
              </AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel>Cancel</AlertDialogCancel>
              <AlertDialogAction onClick={() => void run({ type: "close" }).catch(() => undefined)}>Close pull request</AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      ) : (
        <ActionButton eligibility={can({ type: "reopen" })} pending={pending} onClick={() => void run({ type: "reopen" }).catch(() => undefined)}>
          <RotateCcw className="size-3.5" aria-hidden />Reopen
        </ActionButton>
      )}
      <MergeControl {...props} />
    </div>
  );
}
