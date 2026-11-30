"use client";

import { useQueryClient } from "@tanstack/react-query";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { toast } from "sonner";
import { ConfirmAction } from "@/components/shared/confirm-action";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { queryKeys } from "@/lib/query-keys";
import { resetScoringRulesAction, updateScoringRulesAction } from "@/server/actions/user-settings";
import type { ScoringRules } from "@/types/settings";

const FIELDS: Array<{ key: keyof ScoringRules; label: string; hint: string; step?: number }> = [
  { key: "agePerDay", label: "Age (points per day open)", hint: "Older pull requests rise gradually.", step: 0.5 },
  { key: "ageCapDays", label: "Age cap (days)", hint: "Age stops adding points after this many days." },
  { key: "reviewRequestedFromMe", label: "Your review is requested", hint: "Someone is waiting on you." },
  { key: "changesRequested", label: "Changes requested", hint: "A reviewer asked for changes." },
  { key: "approved", label: "Approved", hint: "Approved and close to landing." },
  { key: "awaitingReview", label: "Awaiting review", hint: "Still needs approving reviews." },
  { key: "ciFailing", label: "CI failing", hint: "At least one check failed." },
  { key: "ciPending", label: "CI running", hint: "Checks are still running." },
  { key: "perUnresolvedConversation", label: "Per unresolved conversation", hint: "Counts up to 5 conversations." },
  { key: "readyToMerge", label: "Ready to merge", hint: "Every merge requirement is met." },
  { key: "conflicts", label: "Merge conflicts", hint: "Conflicts with the base branch." },
  { key: "draft", label: "Draft", hint: "Usually negative: work in progress waits." },
  { key: "importanceWeight", label: "Repository importance weight", hint: "Multiplier = 1 + (importance − 1) × weight. Set importance per repository under Repositories.", step: 0.1 },
  { key: "staleDays", label: "Stale after (days)", hint: "No activity for this long makes an open PR stale (views, categories, notifications)." },
];

export function ScoringSettings({ initial, simulated }: { initial: ScoringRules; simulated: boolean }) {
  const [rules, setRules] = useState(initial);
  const [pending, startTransition] = useTransition();
  const queryClient = useQueryClient();
  const router = useRouter();

  const finish = async (res: Awaited<ReturnType<typeof updateScoringRulesAction>>, message: string) => {
    if (!res.ok) {
      toast.error("Prioritisation rules not saved", { description: res.error });
      return;
    }
    setRules(res.data);
    toast.success(message, { description: res.simulated ? "Simulated: saved in the demo only." : undefined });
    await queryClient.invalidateQueries({ queryKey: queryKeys.pulls() });
    router.refresh();
  };

  return (
    <div className="flex flex-col gap-6">
      <form
        className="flex flex-col gap-4"
        onSubmit={(e) => {
          e.preventDefault();
          startTransition(async () => finish(await updateScoringRulesAction(rules), "Prioritisation rules saved"));
        }}
      >
        <div className="rounded-md border">
          <table className="w-full text-sm">
            <caption className="sr-only">Priority score factors</caption>
            <thead className="border-b bg-muted/40 text-xs text-muted-foreground">
              <tr>
                <th scope="col" className="px-3 py-1.5 text-left font-medium">Factor</th>
                <th scope="col" className="px-3 py-1.5 text-left font-medium">Value</th>
                <th scope="col" className="hidden px-3 py-1.5 text-left font-medium md:table-cell">Meaning</th>
              </tr>
            </thead>
            <tbody className="divide-y">
              {FIELDS.map((f) => (
                <tr key={f.key}>
                  <td className="px-3 py-1.5"><label htmlFor={`rule-${f.key}`}>{f.label}</label></td>
                  <td className="px-3 py-1.5">
                    <Input
                      id={`rule-${f.key}`}
                      type="number"
                      step={f.step ?? 1}
                      value={Number.isFinite(rules[f.key]) ? rules[f.key] : ""}
                      onChange={(e) => setRules((r) => ({ ...r, [f.key]: e.target.value === "" ? Number.NaN : Number(e.target.value) }))}
                      className="h-7 w-24 text-sm tabular-nums"
                      aria-describedby={`rule-${f.key}-hint`}
                      required
                    />
                  </td>
                  <td id={`rule-${f.key}-hint`} className="hidden px-3 py-1.5 text-xs text-muted-foreground md:table-cell">{f.hint}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <div className="flex gap-2">
          <Button type="submit" size="sm" disabled={pending}>{pending ? "Saving…" : "Save rules"}</Button>
          <ConfirmAction
            title="Reset prioritisation rules?"
            description="Every factor returns to its default value. Your current values are not kept."
            confirmLabel="Reset to defaults"
            onConfirm={() => startTransition(async () => finish(await resetScoringRulesAction(), "Prioritisation rules reset to defaults"))}
            trigger={
              <Button type="button" size="sm" variant="outline" disabled={pending}>
                Reset to defaults
              </Button>
            }
          />
          {simulated ? <span className="self-center text-xs text-muted-foreground">Changes are simulated in demo mode</span> : null}
        </div>
      </form>
      <section aria-labelledby="how-scoring-works" className="flex flex-col gap-2 text-sm">
        <h2 id="how-scoring-works" className="font-medium">How it works</h2>
        <p className="text-muted-foreground">
          Priority = (sum of the factors that apply) × repository importance multiplier, rounded. Closed and merged pull requests score 0.
          Hover or focus a score in the Priority column to see its breakdown.
        </p>
        <p className="text-muted-foreground">Each open pull request is also placed in one category (first match wins), available as a column and as “Group: Category”:</p>
        <ol className="list-decimal pl-6 text-muted-foreground">
          <li>Work in progress: drafts.</li>
          <li>Needs your attention: your review is requested, or your own pull request is ready to merge.</li>
          <li>Merge conflicts, then failing checks, then changes requested.</li>
          <li>Ready to merge: someone else&apos;s pull request with every requirement met.</li>
          <li>Stale: no activity for the stale threshold.</li>
          <li>Waiting on someone else: everything else.</li>
        </ol>
      </section>
    </div>
  );
}
