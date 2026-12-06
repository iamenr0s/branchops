import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ADMIN_COOKIE } from "@/lib/auth/admin-cookie";
import { totpCode } from "@/lib/auth/totp";
import {
  changeAdminPassword, confirmMfaEnrolment, disableMfa, getMfaStatus, regenerateRecoveryCodes, startMfaEnrolment,
} from "@/server/services/admin-account";
import { completeMfaLogin, createFirstAdmin, getAdminSession, loginAdmin } from "@/server/services/admin-auth";
import { db, jar, resetAdminDb } from "../fixtures/admin-db";

const env = vi.hoisted(() => {
  const keys = `test:${Buffer.alloc(32, 7).toString("base64")}`;
  process.env.ENCRYPTION_KEYS = keys; // read lazily by lib/crypto/encryption
  return { ENCRYPTION_KEYS: keys as string | undefined, POLL_INTERVAL_SECONDS: 300 };
});
vi.mock("@/lib/env", () => ({ getEnv: () => env }));
vi.mock("@/server/db/prisma", async () => ({ prisma: (await import("../fixtures/admin-db")).fakePrisma }));
vi.mock("next/headers", async () => {
  const { fakeCookies, fakeHeaders } = await import("../fixtures/admin-db");
  return { cookies: fakeCookies, headers: fakeHeaders };
});

const PASSWORD = "correct horse battery staple";
const SIGNED_OUT = { ok: false, error: "Your session has ended. Log in again." };
const nextStep = () => vi.setSystemTime(Date.now() + 30_000);

beforeEach(async () => {
  resetAdminDb();
  env.ENCRYPTION_KEYS = process.env.ENCRYPTION_KEYS;
  vi.useFakeTimers({ toFake: ["Date"] });
  expect(await createFirstAdmin({ username: "root", password: PASSWORD })).toEqual({ ok: true });
  db.audit = [];
});
afterEach(() => vi.useRealTimers());

/** Turns two-step verification on through the real enrolment flow; returns the secret and recovery codes. */
async function enrol(): Promise<{ secret: string; recoveryCodes: string[] }> {
  const started = await startMfaEnrolment(PASSWORD);
  if (!started.ok) throw new Error(started.error);
  const confirmed = await confirmMfaEnrolment(totpCode(started.secret));
  if (!confirmed.ok) throw new Error(confirmed.error);
  nextStep(); // the enrolment code's step is used up
  return { secret: started.secret, recoveryCodes: confirmed.recoveryCodes };
}

describe("every change needs a signed-in admin", () => {
  it.each([
    ["changeAdminPassword", () => changeAdminPassword(PASSWORD, "another long password")],
    ["startMfaEnrolment", () => startMfaEnrolment(PASSWORD)],
    ["confirmMfaEnrolment", () => confirmMfaEnrolment("123456")],
    ["disableMfa", () => disableMfa(PASSWORD, "123456")],
    ["regenerateRecoveryCodes", () => regenerateRecoveryCodes(PASSWORD, "123456")],
  ])("%s refuses without a session", async (_name, call) => {
    jar.clear();
    expect(await call()).toEqual(SIGNED_OUT);
  });

  it("reports no MFA status without a session", async () => {
    jar.clear();
    expect(await getMfaStatus()).toBeNull();
  });

  it("refuses while the admin is locked out", async () => {
    for (let i = 0; i < 5; i++) await changeAdminPassword("wrong", "another long password");
    expect(await changeAdminPassword(PASSWORD, "another long password")).toMatchObject({ error: expect.stringMatching(/^Too many failed attempts/) });
  });
});

describe("password change", () => {
  it("needs the current password, audits a wrong one and throttles it", async () => {
    expect(await changeAdminPassword("wrong", "another long password")).toEqual({ ok: false, error: "Your current password is incorrect." });
    expect(db.audit).toEqual([{ actor: "admin:root", action: "admin.password.change", target: "instance", result: "REJECTED" }]);
    expect(db.throttles.get("user:root")?.failures).toBe(1);
  });

  it("refuses the same password", async () => {
    expect(await changeAdminPassword(PASSWORD, PASSWORD)).toEqual({ ok: false, error: "The new password must be different from the current one." });
  });

  it("changes it, signs out every other session and keeps this one", async () => {
    const otherBrowser = db.sessions[0]!.tokenHash;
    expect(await changeAdminPassword(PASSWORD, "another long password")).toEqual({ ok: true });
    expect(db.sessions.map((s) => s.tokenHash)).not.toContain(otherBrowser);
    expect(await getAdminSession()).toMatchObject({ username: "root" });
    expect(await loginAdmin("root", PASSWORD)).toMatchObject({ ok: false });
    expect(await loginAdmin("root", "another long password")).toMatchObject({ ok: true });
    expect(db.audit.filter((e) => e.result === "SUCCESS").map((e) => e.action)).toContain("admin.password.change");
  });
});

describe("two-step verification", () => {
  it("cannot start without ENCRYPTION_KEYS", async () => {
    env.ENCRYPTION_KEYS = undefined;
    expect(await startMfaEnrolment(PASSWORD)).toEqual({ ok: false, error: "Set ENCRYPTION_KEYS on the server to turn on two-step verification." });
    expect(await getMfaStatus()).toEqual({ enabled: false, available: false, recoveryCodesLeft: 0 });
  });

  it("needs the password to start, and stores the secret only encrypted", async () => {
    expect(await startMfaEnrolment("wrong")).toEqual({ ok: false, error: "Your current password is incorrect." });
    const started = await startMfaEnrolment(PASSWORD);
    expect(started).toMatchObject({ ok: true, uri: expect.stringMatching(/^otpauth:\/\/totp\/BranchOps%3Aroot\?secret=/) });
    expect(db.admins[0]!.totpSecretEnc).not.toContain((started as { secret: string }).secret);
    expect(db.admins[0]!.totpEnabled).toBe(false); // nothing enforced until a code is confirmed
  });

  it("confirms only with a code from the new secret", async () => {
    expect(await confirmMfaEnrolment("123456")).toEqual({ ok: false, error: "Start again: enter your password first." });
    await startMfaEnrolment(PASSWORD);
    expect(await confirmMfaEnrolment("000000")).toMatchObject({ ok: false, error: expect.stringContaining("That code is not valid") });
    db.admins[0]!.totpSecretEnc = "v1.gone.a.b.c";
    expect(await confirmMfaEnrolment("000000")).toEqual({ ok: false, error: "Start again: the setup could not be read." });
  });

  it("turns on with ten single-use recovery codes, stored only as hashes, and signs out other sessions", async () => {
    const otherBrowser = db.sessions[0]!.tokenHash;
    const { recoveryCodes } = await enrol();
    expect(recoveryCodes).toHaveLength(10);
    expect(db.admins[0]!.recoveryCodes).not.toContain(recoveryCodes[0]);
    expect(db.sessions.map((s) => s.tokenHash)).not.toContain(otherBrowser);
    expect(await getMfaStatus()).toEqual({ enabled: true, available: true, recoveryCodesLeft: 10 });
    expect(await startMfaEnrolment(PASSWORD)).toEqual({ ok: false, error: "Two-step verification is already on." });
    expect(await confirmMfaEnrolment("123456")).toEqual({ ok: false, error: "Two-step verification is already on." });
    expect(db.audit.map((e) => `${e.action}:${e.result}`)).toContain("admin.mfa.enable:SUCCESS");
  });

  it("is then required at login", async () => {
    const { secret } = await enrol();
    jar.clear();
    expect(await loginAdmin("root", PASSWORD)).toEqual({ ok: true, mfaRequired: true });
    expect(await completeMfaLogin(totpCode(secret))).toEqual({ ok: true });
  });

  it("turns off only with the password and a valid code", async () => {
    expect(await disableMfa(PASSWORD, "123456")).toEqual({ ok: false, error: "Two-step verification is already off." });
    const { secret } = await enrol();
    expect(await disableMfa("wrong", totpCode(secret))).toEqual({ ok: false, error: "Your current password is incorrect." });
    expect(await disableMfa(PASSWORD, "000000")).toEqual({ ok: false, error: "That code is not valid." });
    expect(await disableMfa(PASSWORD, totpCode(secret))).toEqual({ ok: true });
    expect(db.admins[0]).toMatchObject({ totpEnabled: false, totpSecretEnc: null, recoveryCodes: [] });
  });

  it("replaces every recovery code, so the old ones stop working", async () => {
    expect(await regenerateRecoveryCodes(PASSWORD, "123456")).toEqual({ ok: false, error: "Turn on two-step verification first." });
    const { recoveryCodes: old } = await enrol();
    const res = await regenerateRecoveryCodes(PASSWORD, old[0]!);
    expect(res).toMatchObject({ ok: true, recoveryCodes: expect.any(Array) });
    const fresh = (res as { recoveryCodes: string[] }).recoveryCodes;
    expect(fresh).not.toContain(old[1]);
    expect(await regenerateRecoveryCodes(PASSWORD, old[1]!)).toEqual({ ok: false, error: "That code is not valid." });
    expect(await regenerateRecoveryCodes(PASSWORD, fresh[0]!)).toMatchObject({ ok: true });
    expect(jar.has(ADMIN_COOKIE)).toBe(true);
  });
});
