import { redirect } from "next/navigation";
import { ScoringSettings } from "@/components/settings/scoring-settings";
import { getRequestContext } from "@/server/context";
import { getScoringRules } from "@/server/services/user-settings";

export const dynamic = "force-dynamic";

export default async function ScoringSettingsPage() {
  const ctx = await getRequestContext();
  if (ctx.mode === "anonymous") redirect("/sign-in");
  const rules = await getScoringRules(ctx);
  return (
    <div className="flex flex-col gap-4 p-4">
      <div>
        <h1 className="text-base font-semibold">Prioritisation</h1>
        <p className="text-sm text-muted-foreground">Configure how the priority score ranks pull requests. Repository importance is set per repository on the Repositories page.</p>
      </div>
      <ScoringSettings initial={rules} simulated={ctx.mode === "demo"} />
    </div>
  );
}
