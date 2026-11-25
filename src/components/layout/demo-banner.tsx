import { FlaskConical } from "lucide-react";

export function DemoBanner() {
  return (
    <div role="status" className="flex items-center gap-2 border-b bg-pending/10 px-4 py-1.5 text-xs">
      <FlaskConical className="size-3.5 text-pending" aria-hidden />
      <span>
        <strong className="font-medium">Demo mode.</strong> Data is generated and every action is simulated; nothing is sent to GitHub.
      </span>
    </div>
  );
}
