"use server";

import { cookies } from "next/headers";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { isDemoOnly } from "@/lib/env";
import { adminLoginSchema, adminPasswordChangeSchema, adminSetupSchema, currentPasswordSchema, secondFactorSchema } from "@/lib/validation/admin";
import { auth, signOut } from "@/server/auth";
import { DEMO_COOKIE } from "@/server/context";
import {
  changeAdminPassword, confirmMfaEnrolment, disableMfa, regenerateRecoveryCodes, startMfaEnrolment,
} from "@/server/services/admin-account";
import { completeMfaLogin, createFirstAdmin, endAdminSession, loginAdmin } from "@/server/services/admin-auth";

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
  // With two-step verification on, the sign-in page now asks for the code.
  redirect(result.mfaRequired ? "/sign-in" : afterLogin());
}

export async function mfaLoginAction(_prev: AdminFormState, form: FormData): Promise<AdminFormState> {
  const code = secondFactorSchema.safeParse(form.get("code"));
  if (!code.success) return { error: code.error.issues[0]?.message ?? "Enter the code.", username: "" };
  const result = await completeMfaLogin(code.data);
  if (!result.ok) return { error: result.error, username: "" };
  redirect(afterLogin());
}

/** Abandons a half-finished two-step login and goes back to the password form. */
export async function cancelMfaLoginAction() {
  await endAdminSession();
  redirect("/sign-in");
}

export type PasswordChangeState = { ok: true } | { ok: false; error: string } | null;

export async function changePasswordAction(_prev: PasswordChangeState, form: FormData): Promise<PasswordChangeState> {
  const parsed = adminPasswordChangeSchema.safeParse(Object.fromEntries(form));
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message ?? "Check the form and try again." };
  return changeAdminPassword(parsed.data.currentPassword, parsed.data.password);
}

type Fail = { ok: false; error: string };
const invalid = (error: { issues: Array<{ message: string }> }): Fail => ({ ok: false, error: error.issues[0]?.message ?? "Check the form." });

export async function startMfaAction(password: string): Promise<{ ok: true; secret: string; uri: string } | Fail> {
  const parsed = currentPasswordSchema.safeParse(password);
  return parsed.success ? startMfaEnrolment(parsed.data) : invalid(parsed.error);
}

export async function confirmMfaAction(code: string): Promise<{ ok: true; recoveryCodes: string[] } | Fail> {
  const parsed = secondFactorSchema.safeParse(code);
  if (!parsed.success) return invalid(parsed.error);
  const result = await confirmMfaEnrolment(parsed.data);
  if (result.ok) revalidatePath("/settings/admin");
  return result;
}

export async function disableMfaAction(password: string, code: string): Promise<{ ok: true } | Fail> {
  const p = currentPasswordSchema.safeParse(password);
  const c = secondFactorSchema.safeParse(code);
  if (!p.success) return invalid(p.error);
  if (!c.success) return invalid(c.error);
  const result = await disableMfa(p.data, c.data);
  if (result.ok) revalidatePath("/settings/admin");
  return result;
}

export async function regenerateCodesAction(password: string, code: string): Promise<{ ok: true; recoveryCodes: string[] } | Fail> {
  const p = currentPasswordSchema.safeParse(password);
  const c = secondFactorSchema.safeParse(code);
  if (!p.success) return invalid(p.error);
  if (!c.success) return invalid(c.error);
  const result = await regenerateRecoveryCodes(p.data, c.data);
  if (result.ok) revalidatePath("/settings/admin");
  return result;
}

/** Ends everything: the admin session, the demo choice and any GitHub session. */
export async function adminLogoutAction() {
  await endAdminSession();
  (await cookies()).delete(DEMO_COOKIE);
  if ((await auth())?.user) await signOut({ redirectTo: "/sign-in" });
  redirect("/sign-in");
}
