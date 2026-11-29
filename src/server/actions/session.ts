"use server";

import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { isDemoOnly } from "@/lib/env";
import { signIn, signOut } from "@/server/auth";
import { DEMO_COOKIE } from "@/server/context";

/** Secure cookies only when the browser is on HTTPS: self-hosted instances may be served over plain HTTP (ADR-029). */
async function isHttps(): Promise<boolean> {
  const origin = (await headers()).get("origin");
  try {
    return origin !== null && new URL(origin).protocol === "https:";
  } catch {
    return false;
  }
}

export async function startDemo() {
  (await cookies()).set(DEMO_COOKIE, "1", {
    httpOnly: true,
    sameSite: "lax",
    secure: await isHttps(),
    path: "/",
    maxAge: 60 * 60 * 24 * 7,
  });
  redirect("/");
}

export async function exitDemo() {
  (await cookies()).delete(DEMO_COOKIE);
  redirect(isDemoOnly() ? "/" : "/sign-in");
}

export async function signInWithGitHub() {
  (await cookies()).delete(DEMO_COOKIE);
  await signIn("github", { redirectTo: "/" });
}

/** Signing in again while signed in links the new GitHub account to the current user. */
export async function connectGitHubAccount() {
  await signIn("github", { redirectTo: "/settings/accounts" });
}

export async function signOutAction() {
  await signOut({ redirectTo: "/sign-in" });
}
