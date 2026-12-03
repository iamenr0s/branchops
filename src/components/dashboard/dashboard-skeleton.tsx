import { Skeleton } from "@/components/ui/skeleton";

export function DashboardSkeleton() {
  return (
    <div className="flex flex-col gap-4 p-4" role="status" aria-busy="true">
      <span className="sr-only">Loading pull requests…</span>
      {/* Same footprint as the merge line: one band on desktop, stacked sections on small screens. */}
      <Skeleton className="h-[298px] w-full rounded-lg lg:h-[99px]" />
      <Skeleton className="h-8 w-full max-w-lg" />
      <div className="flex flex-col gap-1.5">
        {Array.from({ length: 12 }, (_, i) => (
          <Skeleton key={i} className="h-8 w-full" />
        ))}
      </div>
    </div>
  );
}
