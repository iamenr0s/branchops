import { formatDistanceStrict } from "date-fns";

/** Relative to the data's fetch time (not wall clock) so server and client render identically. */
export function RelativeTime({ iso, now }: { iso: string; now: Date }) {
  const date = new Date(iso);
  return (
    <time dateTime={iso} title={`${iso.slice(0, 16).replace("T", " ")} UTC`} className="whitespace-nowrap text-muted-foreground">
      {formatDistanceStrict(date, now, { addSuffix: true })}
    </time>
  );
}
