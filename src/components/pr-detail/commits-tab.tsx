import { RelativeTime } from "@/components/shared/relative-time";
import { UserAvatar } from "@/components/shared/user-avatar";
import type { PullRequestDetail } from "@/types/pr-detail";

export function CommitsTab({ detail, now }: { detail: PullRequestDetail; now: Date }) {
  if (detail.commits.length === 0) return <p className="text-sm text-muted-foreground">No commits.</p>;
  const base = detail.pr.url ? detail.pr.url.replace(/\/pull\/\d+$/, "") : null;
  return (
    <div className="flex flex-col gap-2">
      {detail.commitsTruncated ? <p className="text-xs text-muted-foreground">Showing the most recent {detail.commits.length} commits.</p> : null}
      <ol className="divide-y rounded-md border">
        {[...detail.commits].reverse().map((c) => (
          <li key={c.sha} className="flex items-center gap-2 px-2 py-1.5 text-sm">
            <UserAvatar user={c.author} />
            <span className="min-w-0 flex-1 truncate" title={c.message}>{c.message}</span>
            {base ? (
              <a href={`${base}/commit/${c.sha}`} target="_blank" rel="noopener noreferrer" className="font-mono text-xs text-primary underline-offset-2 hover:underline">{c.sha.slice(0, 7)}</a>
            ) : (
              <code className="font-mono text-xs text-muted-foreground">{c.sha.slice(0, 7)}</code>
            )}
            <RelativeTime iso={c.committedAt} now={now} />
          </li>
        ))}
      </ol>
    </div>
  );
}
