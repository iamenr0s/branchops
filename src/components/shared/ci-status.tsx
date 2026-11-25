import { CircleCheck, CircleDashed, CircleDot, CircleX } from "lucide-react";
import { StatusPill } from "@/components/shared/status-pill";
import { CI_DISPLAY } from "@/lib/pr/display";
import type { CIStatus as CIStatusValue } from "@/types/pr";

const ICONS = { SUCCESS: CircleCheck, FAILURE: CircleX, PENDING: CircleDot, NONE: CircleDashed } as const;

export function CIStatus({ status }: { status: CIStatusValue }) {
  const d = CI_DISPLAY[status];
  return <StatusPill tone={d.tone} icon={ICONS[status]} label={d.label} />;
}
