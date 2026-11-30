"use client";

import { usePrParam } from "@/hooks/use-pr-detail";
import type { PullRequest } from "@/types/pr";

/** Opens the PR in the side panel (URL-addressable via ?pr=) without leaving the dashboard. */
export function OpenPrButton({ pr }: { pr: PullRequest }) {
  const { prId, setPr } = usePrParam();
  return (
    <button
      type="button"
      onClick={() => setPr(pr.id)}
      aria-current={prId === pr.id ? "true" : undefined}
      data-open-pr={pr.id}
      className="truncate rounded text-left font-medium outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring"
      title={pr.title}
    >
      {pr.title}
    </button>
  );
}
