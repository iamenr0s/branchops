import { beforeEach, describe, expect, it, vi } from "vitest";
import { ADMIN_COOKIE } from "@/lib/auth/admin-cookie";
import {
  adminLoginAction, adminLogoutAction, cancelMfaLoginAction, changePasswordAction, confirmMfaAction, disableMfaAction,
  mfaLoginAction, regenerateCodesAction, setupAdminAction, startMfaAction,
} from "@/server/actions/admin";
import { totpCode } from "@/lib/auth/totp";
import { db, jar, resetAdminDb } from "../fixtures/admin-db";

const env = vi.hoisted(() => {
  const keys = `test:${Buffer.alloc(32, 7).toString("base64")}`;
  process.env.ENCRYPTION_KEYS = keys;
  return { ENCRYPTION_KEYS: keys, POLL_INTERVAL_SECONDS: 300 };
});
const mocks = vi.hoisted(() => ({
  demoOnly: true,
  revalidatePath: vi.fn(),
  signOut: vi.fn(),
  githubUser: null as { user: { name: string } } | null,
}));

class Redirect extends Error {
  constructor(readonly url: string) {
    super(`redirect ${url}`);
  }
}

vi.mock("@/lib/env", () => ({ getEnv: () => env, isDemoOnly: () => mocks.demoOnly }));
vi.mock("@/server/db/prisma", async () => ({ prisma: (await import("../fixtures/admin-db")).fakePrisma }));
vi.mock("next/headers", async () => {
  const { fakeCookies, fakeHeaders } = await import("../fixtures/admin-db");
  return { cookies: fakeCookies, headers: fakeHeaders };
});
vi.mock("next/navigation", () => ({
  redirect: (url: string) => {
    throw new Redirect(url);
  },
}));
vi.mock("next/cache", () => ({ revalidatePath: mocks.revalidatePath }));
vi.mock("@/server/auth", () => ({ auth: async () => mocks.githubUser, signOut: mocks.signOut }));
vi.mock("@/server/context", () => ({ DEMO_COOKIE: "prcc_demo" }));

const PASSWORD = "correct horse battery staple";
const form = (fields: Record<string, string>) => {
  const f = new FormData();
  for (const [k, v] of Object.entries(fields)) f.set(k, v);
  return f;
};
/** Runs an action that should redirect and returns where it went. */
async function redirectOf(run: () => Promise<unknown>): Promise<string> {
  const err = await run().then(() => null, (e: unknown) => e);
  if (!(err instanceof Redirect)) throw new Error(`expected a redirect, got ${String(err)}`);
  return err.url;
}
const setUp = () => redirectOf(() => setupAdminAction(null, form({ username: "root", password: PASSWORD, confirm: PASSWORD })));

beforeEach(() => {
  resetAdminDb();
  mocks.demoOnly = true;
  mocks.githubUser = null;
  vi.clearAllMocks();
});

describe("setup and login forms", () => {
  it("validates the setup form and keeps the typed username", async () => {
    expect(await setupAdminAction(null, form({ username: "root", password: "short", confirm: "short" }))).toEqual({
      error: "Passwords need at least 12 characters.",
      username: "root",
    });
    expect(await setupAdminAction(null, form({ username: "root", password: PASSWORD, confirm: "different password" }))).toEqual({
      error: "The two passwords don't match.",
      username: "root",
    });
    expect(db.admins).toHaveLength(0);
  });

  it("goes to the dashboard in demo-only mode, or to GitHub sign-in otherwise", async () => {
    expect(await setUp()).toBe("/");
    mocks.demoOnly = false;
    jar.clear();
    expect(await redirectOf(() => adminLoginAction(null, form({ username: "root", password: PASSWORD })))).toBe("/sign-in");
  });

  it("returns service errors as form state", async () => {
    await setUp();
    expect(await setupAdminAction(null, form({ username: "other", password: PASSWORD, confirm: PASSWORD }))).toEqual({
      error: "An admin account already exists. Log in instead.",
      username: "other",
    });
    expect(await adminLoginAction(null, form({ username: "root", password: "wrong password" }))).toEqual({
      error: "Incorrect username or password.",
      username: "root",
    });
    expect(await adminLoginAction(null, form({ username: "", password: "" }))).toEqual({ error: "Enter the username.", username: "" });
  });

  it("sends a two-step login back to the sign-in page for the code", async () => {
    await setUp();
    Object.assign(db.admins[0]!, { totpEnabled: true, recoveryCodes: [] });
    jar.clear();
    expect(await redirectOf(() => adminLoginAction(null, form({ username: "root", password: PASSWORD })))).toBe("/sign-in");
    expect(await mfaLoginAction(null, form({ code: " " }))).toEqual({ error: "Enter the code.", username: "" });
    expect(await mfaLoginAction(null, form({ code: "123456" }))).toEqual({ error: "That code is not valid.", username: "" });
    expect(await redirectOf(() => cancelMfaLoginAction())).toBe("/sign-in");
    expect(jar.has(ADMIN_COOKIE)).toBe(false);
  });

  it("finishes a two-step login with the authenticator code", async () => {
    vi.useFakeTimers({ now: new Date("2026-12-01T10:00:00Z"), toFake: ["Date"] });
    try {
      await setUp();
      const start = await startMfaAction(PASSWORD);
      if (!start.ok) throw new Error(start.error);
      expect(await confirmMfaAction(totpCode(start.secret))).toMatchObject({ ok: true });
      vi.setSystemTime(Date.now() + 30_000); // a code is accepted once: the login needs the next one

      for (const [demoOnly, to] of [[true, "/"], [false, "/sign-in"]] as const) {
        mocks.demoOnly = demoOnly;
        jar.clear();
        expect(await redirectOf(() => adminLoginAction(null, form({ username: "root", password: PASSWORD })))).toBe("/sign-in");
        expect(await redirectOf(() => mfaLoginAction(null, form({ code: totpCode(start.secret) })))).toBe(to);
        expect(jar.has(ADMIN_COOKIE)).toBe(true);
        expect(db.sessions.at(-1)).toMatchObject({ mfaPending: false });
        vi.setSystemTime(Date.now() + 30_000);
      }
    } finally {
      vi.useRealTimers();
    }
  });

  it("refuses a login before any admin exists, with the usual message", async () => {
    expect(await adminLoginAction(null, form({ username: "root", password: PASSWORD }))).toEqual({
      error: "Incorrect username or password.",
      username: "root",
    });
    expect(jar.has(ADMIN_COOKIE)).toBe(false);
  });
});

describe("account settings actions", () => {
  beforeEach(setUp);

  it("validates the password change form before calling the service", async () => {
    expect(await changePasswordAction(null, form({ currentPassword: PASSWORD, password: "another long password", confirm: "nope" }))).toEqual({
      ok: false,
      error: "The two new passwords don't match.",
    });
    expect(await changePasswordAction(null, form({ currentPassword: PASSWORD, password: "another long password", confirm: "another long password" }))).toEqual({
      ok: true,
    });
  });

  it("validates two-step inputs and revalidates the settings page only on success", async () => {
    expect(await startMfaAction("")).toEqual({ ok: false, error: "Enter your current password." });
    expect(await confirmMfaAction("")).toEqual({ ok: false, error: "Enter the code." });
    expect(await disableMfaAction("", "123456")).toEqual({ ok: false, error: "Enter your current password." });
    expect(await disableMfaAction(PASSWORD, "")).toEqual({ ok: false, error: "Enter the code." });
    expect(await regenerateCodesAction("", "123456")).toEqual({ ok: false, error: "Enter your current password." });
    expect(await regenerateCodesAction(PASSWORD, "x".repeat(65))).toEqual({ ok: false, error: "That code is too long." });
    expect(await confirmMfaAction("123456")).toMatchObject({ ok: false });
    expect(await disableMfaAction(PASSWORD, "123456")).toMatchObject({ ok: false });
    expect(await regenerateCodesAction(PASSWORD, "123456")).toMatchObject({ ok: false });
    expect(mocks.revalidatePath).not.toHaveBeenCalled();
    expect(await startMfaAction(PASSWORD)).toMatchObject({ ok: true });
  });

  it("revalidates the settings page after enrolling, regenerating codes and turning two-step off", async () => {
    vi.useFakeTimers({ now: new Date("2026-12-01T10:00:00Z"), toFake: ["Date"] });
    try {
      const start = await startMfaAction(PASSWORD);
      if (!start.ok) throw new Error(start.error);
      // Each code is accepted once, so every step moves to the next 30-second window.
      const nextCode = () => {
        vi.setSystemTime(Date.now() + 30_000);
        return totpCode(start.secret);
      };
      expect(await confirmMfaAction(nextCode())).toMatchObject({ ok: true });
      expect(await regenerateCodesAction(PASSWORD, nextCode())).toMatchObject({ ok: true, recoveryCodes: expect.any(Array) });
      expect(await disableMfaAction(PASSWORD, nextCode())).toEqual({ ok: true });
      expect(mocks.revalidatePath.mock.calls).toEqual([["/settings/admin"], ["/settings/admin"], ["/settings/admin"]]);
      expect(db.admins[0]).toMatchObject({ totpEnabled: false });
    } finally {
      vi.useRealTimers();
    }
  });
});

describe("logout", () => {
  it("ends the admin session and the demo choice", async () => {
    await setUp();
    jar.set("prcc_demo", "1");
    expect(await redirectOf(() => adminLogoutAction())).toBe("/sign-in");
    expect(jar.size).toBe(0);
    expect(db.sessions).toHaveLength(0);
    expect(mocks.signOut).not.toHaveBeenCalled();
  });

  it("also signs out of GitHub when signed in", async () => {
    await setUp();
    mocks.githubUser = { user: { name: "octocat" } };
    await redirectOf(() => adminLogoutAction());
    expect(mocks.signOut).toHaveBeenCalledWith({ redirectTo: "/sign-in" });
  });
});
