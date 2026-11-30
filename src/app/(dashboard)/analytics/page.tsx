import { AnalyticsDashboard } from "@/components/analytics/analytics-dashboard";

export const dynamic = "force-dynamic";

export default function AnalyticsPage() {
  return (
    <div className="flex flex-col gap-4 p-4">
      <div>
        <h1 className="text-base font-semibold">Analytics</h1>
        <p className="text-sm text-muted-foreground">Review speed, throughput and health across your included repositories. Each metric states how it is calculated.</p>
      </div>
      <AnalyticsDashboard />
    </div>
  );
}
