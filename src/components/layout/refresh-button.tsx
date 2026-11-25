"use client";

import { useIsFetching } from "@tanstack/react-query";
import { cn } from "cn";
import { RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { usePulls } from "@/hooks/use-pulls";
import { useRefresh } from "@/hooks/use-refresh";
import { queryKeys } from "@/lib/query-keys";

export function RefreshButton() {
  const { dataUpdatedAt } = usePulls();
  const fetching = useIsFetching({ queryKey: queryKeys.pulls() }) > 0;
  const refresh = useRefresh();
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <Button variant="ghost" size="icon" className="size-8" onClick={refresh} disabled={fetching} aria-label="Refresh data (R)">
          <RefreshCw className={cn("size-4", fetching && "animate-spin")} aria-hidden />
        </Button>
      </TooltipTrigger>
      <TooltipContent>
        Refresh (R){dataUpdatedAt ? ` · updated ${new Date(dataUpdatedAt).toLocaleTimeString()}` : ""}
      </TooltipContent>
    </Tooltip>
  );
}
