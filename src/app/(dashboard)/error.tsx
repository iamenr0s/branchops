"use client";

import { ErrorState } from "@/components/shared/error-state";

export default function DashboardError({ reset }: { error: Error; reset: () => void }) {
  return <ErrorState title="Something went wrong" message="This page failed to render. Your data is unaffected." onRetry={reset} />;
}
