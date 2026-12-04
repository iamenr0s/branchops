"use server";

import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { isDemoOnly } from "@/lib/env";
import { adminLoginSchema, adminSetupSchema } from "@/lib/validation/admin";
import { auth, signOut } from "@/server/auth";
import { DEMO_COOKIE } from "@/server/context";
import { createFirstAdmin, endAdminSession, loginAdmin } from "@/server/services/admin-auth";

/** Form state for useActionState; the username is echoed back so a failed attempt keeps it filled in. */
export type AdminFormState = { error: string; username: string } | null;

// Authentication, not a pull request mutation: validated and audited, without the idempotency/eligibility steps (ADR-031).
const afterLogin = () => (isDemoOnly() ? "/" : "/sign-in");

export async function setupAdminAction(_prev: AdminFormState, form: FormData): Promise<AdminFormState> {
  const parsed = adminSetupSchema.safeParse(Object.fromEntries(form));
  const username = String(form.get("username") ?? "");
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Check the form and try again.", username };
  const result = await createFirstAdmin(parsed.data);
  if (!result.ok) return { error: result.error, username };
  redirect(afterLogin());
}

export async function adminLoginAction(_prev: AdminFormState, form: FormData): Promise<AdminFormState> {
  const parsed = adminLoginSchema.safeParse(Object.fromEntries(form));
  const username = String(form.get("username") ?? "");
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Check the form and try again.", username };
  const result = await loginAdmin(parsed.data.username, parsed.data.password);
  if (!result.ok) return { error: result.error, username };
  redirect(afterLogin());
}

/** Ends everything: the admin session, the demo choice and any GitHub session. */
export async function adminLogoutAction() {
  await endAdminSession();
  (await cookies()).delete(DEMO_COOKIE);
  if ((await auth())?.user) await signOut({ redirectTo: "/sign-in" });
  redirect("/sign-in");
}
