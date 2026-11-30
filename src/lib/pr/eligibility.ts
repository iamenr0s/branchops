// Pure, framework-free: decides whether the viewer may perform an action on a PR, and why not.
// Used to disable UI controls with an explanation, to revalidate on the server immediately before
// executing (against freshly fetched state), and by demo mode to simulate GitHub's rules.
import { computeBlockers } from "@/lib/pr/status";
import type { CIStatus, MergeMethod, MergeStateStatus } from "@/types/pr";
import type { PullRequestAction, PullRequestDetail, RepoPermission } from "@/types/pr-detail";

export type Eligibility = { allowed: true } | { allowed: false; reason: string };

const ALLOWED: Eligibility = { allowed: true };
const deny = (reason: string): Eligibility => ({ allowed: false, reason });

const RANK: Record<RepoPermission, number> = { NONE: 0, READ: 1, TRIAGE: 2, WRITE: 3, MAINTAIN: 4, ADMIN: 5 };
const atLeast = (have: RepoPermission, need: RepoPermission) => RANK[have] >= RANK[need];

export const MERGE_METHOD_LABEL: Record<MergeMethod, string> = { MERGE: "Create a merge commit", SQUASH: "Squash and merge", REBASE: "Rebase and merge" };

/** GitHub states in which a merge is accepted (`UNSTABLE` = only non-required checks failing). */
const MERGEABLE_STATES = new Set<MergeStateStatus>(["CLEAN", "HAS_HOOKS", "UNSTABLE"]);

const STATE_REASON: Partial<Record<MergeStateStatus, string>> = {
  BEHIND: "Branch must be updated with the base branch first",
  BLOCKED: "Branch protection requirements are not met",
  DIRTY: "Merge conflicts with the base branch",
  DRAFT: "Pull request is a draft",
  UNKNOWN: "GitHub is still computing mergeability",
};

/** Merge blockers in display order, combining branch-protection inputs with GitHub's own merge state. */
export function mergeBlockers(d: PullRequestDetail): string[] {
  const rules = {
    requiredApprovals: d.requiredApprovals,
    requiredChecks: d.checks.filter((c) => c.required).map((c) => c.name),
    requireConversationResolution: d.requireConversationResolution,
    requireUpToDate: d.requireUpToDate,
  };
  // The PR-wide rollup is FAILURE when *any* check fails; only required checks block a merge.
  const required = d.checks.filter((c) => c.required);
  const requiredCi: CIStatus = required.some((c) => c.state === "FAILURE") ? "FAILURE" : required.some((c) => c.state === "PENDING") ? "PENDING" : "SUCCESS";
  const reasons = computeBlockers({ ...d.pr, ciStatus: required.length ? requiredCi : d.pr.ciStatus }, rules).map((b) => b.message);
  // Live data may not expose every rule; GitHub's mergeStateStatus is authoritative.
  if (d.pr.state === "OPEN" && !MERGEABLE_STATES.has(d.pr.mergeStateStatus) && reasons.length === 0)
    reasons.push(STATE_REASON[d.pr.mergeStateStatus] ?? "GitHub does not allow merging yet");
  return reasons;
}

export function checkAction(d: PullRequestDetail, viewer: string, action: PullRequestAction): Eligibility {
  const { pr } = d;
  const perm = d.viewerPermission;
  const isAuthor = pr.author.login.toLowerCase() === viewer.toLowerCase();
  const open = pr.state === "OPEN";
  if (perm === "NONE") return deny("You do not have access to this repository");

  switch (action.type) {
    case "review": {
      if (!open) return deny("Only open pull requests can be reviewed");
      if (isAuthor && action.event !== "COMMENT") return deny("You cannot approve or request changes on your own pull request");
      if (action.event !== "APPROVE" && !action.body.trim()) return deny("A comment is required");
      return ALLOWED;
    }
    case "comment":
      return action.body.trim() ? ALLOWED : deny("A comment is required");
    case "requestReviewers": {
      if (!open) return deny("Reviewers can only be requested on open pull requests");
      if (!atLeast(perm, "TRIAGE")) return deny("Requesting reviewers needs triage access or higher");
      if (action.reviewers.length === 0) return deny("Choose at least one reviewer");
      if (action.reviewers.some((r) => r.toLowerCase() === pr.author.login.toLowerCase())) return deny("The author cannot be requested as a reviewer");
      return ALLOWED;
    }
    case "setAssignees":
      if (!atLeast(perm, "TRIAGE")) return deny("Assigning users needs triage access or higher");
      if (action.add.length > 10) return deny("At most 10 assignees can be added at once");
      return action.add.length + action.remove.length > 0 ? ALLOWED : deny("Nothing to change");
    case "setLabels": {
      if (!atLeast(perm, "TRIAGE")) return deny("Changing labels needs triage access or higher");
      // GitHub does not document whether unknown names create labels, so only existing labels can be added.
      const known = new Set(d.availableLabels.map((l) => l.name));
      const unknown = action.add.find((n) => !known.has(n));
      if (unknown) return deny(`Label "${unknown}" does not exist in this repository`);
      const current = new Set(pr.labels.map((l) => l.name));
      const absent = action.remove.find((n) => !current.has(n) && !known.has(n));
      if (absent) return deny(`Label "${absent}" is not on this pull request`);
      return action.add.length + action.remove.length > 0 ? ALLOWED : deny("Nothing to change");
    }
    case "convertToDraft":
      if (!open) return deny("Only open pull requests can be converted to draft");
      if (pr.isDraft) return deny("Already a draft");
      if (!isAuthor && !atLeast(perm, "WRITE")) return deny("Only the author or users with write access can convert to draft");
      return ALLOWED;
    case "markReady":
      if (!open) return deny("Only open pull requests can be marked ready");
      if (!pr.isDraft) return deny("Already ready for review");
      if (!isAuthor && !atLeast(perm, "WRITE")) return deny("Only the author or users with write access can mark it ready");
      return ALLOWED;
    case "updateBranch":
      if (!open) return deny("Only open pull requests can be updated");
      if (!atLeast(perm, "WRITE")) return deny("Updating the branch needs write access");
      if (pr.mergeable === "CONFLICTING") return deny("Conflicts must be resolved locally before updating");
      // Live: GitHub says whether the head can be updated; demo: simulated `isBehind`.
      if (d.viewerCanUpdateBranch === false) return deny("Branch is already up to date or cannot be updated by you");
      if (d.viewerCanUpdateBranch === null && !pr.isBehind && pr.mergeStateStatus !== "BEHIND") return deny("Branch is already up to date with the base branch");
      return ALLOWED;
    case "merge": {
      if (!open) return deny("Only open pull requests can be merged");
      if (!atLeast(perm, "WRITE")) return deny("Merging needs write access");
      if (d.mergeQueueEnabled) return deny("The base branch uses a merge queue; add it to the queue on GitHub");
      if (!d.allowedMergeMethods.includes(action.method)) return deny(`${MERGE_METHOD_LABEL[action.method]} is disabled for this repository`);
      const blockers = mergeBlockers(d);
      return blockers.length ? deny(blockers[0]!) : ALLOWED;
    }
    case "close":
      if (!open) return deny("Pull request is already closed");
      return isAuthor || atLeast(perm, "TRIAGE") ? ALLOWED : deny("Closing needs triage access or higher");
    case "reopen":
      if (pr.state === "MERGED") return deny("Merged pull requests cannot be reopened");
      if (open) return deny("Pull request is already open");
      return isAuthor || atLeast(perm, "TRIAGE") ? ALLOWED : deny("Reopening needs triage access or higher");
  }
}
