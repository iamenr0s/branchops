// Pure, framework-free PR status logic shared by demo simulation, UI and (Phase 3) eligibility checks.
import type {
  CIStatus,
  Mergeable,
  MergeReadiness,
  MergeStateStatus,
  PRState,
  PullRequest,
  Repository,
  ReviewDecision,
} from "@/types/pr";

export const DEFAULT_STALE_DAYS = 14;
const DAY_MS = 86_400_000;

const DEPENDENCY_BOTS = new Set(["dependabot[bot]", "renovate[bot]", "dependabot", "renovate"]);

export function isDependencyBot(login: string): boolean {
  return DEPENDENCY_BOTS.has(login.toLowerCase());
}

/** Inputs that decide whether GitHub would allow a merge. */
export interface MergeInputs {
  state: PRState;
  isDraft: boolean;
  mergeable: Mergeable;
  ciStatus: CIStatus;
  reviewDecision: ReviewDecision;
  approvals: number;
  unresolvedThreads: number;
  isBehind: boolean;
}

export type BlockerCode =
  | "NOT_OPEN"
  | "DRAFT"
  | "CONFLICT"
  | "MERGEABILITY_UNKNOWN"
  | "CHECKS_FAILING"
  | "CHECKS_PENDING"
  | "CHANGES_REQUESTED"
  | "APPROVALS_MISSING"
  | "UNRESOLVED_CONVERSATIONS"
  | "BEHIND_BASE";

export interface Blocker {
  code: BlockerCode;
  message: string;
}

type ProtectionRules = Pick<
  Repository,
  "requiredApprovals" | "requiredChecks" | "requireConversationResolution" | "requireUpToDate"
>;

/** Everything that stops a merge under the repository's protection rules, in display order. */
export function computeBlockers(pr: MergeInputs, rules: ProtectionRules): Blocker[] {
  if (pr.state !== "OPEN") return [{ code: "NOT_OPEN", message: `Pull request is ${pr.state.toLowerCase()}` }];
  const blockers: Blocker[] = [];
  if (pr.isDraft) blockers.push({ code: "DRAFT", message: "Pull request is a draft" });
  if (pr.mergeable === "CONFLICTING") blockers.push({ code: "CONFLICT", message: "Merge conflicts with the base branch" });
  if (pr.mergeable === "UNKNOWN")
    blockers.push({ code: "MERGEABILITY_UNKNOWN", message: "GitHub is still computing mergeability" });
  const checksRequired = rules.requiredChecks.length > 0;
  if (checksRequired && pr.ciStatus === "FAILURE")
    blockers.push({ code: "CHECKS_FAILING", message: "Required status checks are failing" });
  if (checksRequired && pr.ciStatus === "PENDING")
    blockers.push({ code: "CHECKS_PENDING", message: "Required status checks are still running" });
  if (pr.reviewDecision === "CHANGES_REQUESTED")
    blockers.push({ code: "CHANGES_REQUESTED", message: "A reviewer has requested changes" });
  else if (pr.approvals < rules.requiredApprovals)
    blockers.push({
      code: "APPROVALS_MISSING",
      message: `${rules.requiredApprovals - pr.approvals} more approving review(s) required`,
    });
  if (rules.requireConversationResolution && pr.unresolvedThreads > 0)
    blockers.push({ code: "UNRESOLVED_CONVERSATIONS", message: `${pr.unresolvedThreads} unresolved conversation(s)` });
  if (rules.requireUpToDate && pr.isBehind)
    blockers.push({ code: "BEHIND_BASE", message: "Branch must be up to date with the base branch" });
  return blockers;
}

/** Simulates GitHub's `mergeStateStatus` (used by demo mode; live mode reads it from GitHub). */
export function simulateMergeStateStatus(pr: MergeInputs, rules: ProtectionRules): MergeStateStatus {
  if (pr.isDraft) return "DRAFT";
  if (pr.mergeable === "CONFLICTING") return "DIRTY";
  if (pr.mergeable === "UNKNOWN") return "UNKNOWN";
  const codes = new Set(computeBlockers(pr, rules).map((b) => b.code));
  if (codes.has("BEHIND_BASE") && codes.size === 1) return "BEHIND";
  if (codes.size > 0) return "BLOCKED";
  if (pr.ciStatus === "FAILURE") return "UNSTABLE"; // failing checks that are not required
  return "CLEAN";
}

/** Review decision as GitHub computes it from submitted reviews. */
export function deriveReviewDecision(approvals: number, changesRequested: boolean, requiredApprovals: number): ReviewDecision {
  if (changesRequested) return "CHANGES_REQUESTED";
  if (requiredApprovals === 0) return approvals > 0 ? "APPROVED" : "NONE";
  return approvals >= requiredApprovals ? "APPROVED" : "REVIEW_REQUIRED";
}

/** User-facing readiness from the PR's own fields (works for both data sources). */
export function mergeReadiness(pr: Pick<PullRequest, "state" | "isDraft" | "mergeStateStatus" | "ciStatus" | "reviewDecision" | "mergeable">): MergeReadiness {
  if (pr.state !== "OPEN") return "CLOSED";
  if (pr.isDraft || pr.mergeStateStatus === "DRAFT") return "DRAFT";
  switch (pr.mergeStateStatus) {
    case "CLEAN":
    case "HAS_HOOKS":
    case "UNSTABLE":
      return "READY";
    case "UNKNOWN":
      return "PENDING";
    case "BLOCKED":
      // Blocked only because required checks are still running: show as pending, not blocked.
      return pr.ciStatus === "PENDING" &&
        pr.mergeable === "MERGEABLE" &&
        (pr.reviewDecision === "APPROVED" || pr.reviewDecision === "NONE")
        ? "PENDING"
        : "BLOCKED";
    default:
      return "BLOCKED";
  }
}

export function ageInDays(iso: string, now: Date): number {
  return Math.floor((now.getTime() - new Date(iso).getTime()) / DAY_MS);
}

export function isStale(pr: Pick<PullRequest, "state" | "updatedAt">, now: Date, staleDays = DEFAULT_STALE_DAYS): boolean {
  return pr.state === "OPEN" && ageInDays(pr.updatedAt, now) >= staleDays;
}
