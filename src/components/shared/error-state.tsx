import { CircleAlert } from "lucide-react";
import { Button } from "@/components/ui/button";

export function ErrorState({ title, message, onRetry }: { title: string; message: string; onRetry?: () => void }) {
  return (
    <div role="alert" className="mx-auto flex max-w-md flex-col items-center gap-2 py-16 text-center">
      <CircleAlert className="size-6 text-failure" aria-hidden />
      <h2 className="font-medium">{title}</h2>
      <p className="text-sm text-muted-foreground">{message}</p>
      {onRetry ? (
        <Button size="sm" variant="outline" onClick={onRetry} className="mt-2">
          Try again
        </Button>
      ) : null}
    </div>
  );
}
