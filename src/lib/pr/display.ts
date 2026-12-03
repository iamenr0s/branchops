// Display metadata for statuses. Tones map to the status colour tokens (CLAUDE.md rule 9).
import type { CIStatus, MergeReadiness, ReviewDecision } from "@/types/pr";

export type Tone = "success" | "failure" | "pending" | "draft" | "neutral";

export const CI_DISPLAY: Record<CIStatus, { label: string; tone: Tone }> = {
  SUCCESS: { label: "Passing", tone: "success" },
  FAILURE: { label: "Failing", tone: "failure" },
  PENDING: { label: "Running", tone: "pending" },
  NONE: { label: "No checks", tone: "neutral" },
};

export const REVIEW_DISPLAY: Record<ReviewDecision, { label: string; tone: Tone }> = {
  APPROVED: { label: "Approved", tone: "success" },
  CHANGES_REQUESTED: { label: "Changes requested", tone: "failure" },
  REVIEW_REQUIRED: { label: "Review required", tone: "pending" },
  NONE: { label: "No review", tone: "neutral" },
};

export const READINESS_DISPLAY: Record<MergeReadiness, { label: string; tone: Tone }> = {
  READY: { label: "Ready", tone: "success" },
  // Amber, not red: blocked means action is needed (reviews, checks); red is kept for things that are broken.
  BLOCKED: { label: "Blocked", tone: "pending" },
  PENDING: { label: "Pending", tone: "pending" },
  DRAFT: { label: "Draft", tone: "draft" },
  CLOSED: { label: "Closed", tone: "neutral" },
};

/** Sort order: most actionable / worst first. */
export const CI_ORDER: CIStatus[] = ["FAILURE", "PENDING", "SUCCESS", "NONE"];
export const REVIEW_ORDER: ReviewDecision[] = ["CHANGES_REQUESTED", "REVIEW_REQUIRED", "APPROVED", "NONE"];
export const READINESS_ORDER: MergeReadiness[] = ["READY", "PENDING", "BLOCKED", "DRAFT", "CLOSED"];
