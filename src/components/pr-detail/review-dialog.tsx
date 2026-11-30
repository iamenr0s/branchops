"use client";

import { MessageSquareText } from "lucide-react";
import { useState } from "react";
import { ActionButton } from "@/components/pr-detail/action-button";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { checkAction } from "@/lib/pr/eligibility";
import type { PullRequestAction, PullRequestDetail } from "@/types/pr-detail";

type Event = Extract<PullRequestAction, { type: "review" }>["event"];
const OPTIONS: Array<{ event: Event; label: string; hint: string }> = [
  { event: "COMMENT", label: "Comment", hint: "General feedback without approving." },
  { event: "APPROVE", label: "Approve", hint: "Approve these changes for merging." },
  { event: "REQUEST_CHANGES", label: "Request changes", hint: "Feedback that must be addressed before merging." },
];

export function ReviewDialog({ detail, viewer, run, pending, simulated }: { detail: PullRequestDetail; viewer: string; run: (a: PullRequestAction) => Promise<unknown>; pending: boolean; simulated: boolean }) {
  const [open, setOpen] = useState(false);
  const [event, setEvent] = useState<Event>(() =>
    checkAction(detail, viewer, { type: "review", event: "APPROVE", body: "" }).allowed ? "APPROVE" : "COMMENT",
  );
  const [body, setBody] = useState("");
  // The dialog opens whenever any review is possible (a comment review is the least restricted one).
  const canReview = checkAction(detail, viewer, { type: "review", event: "COMMENT", body: "x" });
  const verdict = checkAction(detail, viewer, { type: "review", event, body });

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <ActionButton eligibility={canReview}>
          <MessageSquareText className="size-3.5" aria-hidden />Review
        </ActionButton>
      </DialogTrigger>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Submit review</DialogTitle>
          <DialogDescription>
            {detail.pr.repoFullName}#{detail.pr.number}: {detail.pr.title}
            {simulated ? " Simulated: nothing is sent to GitHub." : ""}
          </DialogDescription>
        </DialogHeader>
        <form
          className="flex flex-col gap-3"
          onSubmit={async (e) => {
            e.preventDefault();
            if (!verdict.allowed) return;
            await run({ type: "review", event, body }).then(() => {
              setOpen(false);
              setBody("");
            }, () => undefined);
          }}
        >
          <Label htmlFor="review-body" className="text-xs">Comment</Label>
          <Textarea id="review-body" value={body} onChange={(e) => setBody(e.target.value)} rows={5} maxLength={65_536} placeholder="Leave a comment (Markdown supported)" />
          <fieldset className="flex flex-col gap-1.5">
            <legend className="mb-1 text-xs font-medium">Review type</legend>
            {OPTIONS.map((o) => {
              const v = checkAction(detail, viewer, { type: "review", event: o.event, body: o.event === "APPROVE" ? "" : "x" });
              return (
                <label key={o.event} className="flex items-start gap-2 text-sm has-[:disabled]:opacity-50">
                  <input type="radio" name="review-event" value={o.event} checked={event === o.event} disabled={!v.allowed} onChange={() => setEvent(o.event)} className="mt-1 accent-primary" />
                  <span>
                    <span className="font-medium">{o.label}</span>
                    <span className="block text-xs text-muted-foreground">{v.allowed ? o.hint : v.reason}</span>
                  </span>
                </label>
              );
            })}
          </fieldset>
          {!verdict.allowed ? <p className="text-xs text-pending" role="status">{verdict.reason}</p> : null}
          <DialogFooter>
            <Button type="button" variant="outline" size="sm" onClick={() => setOpen(false)}>Cancel</Button>
            <Button type="submit" size="sm" disabled={!verdict.allowed || pending}>{pending ? "Submitting…" : "Submit review"}</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
