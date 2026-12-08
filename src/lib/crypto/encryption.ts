import "server-only";
import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";

// AES-256-GCM with key ids for rotation. Format: v1.<keyId>.<iv>.<tag>.<ciphertext> (base64url parts).
// ENCRYPTION_KEYS="<id>:<base64 32-byte key>[,<id>:<key>...]" — the first key encrypts; all keys decrypt.
// `context` is bound as additional authenticated data so a ciphertext cannot be moved to another field/row.

const VERSION = "v1";
const IV_BYTES = 12;

export interface KeyRing {
  primaryId: string;
  keys: Map<string, Buffer>;
}

export function parseKeyRing(raw: string | undefined): KeyRing {
  if (!raw) throw new Error("ENCRYPTION_KEYS is not set");
  const keys = new Map<string, Buffer>();
  let primaryId: string | null = null;
  for (const entry of raw.split(",").map((s) => s.trim()).filter(Boolean)) {
    const sep = entry.indexOf(":");
    const id = entry.slice(0, sep);
    const key = Buffer.from(entry.slice(sep + 1), "base64");
    if (sep <= 0 || !/^[A-Za-z0-9_-]{1,32}$/.test(id)) throw new Error("ENCRYPTION_KEYS: invalid key id");
    if (key.length !== 32) throw new Error(`ENCRYPTION_KEYS: key "${id}" must be 32 bytes (base64)`);
    if (keys.has(id)) throw new Error(`ENCRYPTION_KEYS: duplicate key id "${id}"`);
    keys.set(id, key);
    primaryId ??= id;
  }
  if (!primaryId) throw new Error("ENCRYPTION_KEYS is empty");
  return { primaryId, keys };
}

let cached: KeyRing | null = null;
function defaultRing(): KeyRing {
  cached ??= parseKeyRing(process.env.ENCRYPTION_KEYS);
  return cached;
}

export function encrypt(plaintext: string, context: string, ring: KeyRing = defaultRing()): string {
  const key = ring.keys.get(ring.primaryId)!;
  const iv = randomBytes(IV_BYTES);
  const cipher = createCipheriv("aes-256-gcm", key, iv);
  cipher.setAAD(Buffer.from(context, "utf8"));
  const ct = Buffer.concat([cipher.update(plaintext, "utf8"), cipher.final()]);
  return [VERSION, ring.primaryId, iv.toString("base64url"), cipher.getAuthTag().toString("base64url"), ct.toString("base64url")].join(".");
}

export function decrypt(payload: string, context: string, ring: KeyRing = defaultRing()): string {
  const parts = payload.split(".");
  if (parts.length !== 5 || parts[0] !== VERSION) throw new Error("Unrecognised ciphertext format");
  const [, keyId, iv, tag, ct] = parts as [string, string, string, string, string];
  const key = ring.keys.get(keyId);
  if (!key) throw new Error("Ciphertext was encrypted with an unknown key id");
  // Pin the tag length: otherwise Node accepts a truncated tag, which makes forgeries far cheaper.
  const decipher = createDecipheriv("aes-256-gcm", key, Buffer.from(iv, "base64url"), { authTagLength: 16 });
  decipher.setAAD(Buffer.from(context, "utf8"));
  decipher.setAuthTag(Buffer.from(tag, "base64url"));
  return Buffer.concat([decipher.update(Buffer.from(ct, "base64url")), decipher.final()]).toString("utf8");
}

/** True when the value was encrypted with a key other than the current primary (re-encrypt on next write). */
export function needsRotation(payload: string, ring: KeyRing = defaultRing()): boolean {
  return payload.split(".")[1] !== ring.primaryId;
}
