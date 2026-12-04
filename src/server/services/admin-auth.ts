import "server-only";
import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { cookies, headers } from "next/headers";
import { cache } from "react";
import { Prisma } from "@/generated/prisma/client";
import { ADMIN_COOKIE } from "@/lib/auth/admin-cookie";
import { ADDRESS_POLICY, recordFailure, retryAfterMs, USERNAME_POLICY, type ThrottlePolicy } from "@/lib/auth/lockout";
import { dummyPasswordHash, hashPassword, verifyPassword } from "@/lib/crypto/password";
import { getEnv } from "@/lib/env";
import { prisma } from "@/server/db/prisma";

/**
 * The instance admin login (ADR-031): one local account that gates every page, API and action, in demo and live mode,
 * before any GitHub sign-in. Sessions are random tokens in an httpOnly cookie; only their SHA-256 is stored.
 */

const SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000;

export type AdminAuthResult = { ok: true } | { ok: false; error: string };

export interface AdminIdentity {
  id: string;
  username: string;
}

const sha256 = (value: string) => createHash("sha256").update(value).digest();

/** Secure cookies only when the browser is on HTTPS: self-hosted instances may be served over plain HTTP (ADR-029). */
export async function isHttps(): Promise<boolean> {
  const origin = (await headers()).get("origin");
  try {
    return origin !== null && new URL(origin).protocol === "https:";
  } catch {
    return false;
  }
}

/** The admin logged in on this request, or null. Cached per request. */
export const getAdminSession = cache(async (): Promise<AdminIdentity | null> => {
  const token = (await cookies()).get(ADMIN_COOKIE)?.value;
  if (!token) return null;
  const session = await prisma.adminSession.findUnique({
    where: { tokenHash: sha256(token).toString("hex") },
    select: { expiresAt: true, admin: { select: { id: true, username: true } } },
  });
  if (!session || session.expiresAt <= new Date()) return null;
  return session.admin;
});

export async function adminExists(): Promise<boolean> {
  return (await prisma.adminUser.count()) > 0;
}

export function setupTokenRequired(): boolean {
  return Boolean(getEnv().ADMIN_SETUP_TOKEN);
}

/**
 * Best-effort client address for throttling: the entry the nearest proxy appended to X-Forwarded-For. A client that
 * reaches the app directly can forge it, which only weakens the per-address limit; the per-username limit still holds.
 */
async function addressKey(): Promise<string> {
  const h = await headers();
  const forwarded = h.get("x-forwarded-for")?.split(",").map((s) => s.trim()).filter(Boolean);
  return `ip:${forwarded?.at(-1) ?? h.get("x-real-ip") ?? "unknown"}`;
}

async function lockedForMs(keys: string[]): Promise<number> {
  const rows = await prisma.loginThrottle.findMany({ where: { key: { in: keys } } });
  const now = new Date();
  return Math.max(0, ...rows.map((row) => retryAfterMs(row, now)));
}

// shortcut: read-then-write per key, so simultaneous failures can be undercounted by a few; lock the row if that matters.
async function recordFailures(entries: Array<[key: string, policy: ThrottlePolicy]>): Promise<void> {
  const now = new Date();
  for (const [key, policy] of entries) {
    const next = recordFailure(await prisma.loginThrottle.findUnique({ where: { key } }), policy, now);
    await prisma.loginThrottle.upsert({ where: { key }, create: { key, ...next }, update: next });
  }
}

function lockedOut(ms: number): AdminAuthResult {
  return { ok: false, error: `Too many failed attempts. Try again in ${Math.ceil(ms / 1000)} seconds.` };
}

async function audit(actor: string, action: string, result: "SUCCESS" | "FAILURE" | "REJECTED"): Promise<void> {
  await prisma.auditLog.create({ data: { actor, action, target: "instance", result } });
}

async function startSession(adminId: string): Promise<void> {
  const token = randomBytes(32).toString("base64url");
  const expiresAt = new Date(Date.now() + SESSION_TTL_MS);
  await prisma.adminSession.create({ data: { tokenHash: sha256(token).toString("hex"), adminId, expiresAt } });
  await prisma.adminSession.deleteMany({ where: { expiresAt: { lt: new Date() } } });
  // Lax, not Strict: the GitHub OAuth callback is a cross-site navigation and must carry the admin session.
  (await cookies()).set(ADMIN_COOKIE, token, { httpOnly: true, sameSite: "lax", secure: await isHttps(), path: "/", expires: expiresAt });
}

/** First-run setup. Refused once an admin exists; needs ADMIN_SETUP_TOKEN when that is set. */
export async function createFirstAdmin(input: { username: string; password: string; setupToken?: string }): Promise<AdminAuthResult> {
  const address = await addressKey();
  const wait = await lockedForMs([address]);
  if (wait > 0) return lockedOut(wait);
  const expected = getEnv().ADMIN_SETUP_TOKEN;
  if (expected && !timingSafeEqual(sha256(input.setupToken ?? ""), sha256(expected))) {
    await recordFailures([[address, ADDRESS_POLICY]]);
    await audit("anonymous", "admin.setup", "REJECTED");
    return { ok: false, error: "That setup token is incorrect." };
  }
  if (await adminExists()) return { ok: false, error: "An admin account already exists. Log in instead." };
  try {
    const admin = await prisma.adminUser.create({ data: { username: input.username, passwordHash: await hashPassword(input.password) } });
    await startSession(admin.id);
    await audit(`admin:${admin.username}`, "admin.setup", "SUCCESS");
    return { ok: true };
  } catch (err) {
    // The unique singleton column makes a concurrent second setup fail here.
    if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002") {
      return { ok: false, error: "An admin account already exists. Log in instead." };
    }
    throw err;
  }
}

export async function loginAdmin(username: string, password: string): Promise<AdminAuthResult> {
  const keys: Array<[string, ThrottlePolicy]> = [
    [await addressKey(), ADDRESS_POLICY],
    [`user:${username.toLowerCase()}`, USERNAME_POLICY],
  ];
  const wait = await lockedForMs(keys.map(([key]) => key));
  if (wait > 0) return lockedOut(wait);
  const admin = await prisma.adminUser.findFirst();
  // Always run scrypt, so an unknown username takes as long as a wrong password.
  const passwordMatches = await verifyPassword(password, admin?.passwordHash ?? (await dummyPasswordHash()));
  if (!admin || !passwordMatches || admin.username !== username) {
    await recordFailures(keys);
    // The typed username is not logged: people sometimes type their password into it.
    await audit("anonymous", "admin.login", "FAILURE");
    return { ok: false, error: "Incorrect username or password." };
  }
  await prisma.loginThrottle.deleteMany({ where: { key: { in: keys.map(([key]) => key) } } });
  await startSession(admin.id);
  await audit(`admin:${admin.username}`, "admin.login", "SUCCESS");
  return { ok: true };
}

export async function endAdminSession(): Promise<void> {
  const store = await cookies();
  const token = store.get(ADMIN_COOKIE)?.value;
  if (token) await prisma.adminSession.deleteMany({ where: { tokenHash: sha256(token).toString("hex") } });
  store.delete(ADMIN_COOKIE);
}
