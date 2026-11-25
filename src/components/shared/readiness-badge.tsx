import { CircleCheckBig, CircleSlash, Clock, PencilLine, Archive } from "lucide-react";
import { StatusPill } from "@/components/shared/status-pill";
import { READINESS_DISPLAY } from "@/lib/pr/display";
import type { MergeReadiness } from "@/types/pr";

const ICONS = { READY: CircleCheckBig, BLOCKED: CircleSlash, PENDING: Clock, DRAFT: PencilLine, CLOSED: Archive } as const;

export function ReadinessBadge({ readiness }: { readiness: MergeReadiness }) {
  const d = READINESS_DISPLAY[readiness];
  return <StatusPill tone={d.tone} icon={ICONS[readiness]} label={d.label} />;
}
