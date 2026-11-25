import { dehydrate, HydrationBoundary, QueryClient } from "@tanstack/react-query";
import { AppShell } from "@/components/layout/app-shell";
import { queryKeys } from "@/lib/query-keys";
import { getPullsPayload } from "@/server/services/pulls";

export const dynamic = "force-dynamic";

export default async function DashboardLayout({ children }: { children: React.ReactNode }) {
  const queryClient = new QueryClient();
  try {
    queryClient.setQueryData(queryKeys.pulls(), await getPullsPayload());
  } catch {
    // Prefetch is an optimisation: on failure the client query loads and shows its own error state.
  }
  return (
    <HydrationBoundary state={dehydrate(queryClient)}>
      <AppShell>{children}</AppShell>
    </HydrationBoundary>
  );
}
