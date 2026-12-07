import "server-only";
import { ADDRESS_POLICY, USERNAME_POLICY, type ThrottlePolicy } from "@/lib/auth/lockout";
import { hashRecoveryCode, newRecoveryCodes, newTotpSecret, otpauthUri, verifyTotp } from "@/lib/auth/totp";
import { decrypt, encrypt, parseKeyRing } from "@/lib/crypto/encryption";
import { hashPassword, verifyPassword } from "@/lib/crypto/password";
import { getEnv } from "@/lib/env";
import { prisma } from "@/server/db/prisma";
import {
  addressKey, audit, consumeSecondFactor, getAdminSession, lockedForMs, lockedOut, recordFailures, startSession, totpContext,
} from "@/server/services/admin-auth";

/**
 * Admin account management (ADR-031): password change and TOTP two-step verification, as in lanwarden. Every change
 * needs the current password (and the current code where MFA is on), is throttled like the login, is audited, and
 * signs out every other session.
 */

type Failure = { ok: false; error: string };
const SIGNED_OUT: Failure = { ok: false, error: "Your session has ended. Log in again." };

export interface MfaStatus {
  enabled: boolean;
  /** The TOTP secret is encrypted with ENCRYPTION_KEYS; without valid keys MFA cannot be turned on. */
  available: boolean;
  recoveryCodesLeft: number;
}

function mfaAvailable(): boolean {
  try {
    parseKeyRing(getEnv().ENCRYPTION_KEYS);
    return true;
  } catch {
    return false;
  }
}

export async function getMfaStatus(): Promise<MfaStatus | null> {
  const identity = await getAdminSession();
  if (!identity) return null;
  const admin = await prisma.adminUser.findUniqueOrThrow({ where: { id: identity.id } });
  return { enabled: admin.totpEnabled, available: mfaAvailable(), recoveryCodesLeft: admin.recoveryCodes.length };
}

/** The logged-in admin with throttling keys, refusing while locked out. */
async function currentAdmin() {
  const identity = await getAdminSession();
  if (!identity) return SIGNED_OUT;
  const admin = await prisma.adminUser.findUniqueOrThrow({ where: { id: identity.id } });
  const keys: Array<[string, ThrottlePolicy]> = [
    [await addressKey(), ADDRESS_POLICY],
    [`user:${admin.username.toLowerCase()}`, USERNAME_POLICY],
  ];
  const wait = await lockedForMs(keys.map(([key]) => key));
  if (wait > 0) return lockedOut(wait);
  return { ok: true as const, admin, keys, actor: `admin:${admin.username}` };
}

type Admin = Exclude<Awaited<ReturnType<typeof currentAdmin>>, Failure>;

async function checkPassword(ctx: Admin, password: string, action: string): Promise<Failure | null> {
  if (await verifyPassword(password, ctx.admin.passwordHash)) return null;
  await recordFailures(ctx.keys);
  await audit(ctx.actor, action, "REJECTED");
  return { ok: false, error: "Your current password is incorrect." };
}

async function checkCode(ctx: Admin, code: string, action: string): Promise<Failure | null> {
  if (await consumeSecondFactor(ctx.admin, code)) return null;
  await recordFailures(ctx.keys);
  await audit(ctx.actor, action, "REJECTED");
  return { ok: false, error: "That code is not valid." };
}

export async function changeAdminPassword(currentPassword: string, newPassword: string): Promise<{ ok: true } | Failure> {
  const ctx = await currentAdmin();
  if (!ctx.ok) return ctx;
  const wrong = await checkPassword(ctx, currentPassword, "admin.password.change");
  if (wrong) return wrong;
  if (newPassword === currentPassword) return { ok: false, error: "The new password must be different from the current one." };
  await prisma.adminUser.update({ where: { id: ctx.admin.id }, data: { passwordHash: await hashPassword(newPassword) } });
  await startSession(ctx.admin.id, { revokeOthers: true });
  await audit(ctx.actor, "admin.password.change", "SUCCESS");
  return { ok: true };
}

/** Step 1 of turning MFA on: a new secret to scan. Nothing is enforced until a code from it is confirmed. */
export async function startMfaEnrolment(password: string): Promise<{ ok: true; secret: string; uri: string } | Failure> {
  if (!mfaAvailable()) return { ok: false, error: "Set ENCRYPTION_KEYS on the server to turn on two-step verification." };
  const ctx = await currentAdmin();
  if (!ctx.ok) return ctx;
  if (ctx.admin.totpEnabled) return { ok: false, error: "Two-step verification is already on." };
  const wrong = await checkPassword(ctx, password, "admin.mfa.enable");
  if (wrong) return wrong;
  const secret = newTotpSecret();
  await prisma.adminUser.update({
    where: { id: ctx.admin.id },
    data: { totpSecretEnc: encrypt(secret, totpContext(ctx.admin.id)), totpLastStep: null },
  });
  return { ok: true, secret, uri: otpauthUri(secret, ctx.admin.username) };
}

/** Step 2: confirm a code from the app; returns the recovery codes, shown once. */
export async function confirmMfaEnrolment(code: string): Promise<{ ok: true; recoveryCodes: string[] } | Failure> {
  const ctx = await currentAdmin();
  if (!ctx.ok) return ctx;
  if (ctx.admin.totpEnabled) return { ok: false, error: "Two-step verification is already on." };
  if (!ctx.admin.totpSecretEnc) return { ok: false, error: "Start again: enter your password first." };
  let step: number | null = null;
  try {
    step = verifyTotp(decrypt(ctx.admin.totpSecretEnc, totpContext(ctx.admin.id)), code, null);
  } catch {
    return { ok: false, error: "Start again: the setup could not be read." };
  }
  if (step === null) {
    await recordFailures(ctx.keys);
    return { ok: false, error: "That code is not valid. Check the time on your phone and try again." };
  }
  const recoveryCodes = newRecoveryCodes();
  await prisma.adminUser.update({
    where: { id: ctx.admin.id },
    data: { totpEnabled: true, totpLastStep: step, recoveryCodes: await Promise.all(recoveryCodes.map((c) => hashRecoveryCode(c, ctx.admin.id))) },
  });
  await startSession(ctx.admin.id, { revokeOthers: true });
  await audit(ctx.actor, "admin.mfa.enable", "SUCCESS");
  return { ok: true, recoveryCodes };
}

export async function disableMfa(password: string, code: string): Promise<{ ok: true } | Failure> {
  const ctx = await currentAdmin();
  if (!ctx.ok) return ctx;
  if (!ctx.admin.totpEnabled) return { ok: false, error: "Two-step verification is already off." };
  const failed = (await checkPassword(ctx, password, "admin.mfa.disable")) ?? (await checkCode(ctx, code, "admin.mfa.disable"));
  if (failed) return failed;
  await prisma.adminUser.update({
    where: { id: ctx.admin.id },
    data: { totpEnabled: false, totpSecretEnc: null, totpLastStep: null, recoveryCodes: [] },
  });
  await startSession(ctx.admin.id, { revokeOthers: true });
  await audit(ctx.actor, "admin.mfa.disable", "SUCCESS");
  return { ok: true };
}

/** Replaces every recovery code; the old ones stop working. */
export async function regenerateRecoveryCodes(password: string, code: string): Promise<{ ok: true; recoveryCodes: string[] } | Failure> {
  const ctx = await currentAdmin();
  if (!ctx.ok) return ctx;
  if (!ctx.admin.totpEnabled) return { ok: false, error: "Turn on two-step verification first." };
  const failed =
    (await checkPassword(ctx, password, "admin.mfa.recovery-codes")) ?? (await checkCode(ctx, code, "admin.mfa.recovery-codes"));
  if (failed) return failed;
  const recoveryCodes = newRecoveryCodes();
  await prisma.adminUser.update({ where: { id: ctx.admin.id }, data: { recoveryCodes: await Promise.all(recoveryCodes.map((c) => hashRecoveryCode(c, ctx.admin.id))) } });
  await audit(ctx.actor, "admin.mfa.recovery-codes", "SUCCESS");
  return { ok: true, recoveryCodes };
}
