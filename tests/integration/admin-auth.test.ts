import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ADMIN_COOKIE } from "@/lib/auth/admin-cookie";
import { totpCode } from "@/lib/auth/totp";
import { hashRecoveryCode } from "@/lib/crypto/password";
import { encrypt } from "@/lib/crypto/encryption";
import {
  addressKey, completeMfaLogin, createFirstAdmin, endAdminSession, getAdminSession, hasPendingMfa, isHttps, loginAdmin, setupTokenRequired, totpContext,
} from "@/server/services/admin-auth";
import { db, fakePrisma, jar, request, resetAdminDb } from "../fixtures/admin-db";

const env = vi.hoisted(() => {
  const keys = `test:${Buffer.alloc(32, 7).toString("base64")}`;
  process.env.ENCRYPTION_KEYS = keys; // read lazily by lib/crypto/encryption
  return { ENCRYPTION_KEYS: keys as string | undefined, ADMIN_SETUP_TOKEN: undefined as string | undefined, POLL_INTERVAL_SECONDS: 300 };
});
vi.mock("@/lib/env", () => ({ getEnv: () => env }));
vi.mock("@/server/db/prisma", async () => ({ prisma: (await import("../fixtures/admin-db")).fakePrisma }));
vi.mock("next/headers", async () => {
  const { fakeCookies, fakeHeaders } = await import("../fixtures/admin-db");
  return { cookies: fakeCookies, headers: fakeHeaders };
});

const PASSWORD = "correct horse battery staple";

beforeEach(() => {
  resetAdminDb();
  env.ADMIN_SETUP_TOKEN = undefined;
  vi.useFakeTimers({ toFake: ["Date"] });
});
afterEach(() => vi.useRealTimers());

/** Moves the clock to the next 30-second step, since each TOTP step is accepted only once. */
const nextStep = () => vi.setSystemTime(Date.now() + 30_000);

async function setUpAdmin(): Promise<void> {
  expect(await createFirstAdmin({ username: "root", password: PASSWORD })).toEqual({ ok: true });
}

/** Turns two-step verification on directly in the table; returns the TOTP secret. */
async function enableTotp(recoveryCodes: string[] = []): Promise<string> {
  const secret = "JBSWY3DPEHPK3PXPJBSWY3DPEHPK3PXP";
  Object.assign(db.admins[0]!, {
    totpEnabled: true,
    totpSecretEnc: encrypt(secret, totpContext(db.admins[0]!.id)),
    recoveryCodes: await Promise.all(recoveryCodes.map((c) => hashRecoveryCode(c, db.admins[0]!.id))),
  });
  return secret;
}

describe("first-run setup", () => {
  it("creates the admin, signs them in and audits it", async () => {
    await setUpAdmin();
    expect(await getAdminSession()).toEqual({ id: "admin-1", username: "root" });
    expect(db.admins[0]!.passwordHash).not.toContain(PASSWORD);
    expect(db.audit).toEqual([{ actor: "admin:root", action: "admin.setup", target: "instance", result: "SUCCESS" }]);
  });

  it("is refused once an admin exists, including a concurrent second setup", async () => {
    const [a, b] = await Promise.all([
      createFirstAdmin({ username: "one", password: PASSWORD }),
      createFirstAdmin({ username: "two", password: PASSWORD }),
    ]);
    expect([a, b]).toContainEqual({ ok: false, error: "An admin account already exists. Log in instead." });
    expect(db.admins).toHaveLength(1);
    expect(await createFirstAdmin({ username: "three", password: PASSWORD })).toMatchObject({ ok: false });
  });

  it("needs ADMIN_SETUP_TOKEN when it is set, and throttles wrong guesses", async () => {
    env.ADMIN_SETUP_TOKEN = "s3t-up";
    expect(await createFirstAdmin({ username: "root", password: PASSWORD })).toEqual({ ok: false, error: "That setup token is incorrect." });
    expect(await createFirstAdmin({ username: "root", password: PASSWORD, setupToken: "nope" })).toMatchObject({ ok: false });
    expect(db.audit.map((e) => e.result)).toEqual(["REJECTED", "REJECTED"]);
    expect(db.throttles.get("ip:unknown")?.failures).toBe(2);
    expect(await createFirstAdmin({ username: "root", password: PASSWORD, setupToken: "s3t-up" })).toEqual({ ok: true });
  });

  it("reports whether a setup token is required", () => {
    expect(setupTokenRequired()).toBe(false);
    env.ADMIN_SETUP_TOKEN = "s3t-up";
    expect(setupTokenRequired()).toBe(true);
  });

  it("locks the address out after five wrong setup tokens, even for the right one", async () => {
    env.ADMIN_SETUP_TOKEN = "s3t-up";
    for (let i = 0; i < 5; i++) await createFirstAdmin({ username: "root", password: PASSWORD, setupToken: "nope" });
    expect(await createFirstAdmin({ username: "root", password: PASSWORD, setupToken: "s3t-up" })).toMatchObject({ ok: false, error: expect.stringMatching(/^Too many failed attempts/) });
    expect(db.admins).toHaveLength(0);
  });

  it("passes on database errors other than a concurrent setup", async () => {
    vi.spyOn(fakePrisma.adminUser, "create").mockRejectedValueOnce(new Error("database is down"));
    await expect(createFirstAdmin({ username: "root", password: PASSWORD })).rejects.toThrow("database is down");
    expect(jar.has(ADMIN_COOKIE)).toBe(false);
  });
});

describe("password login", () => {
  beforeEach(async () => {
    await setUpAdmin();
    jar.clear();
    db.sessions = [];
    db.audit = [];
  });

  it("signs in with the right username and password and clears earlier failures", async () => {
    await loginAdmin("root", "wrong password");
    expect(await loginAdmin("root", PASSWORD)).toEqual({ ok: true, mfaRequired: false });
    expect(await getAdminSession()).toMatchObject({ username: "root" });
    expect(db.throttles.size).toBe(0);
    expect(db.audit.at(-1)).toMatchObject({ actor: "admin:root", action: "admin.login", result: "SUCCESS" });
  });

  it.each([
    ["wrong password", "root", "not the password"],
    ["wrong username", "admin", PASSWORD],
  ])("refuses a %s without saying which, and never logs the typed username", async (_case, username, password) => {
    expect(await loginAdmin(username, password)).toEqual({ ok: false, error: "Incorrect username or password." });
    expect(await getAdminSession()).toBeNull();
    expect(db.audit).toEqual([{ actor: "anonymous", action: "admin.login", target: "instance", result: "FAILURE" }]);
  });

  it("locks the address out after five failures, even for the right password", async () => {
    for (let i = 0; i < 5; i++) await loginAdmin("root", "wrong");
    const res = await loginAdmin("root", PASSWORD);
    expect(res).toMatchObject({ ok: false, error: expect.stringMatching(/^Too many failed attempts\. Try again in \d+ seconds\.$/) });
    expect(await getAdminSession()).toBeNull();
  });

  it("refuses an expired session", async () => {
    await loginAdmin("root", PASSWORD);
    vi.setSystemTime(Date.now() + 8 * 24 * 60 * 60 * 1000);
    expect(await getAdminSession()).toBeNull();
  });

  it("logs out: the session row and the cookie are gone", async () => {
    await loginAdmin("root", PASSWORD);
    await endAdminSession();
    expect(jar.has(ADMIN_COOKIE)).toBe(false);
    expect(db.sessions).toHaveLength(0);
    await endAdminSession(); // no cookie: still fine
  });
});

describe("two-step login", () => {
  let secret: string;
  beforeEach(async () => {
    await setUpAdmin();
    secret = await enableTotp(["aaaa-bbbb-cccc-dddd"]);
    jar.clear();
    db.sessions = [];
    db.audit = [];
  });

  it("opens only a pending session after the password, then signs in with a TOTP code", async () => {
    expect(await loginAdmin("root", PASSWORD)).toEqual({ ok: true, mfaRequired: true });
    expect(await getAdminSession()).toBeNull();
    expect(await hasPendingMfa()).toBe(true);
    expect(await completeMfaLogin(totpCode(secret))).toEqual({ ok: true });
    expect(await getAdminSession()).toMatchObject({ username: "root" });
    expect(await hasPendingMfa()).toBe(false);
    expect(db.sessions).toHaveLength(1); // the pending session was replaced
  });

  it("accepts each TOTP code once", async () => {
    const code = totpCode(secret);
    await loginAdmin("root", PASSWORD);
    expect(await completeMfaLogin(code)).toEqual({ ok: true });
    await loginAdmin("root", PASSWORD);
    expect(await completeMfaLogin(code)).toEqual({ ok: false, error: "That code is not valid." });
    nextStep();
    expect(await completeMfaLogin(totpCode(secret))).toEqual({ ok: true });
  });

  it("accepts a recovery code once, in any case and with or without dashes", async () => {
    await loginAdmin("root", PASSWORD);
    expect(await completeMfaLogin("AAAABBBBCCCCDDDD")).toEqual({ ok: true });
    expect(db.admins[0]!.recoveryCodes).toEqual([]);
    await loginAdmin("root", PASSWORD);
    expect(await completeMfaLogin("aaaa-bbbb-cccc-dddd")).toEqual({ ok: false, error: "That code is not valid." });
  });

  it("refuses a wrong code, audits and throttles it", async () => {
    await loginAdmin("root", PASSWORD);
    expect(await completeMfaLogin("000000")).toEqual({ ok: false, error: "That code is not valid." });
    expect(db.audit.at(-1)).toMatchObject({ action: "admin.login.mfa", result: "FAILURE" });
    expect(db.throttles.get("user:root")?.failures).toBe(1);
  });

  it("locks out after five wrong codes, even for the right one", async () => {
    await loginAdmin("root", PASSWORD);
    for (let i = 0; i < 5; i++) await completeMfaLogin("000000");
    expect(await completeMfaLogin(totpCode(secret))).toMatchObject({ ok: false, error: expect.stringMatching(/^Too many failed attempts/) });
    expect(await getAdminSession()).toBeNull();
  });

  it("falls back to recovery codes only when the TOTP secret cannot be decrypted", async () => {
    db.admins[0]!.totpSecretEnc = "v1.gone.a.b.c";
    await loginAdmin("root", PASSWORD);
    expect(await completeMfaLogin(totpCode(secret))).toMatchObject({ ok: false });
    expect(await completeMfaLogin("aaaa-bbbb-cccc-dddd")).toEqual({ ok: true });
  });

  it("asks for the password again without a pending session, or after it expires", async () => {
    const expired = { ok: false, error: "The login expired. Enter your password again." };
    expect(await completeMfaLogin(totpCode(secret))).toEqual(expired);
    expect(await hasPendingMfa()).toBe(false);
    await loginAdmin("root", PASSWORD);
    vi.setSystemTime(Date.now() + 6 * 60 * 1000);
    expect(await hasPendingMfa()).toBe(false);
    expect(await completeMfaLogin(totpCode(secret))).toEqual(expired);
  });
});

describe("request helpers", () => {
  it.each([
    [{ "x-forwarded-for": "203.0.113.9, 10.0.0.2" }, "ip:10.0.0.2"],
    [{ "x-real-ip": "198.51.100.4" }, "ip:198.51.100.4"],
    [{}, "ip:unknown"],
  ])("throttles by the address the nearest proxy saw (%o)", async (headers, key) => {
    request.headers = new Headers(headers);
    expect(await addressKey()).toBe(key);
  });

  it.each([
    ["https://branchops.example", true],
    ["http://10.0.0.5:3000", false],
    ["not a url", false],
    [null, false],
  ])("marks cookies Secure only for an HTTPS origin (%s)", async (origin, secure) => {
    request.headers = new Headers(origin ? { origin } : {});
    expect(await isHttps()).toBe(secure);
  });

  it("stores only a hash of the session token", async () => {
    await setUpAdmin();
    const token = jar.get(ADMIN_COOKIE)!;
    expect(token.length).toBeGreaterThan(40);
    expect(db.sessions[0]!.tokenHash).not.toBe(token);
  });
});
