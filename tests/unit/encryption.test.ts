import { randomBytes } from "node:crypto";
import { describe, expect, it } from "vitest";
import { decrypt, encrypt, needsRotation, parseKeyRing } from "@/lib/crypto/encryption";

const k = () => randomBytes(32).toString("base64");
const oldKey = k();
const ring = parseKeyRing(`new:${k()},old:${oldKey}`);
const oldRing = parseKeyRing(`old:${oldKey}`);

describe("token encryption", () => {
  it("round-trips and never contains the plaintext", () => {
    const secret = "ghu_exampleTokenValue123";
    const ct = encrypt(secret, "ctx", ring);
    expect(ct).not.toContain(secret);
    expect(decrypt(ct, "ctx", ring)).toBe(secret);
  });

  it("uses a fresh IV each time", () => {
    expect(encrypt("x", "ctx", ring)).not.toBe(encrypt("x", "ctx", ring));
  });

  it("rejects a ciphertext used under a different context (AAD)", () => {
    expect(() => decrypt(encrypt("x", "account:a", ring), "account:b", ring)).toThrow();
  });

  it("rejects tampering", () => {
    const parts = encrypt("secret", "ctx", ring).split(".");
    parts[4] = Buffer.from("tampered").toString("base64url");
    expect(() => decrypt(parts.join("."), "ctx", ring)).toThrow();
  });

  it("rejects a truncated authentication tag", () => {
    const parts = encrypt("secret", "ctx", ring).split(".");
    parts[3] = Buffer.from(parts[3]!, "base64url").subarray(0, 4).toString("base64url");
    expect(() => decrypt(parts.join("."), "ctx", ring)).toThrow();
  });

  it("supports rotation: old ciphertexts decrypt, new ones use the primary key", () => {
    const legacy = encrypt("secret", "ctx", oldRing);
    expect(decrypt(legacy, "ctx", ring)).toBe("secret");
    expect(needsRotation(legacy, ring)).toBe(true);
    expect(needsRotation(encrypt("secret", "ctx", ring), ring)).toBe(false);
  });

  it("validates key configuration", () => {
    expect(() => parseKeyRing(undefined)).toThrow();
    expect(() => parseKeyRing(" , ")).toThrow("ENCRYPTION_KEYS is empty");
    expect(() => parseKeyRing(k())).toThrow("invalid key id"); // a bare key without "<id>:"
    expect(() => parseKeyRing(`:${k()}`)).toThrow("invalid key id");
    expect(() => parseKeyRing(`bad id!:${k()}`)).toThrow("invalid key id");
    expect(() => parseKeyRing(`${"a".repeat(33)}:${k()}`)).toThrow("invalid key id");
    expect(parseKeyRing(` key_2-b:${k()} `).primaryId).toBe("key_2-b");
    expect(() => parseKeyRing("a:c2hvcnQ=")).toThrow(/32 bytes/);
    expect(() => parseKeyRing(`a:${k()},a:${k()}`)).toThrow(/duplicate/);
    expect(() => decrypt(encrypt("x", "c", ring), "c", parseKeyRing(`other:${k()}`))).toThrow(/unknown key/);
  });
});
