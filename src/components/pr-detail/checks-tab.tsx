import { CircleCheck, CircleDashed, CircleMinus, CircleX, ExternalLink, Loader } from "lucide-react";
import type { Check, CheckState, PullRequestDetail } from "@/types/pr-detail";

const STATE: Record<CheckState, { icon: typeof CircleCheck; tone: string; label: string }> = {
  SUCCESS: { icon: CircleCheck, tone: "text-success", label: "Passed" },
  FAILURE: { icon: CircleX, tone: "text-failure", label: "Failed" },
  PENDING: { icon: Loader, tone: "text-pending", label: "Pending" },
  NEUTRAL: { icon: CircleMinus, tone: "text-muted-foreground", label: "Neutral" },
  SKIPPED: { icon: CircleDashed, tone: "text-muted-foreground", label: "Skipped" },
};

function Row({ c }: { c: Check }) {
  const s = STATE[c.state];
  return (
    <li className="flex items-center gap-2 px-2 py-1.5 text-sm">
      <s.icon className={`size-4 ${s.tone}`} aria-hidden />
      <span className="sr-only">{s.label}:</span>
      <span className="font-medium">{c.name}</span>
      {c.required ? <span className="rounded border px-1 text-[0.65rem] text-muted-foreground">Required</span> : null}
      <span className="min-w-0 flex-1 truncate text-xs text-muted-foreground">{c.summary}</span>
      {c.url && /^https?:\/\//i.test(c.url) ? (
        <a href={c.url} target="_blank" rel="noopener noreferrer" className="flex items-center gap-1 text-xs text-primary underline-offset-2 hover:underline">
          Logs<ExternalLink className="size-3" aria-hidden />
        </a>
      ) : null}
    </li>
  );
}

export function ChecksTab({ detail }: { detail: PullRequestDetail }) {
  if (detail.checks.length === 0) return <p className="text-sm text-muted-foreground">No checks reported for the latest commit.</p>;
  const order: CheckState[] = ["FAILURE", "PENDING", "SUCCESS", "NEUTRAL", "SKIPPED"];
  const sorted = [...detail.checks].sort((a, b) => order.indexOf(a.state) - order.indexOf(b.state) || Number(b.required) - Number(a.required));
  return <ul className="divide-y rounded-md border">{sorted.map((c) => <Row key={c.name} c={c} />)}</ul>;
}
