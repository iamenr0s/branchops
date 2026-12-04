import { FlaskConical, LogOut } from "lucide-react";
import { redirect } from "next/navigation";
import { AdminLoginForm } from "@/components/auth/admin-login-form";
import { AdminSetupForm } from "@/components/auth/admin-setup-form";
import { FormError } from "@/components/auth/form-error";
import { MfaLoginForm } from "@/components/auth/mfa-login-form";
import { BrandLogo } from "@/components/shared/brand-logo";
import { Button } from "@/components/ui/button";
import { isDemoOnly } from "@/lib/env";
import { adminLogoutAction } from "@/server/actions/admin";
import { signInWithGitHub, startDemo } from "@/server/actions/session";
import { getRequestContext } from "@/server/context";
import { adminExists, getAdminSession, hasPendingMfa, setupTokenRequired } from "@/server/services/admin-auth";

export const dynamic = "force-dynamic";

const ERRORS: Record<string, string> = {
  OAuthAccountNotLinked: "That GitHub account is already connected to a different user.",
  AccessDenied: "GitHub sign-in was cancelled or denied.",
  Configuration: "Sign-in is misconfigured on the server. Check the GitHub App settings.",
};

export default async function SignInPage({ searchParams }: { searchParams: Promise<{ error?: string }> }) {
  // Step 1 (ADR-031): the instance admin login, or creating the admin on first run.
  if (!(await getAdminSession())) {
    if (await hasPendingMfa()) {
      return (
        <SignInCard intro="Enter the code from your authenticator app to finish logging in.">
          <MfaLoginForm />
        </SignInCard>
      );
    }
    const firstRun = !(await adminExists());
    return (
      <SignInCard
        intro={firstRun ? "Create the admin account that protects this BranchOps instance." : "Log in to this BranchOps instance."}
      >
        {firstRun ? <AdminSetupForm requireToken={setupTokenRequired()} /> : <AdminLoginForm />}
      </SignInCard>
    );
  }
  // Step 2: GitHub or the demo; demo-only deployments have nothing to choose.
  if (isDemoOnly()) redirect("/");
  const ctx = await getRequestContext();
  if (ctx.mode === "github") redirect("/");
  const { error } = await searchParams;

  return (
    <SignInCard intro="Manage pull requests across repositories, organisations and accounts.">
        <FormError message={error ? (ERRORS[error] ?? "Sign-in failed. Please try again.") : undefined} />
        <form action={signInWithGitHub}>
          <Button type="submit" className="w-full">Continue with GitHub</Button>
        </form>
        <form action={startDemo} className="flex flex-col gap-2">
          <Button type="submit" variant="outline" className="w-full gap-2">
            <FlaskConical className="size-4" aria-hidden />Explore the demo
          </Button>
          <p className="text-xs text-muted-foreground">Generated data, simulated actions, no GitHub account needed.</p>
        </form>
        <form action={adminLogoutAction}>
          <Button type="submit" variant="ghost" size="sm" className="w-full gap-2 text-muted-foreground">
            <LogOut className="size-4" aria-hidden />Log out
          </Button>
        </form>
    </SignInCard>
  );
}

function SignInCard({ intro, children }: { intro: string; children: React.ReactNode }) {
  return (
    <main className="flex min-h-dvh items-center justify-center p-4">
      <div className="flex w-full max-w-sm flex-col gap-6 rounded-lg border bg-card p-6">
        <div className="flex flex-col gap-1">
          <BrandLogo className="mb-1 size-10" />
          <h1 className="text-lg font-semibold">BranchOps</h1>
          <p className="text-sm text-muted-foreground">{intro}</p>
        </div>
        {children}
      </div>
    </main>
  );
}
