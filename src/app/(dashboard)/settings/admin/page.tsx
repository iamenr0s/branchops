import { LogOut } from "lucide-react";
import { redirect } from "next/navigation";
import { AdminMfaSettings } from "@/components/settings/admin-mfa-settings";
import { AdminPasswordForm } from "@/components/settings/admin-password-form";
import { Button } from "@/components/ui/button";
import { adminLogoutAction } from "@/server/actions/admin";
import { getAdminSession } from "@/server/services/admin-auth";
import { getMfaStatus } from "@/server/services/admin-account";

export const dynamic = "force-dynamic";

export default async function AdminAccountPage() {
  const admin = await getAdminSession();
  const mfa = await getMfaStatus();
  if (!admin || !mfa) redirect("/sign-in");
  return (
    <div className="flex flex-col gap-6 p-4">
      <div>
        <h1 className="text-base font-semibold">Admin account</h1>
        <p className="text-sm text-muted-foreground">
          The local account that protects this BranchOps instance, logged in as <span className="font-medium text-foreground">{admin.username}</span>.
          Changing the password or two-step verification logs out every other session.
        </p>
      </div>
      <section aria-labelledby="password-heading" className="flex flex-col gap-2">
        <h2 id="password-heading" className="text-sm font-medium">Password</h2>
        <AdminPasswordForm />
      </section>
      <section aria-labelledby="mfa-heading" className="flex flex-col gap-2">
        <h2 id="mfa-heading" className="text-sm font-medium">Two-step verification</h2>
        <AdminMfaSettings status={mfa} />
      </section>
      <section aria-labelledby="session-heading" className="flex flex-col gap-2">
        <h2 id="session-heading" className="text-sm font-medium">Session</h2>
        <p className="text-sm text-muted-foreground">Logging out also ends the demo and any GitHub sign-in in this browser.</p>
        <form action={adminLogoutAction}>
          <Button type="submit" variant="outline" className="gap-2"><LogOut className="size-4" aria-hidden />Log out</Button>
        </form>
      </section>
    </div>
  );
}
