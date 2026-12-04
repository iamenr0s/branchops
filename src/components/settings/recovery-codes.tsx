"use client";

import { Copy } from "lucide-react";
import { copyText } from "@/components/pr-table/row-actions";
import { Button } from "@/components/ui/button";

/** Shown once, right after the codes are issued. */
export function RecoveryCodes({ codes, onDone }: { codes: string[]; onDone: () => void }) {
  return (
    <div role="status" className="flex max-w-md flex-col gap-3 rounded-md border border-pending/40 bg-pending/10 p-3">
      <p className="text-sm">
        Save these recovery codes somewhere safe, away from your phone. Each one logs you in once if you lose the
        authenticator app. They won&apos;t be shown again.
      </p>
      <ul className="grid grid-cols-2 gap-x-6 gap-y-1 font-mono text-sm" aria-label="Recovery codes">
        {codes.map((code) => <li key={code}>{code}</li>)}
      </ul>
      <div className="flex gap-2">
        <Button type="button" variant="outline" size="sm" className="gap-2" onClick={() => void copyText(codes.join("\n"), "recovery codes")}>
          <Copy className="size-4" aria-hidden />Copy codes
        </Button>
        <Button type="button" size="sm" onClick={onDone}>I&apos;ve saved them</Button>
      </div>
    </div>
  );
}
