"use client";

import { cn } from "cn";
import { forwardRef, useId } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import type { Eligibility } from "@/lib/pr/eligibility";

type Props = React.ComponentProps<typeof Button> & { eligibility: Eligibility; pending?: boolean };

/**
 * A button that stays focusable when the action is not allowed (aria-disabled), so keyboard and screen-reader
 * users can still discover why: the reason is the button's description and its tooltip.
 */
export const ActionButton = forwardRef<HTMLButtonElement, Props>(function ActionButton(
  { eligibility, pending, onClick, className, children, ...props },
  ref,
) {
  const reasonId = useId();
  const blocked = !eligibility.allowed || pending;
  const button = (
    <Button
      ref={ref}
      size="sm"
      variant="outline"
      {...props}
      className={cn("h-7 gap-1.5 text-xs", blocked && "cursor-not-allowed opacity-50", className)}
      aria-disabled={blocked || undefined}
      aria-describedby={!eligibility.allowed ? reasonId : undefined}
      onClick={(e) => {
        if (blocked) {
          e.preventDefault();
          // Tooltips do not open on touch: say why on activation too.
          if (!eligibility.allowed) toast.info(eligibility.reason);
          return;
        }
        onClick?.(e);
      }}
    >
      {children}
    </Button>
  );
  if (eligibility.allowed) return button;
  return (
    <>
      <Tooltip>
        <TooltipTrigger asChild>{button}</TooltipTrigger>
        <TooltipContent>{eligibility.reason}</TooltipContent>
      </Tooltip>
      <span id={reasonId} className="sr-only">{eligibility.reason}</span>
    </>
  );
});
