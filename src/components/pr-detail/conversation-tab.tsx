"use client";

import { CheckCircle2, CircleDot, FileCode2, MessageSquare, XCircle } from "lucide-react";
import { useState } from "react";
import { Markdown } from "@/components/shared/markdown";
import { RelativeTime } from "@/components/shared/relative-time";
import { UserAvatar } from "@/components/shared/user-avatar";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { checkAction } from "@/lib/pr/eligibility";
import type { Comment, PullRequestAction, PullRequestDetail, Review } from "@/types/pr-detail";

const REVIEW_LABEL: Record<Review["state"], { text: string; icon: typeof CheckCircle2; tone: string }> = {
  APPROVED: { text: "approved", icon: CheckCircle2, tone: "text-success" },
  CHANGES_REQUESTED: { text: "requested changes", icon: XCircle, tone: "text-failure" },
  COMMENTED: { text: "reviewed", icon: MessageSquare, tone: "text-muted-foreground" },
  DISMISSED: { text: "review dismissed", icon: CircleDot, tone: "text-muted-foreground" },
};

type Entry = { kind: "review"; at: string; review: Review } | { kind: "comment"; at: string; comment: Comment };

function CommentBody({ c, now }: { c: Comment; now: Date }) {
  return (
    <div className="flex flex-col gap-1">
      <div className="flex items-center gap-1.5 text-xs">
        <UserAvatar user={c.author} />
        <span className="font-medium">{c.author.login}</span>
        <RelativeTime iso={c.createdAt} now={now} />
      </div>
      <Markdown className="pl-6">{c.body}</Markdown>
    </div>
  );
}

export function ConversationTab({ detail, viewer, run, pending, now }: { detail: PullRequestDetail; viewer: string; run: (a: PullRequestAction) => Promise<unknown>; pending: boolean; now: Date }) {
  const [body, setBody] = useState("");
  const entries: Entry[] = [
    ...detail.reviews.map((review): Entry => ({ kind: "review", at: review.submittedAt, review })),
    ...detail.comments.map((comment): Entry => ({ kind: "comment", at: comment.createdAt, comment })),
  ].sort((a, b) => a.at.localeCompare(b.at));
  const verdict = checkAction(detail, viewer, { type: "comment", body });

  return (
    <div className="flex flex-col gap-4">
      <section aria-label="Reviews and comments" className="flex flex-col gap-3">
        {entries.length === 0 ? <p className="text-sm text-muted-foreground">No reviews or comments yet.</p> : null}
        {entries.map((e) => {
          if (e.kind === "comment") return <article key={`c-${e.comment.id}`} className="rounded-md border p-2"><CommentBody c={e.comment} now={now} /></article>;
          const meta = REVIEW_LABEL[e.review.state];
          return (
            <article key={`r-${e.review.id}`} className="rounded-md border p-2">
              <div className="flex items-center gap-1.5 text-xs">
                <meta.icon className={`size-3.5 ${meta.tone}`} aria-hidden />
                <UserAvatar user={e.review.author} />
                <span className="font-medium">{e.review.author.login}</span>
                <span>{meta.text}</span>
                <RelativeTime iso={e.review.submittedAt} now={now} />
              </div>
              {e.review.body.trim() ? <Markdown className="mt-1 pl-6">{e.review.body}</Markdown> : null}
            </article>
          );
        })}
      </section>

      {detail.threads.length > 0 ? (
        <section aria-label="Review threads" className="flex flex-col gap-2">
          <h3 className="text-xs font-semibold">
            Review threads <span className="font-normal text-muted-foreground">· {detail.threads.filter((t) => !t.isResolved).length} unresolved</span>
          </h3>
          {detail.threads.map((t) => (
            <details key={t.id} open={!t.isResolved} className="rounded-md border">
              <summary className="flex cursor-pointer items-center gap-1.5 px-2 py-1 text-xs">
                <FileCode2 className="size-3.5 text-muted-foreground" aria-hidden />
                <span className="truncate font-mono">{t.path}{t.line ? `:${t.line}` : ""}</span>
                <span className={`ml-auto shrink-0 ${t.isResolved ? "text-success" : "text-pending"}`}>{t.isResolved ? "Resolved" : "Unresolved"}</span>
              </summary>
              <div className="flex flex-col gap-2 border-t p-2">
                {t.comments.map((c) => <CommentBody key={c.id} c={c} now={now} />)}
              </div>
            </details>
          ))}
        </section>
      ) : null}

      <form
        className="flex flex-col gap-2"
        aria-label="Add a comment"
        onSubmit={async (e) => {
          e.preventDefault();
          if (!verdict.allowed) return;
          await run({ type: "comment", body }).then(() => setBody(""), () => undefined);
        }}
      >
        <label htmlFor="pr-comment" className="text-xs font-semibold">Add a comment</label>
        <Textarea id="pr-comment" value={body} onChange={(e) => setBody(e.target.value)} rows={3} maxLength={65_536} placeholder="Markdown supported" />
        <div className="flex justify-end">
          <Button type="submit" size="sm" className="h-7" disabled={!verdict.allowed || pending}>{pending ? "Posting…" : "Comment"}</Button>
        </div>
      </form>
    </div>
  );
}
