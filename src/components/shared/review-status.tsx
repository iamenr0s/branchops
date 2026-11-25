import { CircleDashed, Eye, FileDiff, ThumbsUp } from "lucide-react";
import { StatusPill } from "@/components/shared/status-pill";
import { REVIEW_DISPLAY } from "@/lib/pr/display";
import type { ReviewDecision } from "@/types/pr";

const ICONS = { APPROVED: ThumbsUp, CHANGES_REQUESTED: FileDiff, REVIEW_REQUIRED: Eye, NONE: CircleDashed } as const;

export function ReviewStatus({ decision, approvals }: { decision: ReviewDecision; approvals: number }) {
  const d = REVIEW_DISPLAY[decision];
  const label = decision === "APPROVED" && approvals > 1 ? `${d.label} (${approvals})` : d.label;
  return <StatusPill tone={d.tone} icon={ICONS[decision]} label={label} />;
}
