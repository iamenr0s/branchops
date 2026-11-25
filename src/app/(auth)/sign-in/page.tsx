import { FlaskConical, GitPullRequestArrow } from "lucide-react";
import { redirect } from "next/navigation";
import { Button } from "@/components/ui/button";
import { isDemoOnly } from "@/lib/env";
import { signInWithGitHub, startDemo } from "@/server/actions/session";
import { getRequestContext } from "@/server/context";

export const dynamic = "force-dynamic";

const ERRORS: Record<string, string> = {
  OAuthAccountNotLinked: "That GitHub account is already connected to a different user.",
  AccessDenied: "GitHub sign-in was cancelled or denied.",
  Configuration: "Sign-in is misconfigured on the server. Check the GitHub App settings.",
};

export default async function SignInPage({ searchParams }: { searchParams: Promise<{ error?: string }> }) {
  if (isDemoOnly()) redirect("/");
  const ctx = await getRequestContext();
  if (ctx.mode === "github") redirect("/");
  const { error } = await searchParams;

  return (
    <main className="flex min-h-dvh items-center justify-center p-4">
      <div className="flex w-full max-w-sm flex-col gap-6 rounded-lg border bg-card p-6">
        <div className="flex flex-col gap-1">
          <GitPullRequestArrow className="size-6" aria-hidden />
          <h1 className="text-lg font-semibold">PR Command Centre</h1>
          <p className="text-sm text-muted-foreground">Manage pull requests across repositories, organisations and accounts.</p>
        </div>
        {error ? (
          <p role="alert" className="rounded-md border border-failure/40 bg-failure/10 px-3 py-2 text-sm">
            {ERRORS[error] ?? "Sign-in failed. Please try again."}
          </p>
        ) : null}
        <form action={signInWithGitHub}>
          <Button type="submit" className="w-full">Continue with GitHub</Button>
        </form>
        <form action={startDemo} className="flex flex-col gap-2">
          <Button type="submit" variant="outline" className="w-full gap-2">
            <FlaskConical className="size-4" aria-hidden />Explore the demo
          </Button>
          <p className="text-xs text-muted-foreground">Generated data, simulated actions, no GitHub account needed.</p>
        </form>
      </div>
    </main>
  );
}
