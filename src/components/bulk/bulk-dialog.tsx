"use client";

import { useQueryClient } from "@tanstack/react-query";
import { CircleCheck, CircleMinus, CircleX, Loader2 } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { MultiSelectFilter } from "@/components/filters/multi-select-filter";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { MERGE_METHOD_LABEL } from "@/lib/pr/eligibility";
import { queryKeys } from "@/lib/query-keys";
import type { BulkActionType } from "@/lib/validation/bulk";
import { previewBulkAction, runBulkAction, type BulkItemResult, type BulkPreviewItem } from "@/server/actions/bulk";
import type { MergeMethod, PullRequest } from "@/types/pr";
import type { PullRequestAction } from "@/types/pr-detail";

export const BULK_LABELS: Record<BulkActionType, { title: string; verb: string; destructive: boolean }> = {
  merge: { title: "Merge eligible pull requests", verb: "Merge", destructive: true },
  approve: { title: "Approve eligible pull requests", verb: "Approve", destructive: false },
  requestReviewers: { title: "Assign reviewers", verb: "Request reviews on", destructive: false },
  setLabels: { title: "Apply labels", verb: "Label", destructive: false },
  close: { title: "Close pull requests", verb: "Close", destructive: true },
  updateBranch: { title: "Update branches", verb: "Update", destructive: false },
};

type Phase = "configure" | "checking" | "confirm" | "running" | "done";

function toAction(type: BulkActionType, method: MergeMethod, labels: string[], reviewers: string[]): PullRequestAction {
  switch (type) {
    case "merge":
      return { type: "merge", method };
    case "approve":
      return { type: "review", event: "APPROVE", body: "" };
    case "requestReviewers":
      return { type: "requestReviewers", reviewers };
    case "setLabels":
      return { type: "setLabels", add: labels, remove: [] };
    case "close":
      return { type: "close" };
    case "updateBranch":
      return { type: "updateBranch" };
  }
}

function ResultRow({ icon: Icon, tone, id, title, note }: { icon: typeof CircleCheck; tone: string; id: string; title: string; note: string | null }) {
  return (
    <li className="flex items-start gap-2 px-3 py-1.5 text-sm">
      <Icon className={`mt-0.5 size-4 shrink-0 ${tone}`} aria-hidden />
      <span className="min-w-0 flex-1">
        <span className="block truncate">
          <span className="font-mono text-xs text-muted-foreground">{id}</span> {title}
        </span>
        {note ? <span className={`block text-xs ${tone}`}>{note}</span> : null}
      </span>
    </li>
  );
}

/**
 * Bulk operations (§6): configure → eligibility check against fresh GitHub state (every PR, with its
 * blockers) → explicit confirmation → sequential execution, each PR revalidated server-side → per-PR results.
 */
export function BulkDialog({
  type,
  selected,
  labels,
  people,
  simulated,
  onClose,
  onFinished,
}: {
  type: BulkActionType;
  selected: PullRequest[];
  labels: string[];
  people: string[];
  simulated: boolean;
  onClose: () => void;
  onFinished: () => void;
}) {
  const queryClient = useQueryClient();
  const needsInput = type === "merge" || type === "setLabels" || type === "requestReviewers";
  const [phase, setPhase] = useState<Phase>(needsInput ? "configure" : "checking");
  const [method, setMethod] = useState<MergeMethod>("SQUASH");
  const [pickedLabels, setPickedLabels] = useState<string[]>([]);
  const [reviewers, setReviewers] = useState<string[]>([]);
  const [preview, setPreview] = useState<BulkPreviewItem[]>([]);
  const [results, setResults] = useState<BulkItemResult[]>([]);
  const [error, setError] = useState<string | null>(null);
  // Per-PR idempotency keys, kept for the same intent so a retried run cannot repeat a completed write.
  const keys = useRef<{ sig: string; byPr: Map<string, string> } | null>(null);
  const meta = BULK_LABELS[type];
  const action = toAction(type, method, pickedLabels, reviewers);
  const titles = new Map(selected.map((p) => [p.id, p.title]));
  const prIds = selected.map((p) => p.id);

  const check = async (a: PullRequestAction) => {
    setPhase("checking");
    setError(null);
    const res = await previewBulkAction({ action: a, prIds }).catch(() => null);
    if (!res?.ok) {
      setError(res?.error ?? "Eligibility could not be checked.");
      setPhase(needsInput ? "configure" : "confirm");
      return;
    }
    setPreview(res.data);
    setPhase("confirm");
  };

  // Actions without inputs check eligibility as soon as the dialog opens (once).
  const autoChecked = useRef(false);
  useEffect(() => {
    if (needsInput || autoChecked.current) return;
    autoChecked.current = true;
    void check(action);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- runs once on open; the action has no inputs
  }, []);

  const eligible = preview.filter((p) => p.eligible);
  const blocked = preview.filter((p) => !p.eligible);

  const run = async () => {
    setPhase("running");
    setError(null);
    const sig = JSON.stringify(action);
    if (keys.current?.sig !== sig) keys.current = { sig, byPr: new Map() };
    const byPr = keys.current.byPr;
    const items = eligible.map((p) => {
      if (!byPr.has(p.prId)) byPr.set(p.prId, crypto.randomUUID());
      return { prId: p.prId, idempotencyKey: byPr.get(p.prId)! };
    });
    const res = await runBulkAction({ action, items }).catch(() => null);
    await queryClient.invalidateQueries({ queryKey: queryKeys.pulls() });
    if (!res?.ok) {
      setError(res?.error ?? "The bulk operation did not complete. Retry to finish the remaining pull requests.");
      setPhase("confirm");
      return;
    }
    keys.current = null;
    setResults(res.data);
    setPhase("done");
    const ok = res.data.filter((r) => r.ok).length;
    const failed = res.data.length - ok;
    const summary = `${ok} succeeded${failed ? `, ${failed} failed` : ""}${blocked.length ? `, ${blocked.length} skipped` : ""}`;
    (failed ? toast.warning : toast.success)(`${meta.title}: ${summary}`, { description: res.simulated ? "Simulated: nothing was sent to GitHub." : undefined });
  };

  const busy = phase === "checking" || phase === "running";
  const missingInput = (type === "setLabels" && pickedLabels.length === 0) || (type === "requestReviewers" && reviewers.length === 0);

  return (
    <Dialog
      open
      onOpenChange={(o) => {
        if (o || busy) return;
        if (phase === "done") onFinished();
        onClose();
      }}
    >
      <DialogContent className="sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>{meta.title}</DialogTitle>
          <DialogDescription>
            {selected.length} pull request{selected.length === 1 ? "" : "s"} selected. Each one is checked again against GitHub immediately before it is changed; branch protection and required reviews are never bypassed.
            {simulated ? " Simulated: nothing is sent to GitHub." : ""}
          </DialogDescription>
        </DialogHeader>

        {phase === "configure" ? (
          <form
            className="flex flex-col gap-3"
            onSubmit={(e) => {
              e.preventDefault();
              void check(action);
            }}
          >
            {type === "merge" ? (
              <div className="flex flex-col gap-1.5">
                <Label htmlFor="bulk-merge-method" className="text-xs">Merge method</Label>
                <Select value={method} onValueChange={(v) => setMethod(v as MergeMethod)}>
                  <SelectTrigger id="bulk-merge-method" size="sm" className="w-56">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {(Object.keys(MERGE_METHOD_LABEL) as MergeMethod[]).map((m) => (
                      <SelectItem key={m} value={m}>{MERGE_METHOD_LABEL[m]}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                <p className="text-xs text-muted-foreground">Pull requests whose repository does not allow this method are skipped.</p>
              </div>
            ) : null}
            {type === "setLabels" ? (
              <div className="flex flex-col items-start gap-1.5">
                <span className="text-xs font-medium">Labels to add</span>
                <MultiSelectFilter label="Labels" options={labels.map((l) => ({ value: l, label: l }))} selected={pickedLabels} onChange={(v) => setPickedLabels(v.slice(0, 20))} />
                <p className="text-xs text-muted-foreground">A label is only applied where it already exists in the pull request&apos;s repository.</p>
              </div>
            ) : null}
            {type === "requestReviewers" ? (
              <div className="flex flex-col items-start gap-1.5">
                <span className="text-xs font-medium">Reviewers</span>
                <MultiSelectFilter label="Reviewers" options={people.map((p) => ({ value: p, label: p }))} selected={reviewers} onChange={(v) => setReviewers(v.slice(0, 20))} />
                <p className="text-xs text-muted-foreground">Authors cannot be requested to review their own pull request.</p>
              </div>
            ) : null}
            {error ? <p role="alert" className="text-xs text-failure">{error}</p> : null}
            <DialogFooter>
              <Button type="button" variant="outline" size="sm" onClick={onClose}>Cancel</Button>
              <Button type="submit" size="sm" disabled={missingInput}>Check eligibility</Button>
            </DialogFooter>
          </form>
        ) : null}

        {phase === "checking" ? (
          <p role="status" className="flex items-center gap-2 py-6 text-sm text-muted-foreground">
            <Loader2 className="size-4 animate-spin" aria-hidden />Checking eligibility against current state…
          </p>
        ) : null}

        {phase === "confirm" || phase === "running" ? (
          <div className="flex flex-col gap-3">
            <p className="text-sm" role="status">
              <span className="font-medium text-success">{eligible.length} eligible</span>
              {blocked.length ? <span className="text-muted-foreground"> · {blocked.length} will be skipped</span> : null}
            </p>
            <ul className="max-h-72 divide-y overflow-y-auto rounded-md border" aria-label="Affected pull requests">
              {eligible.map((p) => <ResultRow key={p.prId} icon={CircleCheck} tone="text-success" id={p.prId} title={p.title} note={null} />)}
              {blocked.map((p) => <ResultRow key={p.prId} icon={CircleMinus} tone="text-pending" id={p.prId} title={titles.get(p.prId) ?? p.title} note={p.reason} />)}
            </ul>
            {error ? <p role="alert" className="text-xs text-failure">{error}</p> : null}
            <DialogFooter>
              {needsInput ? <Button type="button" variant="ghost" size="sm" disabled={busy} onClick={() => setPhase("configure")}>Back</Button> : null}
              {!needsInput && preview.length === 0 ? <Button type="button" variant="ghost" size="sm" disabled={busy} onClick={() => void check(action)}>Retry check</Button> : null}
              <Button type="button" variant="outline" size="sm" disabled={busy} onClick={onClose}>Cancel</Button>
              <Button type="button" size="sm" variant={meta.destructive ? "destructive" : "default"} disabled={busy || eligible.length === 0} onClick={() => void run()}>
                {phase === "running" ? (
                  <>
                    <Loader2 className="size-3.5 animate-spin" aria-hidden />Working…
                  </>
                ) : (
                  `${meta.verb} ${eligible.length} pull request${eligible.length === 1 ? "" : "s"}`
                )}
              </Button>
            </DialogFooter>
          </div>
        ) : null}

        {phase === "done" ? (
          <div className="flex flex-col gap-3">
            <ul className="max-h-72 divide-y overflow-y-auto rounded-md border" aria-label="Results">
              {results.map((r) =>
                r.ok ? (
                  <ResultRow key={r.prId} icon={CircleCheck} tone="text-success" id={r.prId} title={titles.get(r.prId) ?? ""} note={simulated ? `${r.message} (simulated)` : r.message} />
                ) : (
                  <ResultRow key={r.prId} icon={CircleX} tone="text-failure" id={r.prId} title={titles.get(r.prId) ?? ""} note={r.error} />
                ),
              )}
              {blocked.map((p) => <ResultRow key={p.prId} icon={CircleMinus} tone="text-pending" id={p.prId} title={titles.get(p.prId) ?? p.title} note={`Skipped: ${p.reason}`} />)}
            </ul>
            <DialogFooter>
              <Button
                type="button"
                size="sm"
                onClick={() => {
                  onFinished();
                  onClose();
                }}
              >
                Done
              </Button>
            </DialogFooter>
          </div>
        ) : null}
      </DialogContent>
    </Dialog>
  );
}
