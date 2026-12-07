import { createHmac, randomBytes, scrypt, timingSafeEqual } from "node:crypto";

/** TOTP two-step verification (RFC 6238 over RFC 4226 HOTP, HMAC-SHA1, 6 digits, 30 s), as authenticator apps expect. */
export const DIGITS = 6;
const PERIOD_SECONDS = 30;
const BASE32 = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";

export function base32Encode(bytes: Buffer): string {
  let bits = 0;
  let value = 0;
  let out = "";
  for (const byte of bytes) {
    value = (value << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      out += BASE32[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) out += BASE32[(value << (5 - bits)) & 31];
  return out;
}

export function base32Decode(text: string): Buffer {
  const clean = text.replace(/[\s=]/g, "").toUpperCase();
  let bits = 0;
  let value = 0;
  const out: number[] = [];
  for (const char of clean) {
    const index = BASE32.indexOf(char);
    if (index < 0) throw new Error("Invalid base32");
    value = (value << 5) | index;
    bits += 5;
    if (bits >= 8) {
      out.push((value >>> (bits - 8)) & 255);
      bits -= 8;
    }
  }
  return Buffer.from(out);
}

/** A new 160-bit secret, base32 as authenticator apps expect. */
export function newTotpSecret(): string {
  return base32Encode(randomBytes(20));
}

export function hotp(key: Buffer, counter: number, digits = DIGITS): string {
  const message = Buffer.alloc(8);
  message.writeBigUInt64BE(BigInt(counter));
  const mac = createHmac("sha1", key).update(message).digest();
  const offset = mac[mac.length - 1]! & 0xf;
  return String((mac.readUInt32BE(offset) & 0x7fffffff) % 10 ** digits).padStart(digits, "0");
}

export const timeStep = (ms: number) => Math.floor(ms / 1000 / PERIOD_SECONDS);

export function totpCode(secret: string, ms = Date.now()): string {
  return hotp(base32Decode(secret), timeStep(ms));
}

/**
 * The time step a code matches, or null. One step either side is accepted for clock drift; steps at or before
 * `lastStep` are refused, so each code works once.
 */
export function verifyTotp(secret: string, code: string, lastStep: number | null, ms = Date.now()): number | null {
  const digits = code.replace(/\s/g, "");
  if (!new RegExp(`^\\d{${DIGITS}}$`).test(digits)) return null;
  const key = base32Decode(secret);
  const now = timeStep(ms);
  let matched: number | null = null;
  for (const step of [now - 1, now, now + 1]) {
    if (lastStep !== null && step <= lastStep) continue;
    // No early exit, so timing does not reveal which step matched.
    if (timingSafeEqual(Buffer.from(hotp(key, step)), Buffer.from(digits)) && matched === null) matched = step;
  }
  return matched;
}

export function otpauthUri(secret: string, account: string, issuer = "BranchOps"): string {
  const label = encodeURIComponent(`${issuer}:${account}`);
  return `otpauth://totp/${label}?secret=${secret}&issuer=${encodeURIComponent(issuer)}&algorithm=SHA1&digits=${DIGITS}&period=${PERIOD_SECONDS}`;
}

/** Ten single-use codes like `k3fz-9xqa-2mwe-7tbn` (80 random bits each). */
export function newRecoveryCodes(count = 10): string[] {
  return Array.from({ length: count }, () =>
    base32Encode(randomBytes(10)).toLowerCase().match(/.{4}/g)!.join("-"),
  );
}

/**
 * scrypt (N=2^14, r=8, p=1, about 16 MiB) salted with the admin's id. Deterministic per admin, so a code is still found
 * by an exact match in the database, while a leaked table costs a slow hash per guess.
 */
export function hashRecoveryCode(code: string, adminId: string): Promise<string> {
  return new Promise((resolve, reject) => {
    scrypt(code.replace(/[\s-]/g, "").toLowerCase(), `recovery-code:${adminId}`, 32, { N: 2 ** 14, r: 8, p: 1 }, (err, key) =>
      err ? reject(err) : resolve(key.toString("hex")),
    );
  });
}

/** A TOTP code is exactly six digits once spaces are removed; anything else is treated as a recovery code. */
export function looksLikeTotp(code: string): boolean {
  return new RegExp(`^\\d{${DIGITS}}$`).test(code.replace(/\s/g, ""));
}
