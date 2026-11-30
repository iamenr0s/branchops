"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useCallback, useRef } from "react";
import { toast } from "sonner";
import { queryKeys } from "@/lib/query-keys";
import { runPullRequestAction } from "@/server/actions/pull-requests";
import type { FilesPayload, PullRequestAction, PullRequestDetail } from "@/types/pr-detail";

export const PR_PARAM = "pr";

async function getJson<T>(url: string): Promise<T> {
  const res = await fetch(url, { cache: "no-store" });
  if (!res.ok) {
    const body = (await res.json().catch(() => null)) as { error?: string } | null;
    throw new Error(body?.error ?? `Request failed (${res.status})`);
  }
  return res.json() as Promise<T>;
}

export function usePrDetail(id: string | null) {
  return useQuery({
    queryKey: queryKeys.prDetail(id ?? ""),
    queryFn: () => getJson<PullRequestDetail>(`/api/pulls/detail?id=${encodeURIComponent(id!)}`),
    enabled: !!id,
    staleTime: 15_000,
  });
}

/** Files load only when the Files tab is opened (lazy, size-limited on the server). */
export function usePrFiles(id: string, enabled: boolean) {
  return useQuery({
    queryKey: queryKeys.prFiles(id),
    queryFn: () => getJson<FilesPayload>(`/api/pulls/files?id=${encodeURIComponent(id)}`),
    enabled,
    staleTime: 60_000,
  });
}

/** The open PR is part of the URL, so panels are deep-linkable and survive reloads. */
export function usePrParam() {
  const params = useSearchParams();
  const router = useRouter();
  const pathname = usePathname();
  const prId = params.get(PR_PARAM);
  const setPr = useCallback(
    (id: string | null) => {
      const next = new URLSearchParams(params.toString());
      if (id) next.set(PR_PARAM, id);
      else next.delete(PR_PARAM);
      const query = next.toString();
      router.replace(`${pathname}${query ? `?${query}` : ""}`, { scroll: false });
    },
    [params, pathname, router],
  );
  return { prId, setPr };
}

/** Runs one action through the server mutation pipeline; one idempotency key per user intent. */
export function useRunAction(prId: string) {
  const queryClient = useQueryClient();
  // One idempotency key per intent: repeating the same action (double click, retry) reuses it, so the
  // server returns the first result instead of writing twice. A new key is used after success.
  const intent = useRef<{ sig: string; key: string } | null>(null);
  return useMutation({
    mutationFn: async (action: PullRequestAction) => {
      const sig = JSON.stringify(action);
      if (intent.current?.sig !== sig) intent.current = { sig, key: crypto.randomUUID() };
      const result = await runPullRequestAction({ prId, action, idempotencyKey: intent.current.key });
      if (!result.ok) throw new Error(result.error);
      intent.current = null;
      return result;
    },
    onMutate: () => toast.loading("Working…"),
    onSuccess: (result, _action, toastId) => {
      toast.success(result.data.message, {
        id: toastId,
        description: result.simulated ? "Simulated: nothing was sent to GitHub." : `${result.data.pr.repoFullName}#${result.data.pr.number} on GitHub`,
      });
    },
    onError: (err, _action, toastId) => toast.error("Action not completed", { id: toastId, description: err.message }),
    onSettled: () =>
      Promise.all([
        queryClient.invalidateQueries({ queryKey: queryKeys.prDetail(prId) }),
        queryClient.invalidateQueries({ queryKey: queryKeys.prFiles(prId) }),
        queryClient.invalidateQueries({ queryKey: queryKeys.pulls() }),
      ]),
  });
}
