import { ScrollText } from "lucide-react";
import { redirect } from "next/navigation";
import { EmptyState } from "@/components/shared/empty-state";
import { RelativeTime } from "@/components/shared/relative-time";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { getRequestContext } from "@/server/context";
import { listAudit, type AuditView } from "@/server/services/audit";

export const dynamic = "force-dynamic";

const RESULT_TONE: Record<AuditView["result"], string> = { SUCCESS: "text-success", FAILURE: "text-failure", REJECTED: "text-pending" };

export default async function AuditLogPage() {
  const ctx = await getRequestContext();
  if (ctx.mode === "anonymous") redirect("/sign-in");
  const entries = await listAudit(ctx);
  const now = new Date();
  return (
    <div className="flex flex-col gap-4 p-4">
      <div>
        <h1 className="text-base font-semibold">Audit log</h1>
        <p className="text-sm text-muted-foreground">Every write you made through BranchOps, including refused and failed attempts. Content such as comment text is never stored.</p>
      </div>
      {entries.length === 0 ? (
        <EmptyState icon={ScrollText} title="No actions yet" description="Reviews, merges, label changes and other actions you take will be listed here." />
      ) : (
        <div className="rounded-md border">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>When</TableHead>
                <TableHead>Action</TableHead>
                <TableHead>Target</TableHead>
                <TableHead>Result</TableHead>
                <TableHead>Actor</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {entries.map((e) => (
                <TableRow key={e.id}>
                  <TableCell><RelativeTime iso={e.createdAt} now={now} /></TableCell>
                  <TableCell className="font-mono text-xs">{e.action}</TableCell>
                  <TableCell className="font-mono text-xs">{e.target}</TableCell>
                  <TableCell className="text-xs">
                    <span className={RESULT_TONE[e.result]}>{e.result.toLowerCase()}</span>
                    {e.errorCode ? <span className="text-muted-foreground"> · {e.errorCode}</span> : null}
                    {e.simulated ? <span className="ml-1.5 rounded border px-1 text-muted-foreground">Simulated</span> : null}
                  </TableCell>
                  <TableCell className="text-xs">{e.actor}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      )}
    </div>
  );
}
