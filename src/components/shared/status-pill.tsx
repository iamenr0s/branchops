import { cn } from "cn";
import type { LucideIcon } from "lucide-react";
import type { Tone } from "@/lib/pr/display";

const TONE_CLASS: Record<Tone, string> = {
  success: "text-success",
  failure: "text-failure",
  pending: "text-pending",
  draft: "text-draft",
  neutral: "text-muted-foreground",
};

export function StatusPill({ tone, icon: Icon, label, className }: { tone: Tone; icon: LucideIcon; label: string; className?: string }) {
  return (
    <span className={cn("inline-flex items-center gap-1 text-xs whitespace-nowrap", TONE_CLASS[tone], className)}>
      <Icon className="size-3.5 shrink-0" aria-hidden />
      <span className="text-foreground/90">{label}</span>
    </span>
  );
}
