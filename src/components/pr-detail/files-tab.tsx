"use client";

import { ChevronDown, ChevronRight, FileWarning } from "lucide-react";
import { useState } from "react";
import { DiffView, MAX_RENDERED_LINES, patchLineCount } from "@/components/pr-detail/diff-view";
import { ErrorState } from "@/components/shared/error-state";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { usePrFiles } from "@/hooks/use-pr-detail";
import type { ChangedFile } from "@/types/pr-detail";

/** Files with diffs this large start collapsed. */
const AUTO_COLLAPSE_LINES = 150;

function FileDiff({ file }: { file: ChangedFile }) {
  const lines = file.patch ? patchLineCount(file.patch) : 0;
  const [open, setOpen] = useState(lines > 0 && lines <= AUTO_COLLAPSE_LINES);
  const [limit, setLimit] = useState(MAX_RENDERED_LINES);
  return (
    <section className="rounded-md border" aria-label={file.path}>
      <h3 className="flex items-center gap-2 border-b bg-muted/40 px-2 py-1 text-xs">
        <Button variant="ghost" size="icon" className="size-6" onClick={() => setOpen(!open)} aria-expanded={open} aria-label={`${open ? "Collapse" : "Expand"} ${file.path}`} disabled={!file.patch}>
          {open ? <ChevronDown className="size-3.5" aria-hidden /> : <ChevronRight className="size-3.5" aria-hidden />}
        </Button>
        <span className="truncate font-mono" title={file.path}>
          {file.previousPath ? `${file.previousPath} → ` : ""}{file.path}
        </span>
        <span className="ml-auto shrink-0 tabular-nums">
          <span className="text-success">+{file.additions}</span> <span className="text-failure">−{file.deletions}</span>
        </span>
      </h3>
      {!file.patch ? (
        <p className="flex items-center gap-1.5 px-3 py-2 text-xs text-muted-foreground">
          <FileWarning className="size-3.5" aria-hidden />Diff not shown: binary file or too large for the API.
        </p>
      ) : open ? (
        <div className="overflow-x-auto">
          <DiffView patch={file.patch} path={file.path} limit={limit} />
          {lines > limit ? (
            <div className="border-t p-1.5 text-center">
              <Button size="sm" variant="ghost" className="h-7 text-xs" onClick={() => setLimit(limit + MAX_RENDERED_LINES)}>
                Show {Math.min(MAX_RENDERED_LINES, lines - limit)} more lines
              </Button>
            </div>
          ) : null}
        </div>
      ) : null}
    </section>
  );
}

export function FilesTab({ prId }: { prId: string }) {
  const { data, isPending, isError, error, refetch } = usePrFiles(prId, true);
  if (isPending)
    return (
      <div className="flex flex-col gap-2" aria-busy="true" aria-label="Loading changed files">
        {Array.from({ length: 3 }, (_, i) => <Skeleton key={i} className="h-24 w-full" />)}
      </div>
    );
  if (isError) return <ErrorState title="Changed files could not be loaded" message={error.message} onRetry={() => void refetch()} />;
  return (
    <div className="flex flex-col gap-2">
      {data.truncated ? (
        <p role="note" className="rounded-md border border-pending/40 bg-pending/10 px-3 py-1.5 text-xs">
          Showing the first {data.files.length} files. Open the pull request on GitHub to see all of them.
        </p>
      ) : null}
      {data.files.length === 0 ? <p className="text-sm text-muted-foreground">No changed files.</p> : null}
      {data.files.map((f) => <FileDiff key={f.path} file={f} />)}
    </div>
  );
}
