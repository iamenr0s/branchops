"use client";

import { useQueryClient } from "@tanstack/react-query";
import { RefreshCw } from "lucide-react";
import { useRouter } from "next/navigation";
import { useTransition } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { queryKeys } from "@/lib/query-keys";
import { rediscoverRepositories } from "@/server/actions/repositories";

export function RediscoverButton() {
  const [pending, startTransition] = useTransition();
  const router = useRouter();
  const queryClient = useQueryClient();
  const run = () =>
    startTransition(async () => {
      const result = await rediscoverRepositories();
      if (!result.ok) {
        toast.error("Repository discovery failed", { description: result.error });
        return;
      }
      toast.success(`Found ${result.data.repositories} repositories`, { description: result.simulated ? "Simulated: demo data only." : undefined });
      await queryClient.invalidateQueries({ queryKey: queryKeys.pulls() });
      router.refresh();
    });
  return (
    <Button variant="outline" size="sm" className="gap-1.5" onClick={run} disabled={pending}>
      <RefreshCw className={pending ? "size-3.5 animate-spin" : "size-3.5"} aria-hidden />
      {pending ? "Discovering…" : "Rediscover repositories"}
    </Button>
  );
}
