import "server-only";
import { randomBytes, scrypt, timingSafeEqual } from "node:crypto";

// scrypt N=2^15, r=8, p=1: about 32 MiB per hash. Below OWASP's 2^17 to keep memory bounded under concurrent attempts
// on small self-hosted machines; lockouts cap online guessing (ADR-031).
const LOG_N = 15;
const R = 8;
const P = 1;
const KEY_LENGTH = 64;
const MAX_MEMORY = 128 * 1024 * 1024;

function derive(password: string, salt: Buffer, logN: number, r: number, p: number, length: number): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    scrypt(password.normalize("NFKC"), salt, length, { N: 2 ** logN, r, p, maxmem: MAX_MEMORY }, (err, key) =>
      err ? reject(err) : resolve(key),
    );
  });
}

/** `scrypt$<log2 N>$<r>$<p>$<salt>$<key>`, base64 salt and key; parameters are stored so they can be raised later. */
export async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(16);
  const key = await derive(password, salt, LOG_N, R, P, KEY_LENGTH);
  return ["scrypt", LOG_N, R, P, salt.toString("base64"), key.toString("base64")].join("$");
}

export async function verifyPassword(password: string, stored: string): Promise<boolean> {
  const [scheme, logNText, rText, pText, saltText, keyText, ...rest] = stored.split("$");
  if (scheme !== "scrypt" || saltText === undefined || keyText === undefined || rest.length > 0) return false;
  const [logN, r, p] = [logNText, rText, pText].map(Number) as [number, number, number];
  // Bounds keep a corrupted hash from asking scrypt for unbounded work.
  if (![logN, r, p].every(Number.isInteger) || logN < 10 || logN > 20 || r < 1 || r > 32 || p < 1 || p > 16) return false;
  // OpenSSL's scrypt needs 128·r·(N + 2 + p) bytes; above maxmem it throws instead of answering.
  if (128 * r * (2 ** logN + 2 + p) > MAX_MEMORY) return false;
  // OpenSSL also requires N < 2^(16·r) (only bites at r = 1), and throws the same way when it is not met.
  if (logN >= 16 * r) return false;
  const expected = Buffer.from(keyText, "base64");
  if (expected.length < 32) return false;
  const key = await derive(password, Buffer.from(saltText, "base64"), logN, r, p, expected.length);
  return timingSafeEqual(key, expected);
}

/**
 * Recovery codes (80 random bits each): scrypt N=2^14 (about 16 MiB) salted with the admin's id. Deterministic per admin,
 * so a code is still found by an exact match in the database, while a leaked table costs a slow hash per guess.
 */
export async function hashRecoveryCode(code: string, adminId: string): Promise<string> {
  const key = await derive(code.replace(/[\s-]/g, "").toLowerCase(), Buffer.from(`recovery-code:${adminId}`), 14, 8, 1, 32);
  return key.toString("hex");
}

let dummy: Promise<string> | null = null;
/** A real hash of a random password: checking against it makes an unknown username cost the same as a wrong password. */
export function dummyPasswordHash(): Promise<string> {
  dummy ??= hashPassword(randomBytes(24).toString("base64"));
  return dummy;
}
