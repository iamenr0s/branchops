import { dehydrate, HydrationBoundary, QueryClient } from "@tanstack/react-query";
import { redirect } from "next/navigation";
import { AppShell } from "@/components/layout/app-shell";
import { isDemoOnly } from "@/lib/env";
import { queryKeys } from "@/lib/query-keys";
import { getRequestContext } from "@/server/context";
import { getPullsPayload } from "@/server/services/pulls";

export const dynamic = "force-dynamic";

export default async function DashboardLayout({ children }: { children: React.ReactNode }) {
  const ctx = await getRequestContext();
  if (ctx.mode === "anonymous") redirect("/sign-in");
  const queryClient = new QueryClient();
  try {
    queryClient.setQueryData(queryKeys.pulls(), await getPullsPayload());
  } catch {
    // Prefetch is an optimisation: on failure the client query loads and shows its own error state.
  }
  return (
    <HydrationBoundary state={dehydrate(queryClient)}>
      <AppShell canLeaveDemo={!isDemoOnly()}>{children}</AppShell>
    </HydrationBoundary>
  );
}
