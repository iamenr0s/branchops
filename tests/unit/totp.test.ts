import { describe, expect, it } from "vitest";
import {
  base32Decode, base32Encode, hashRecoveryCode, hotp, newRecoveryCodes, newTotpSecret, otpauthUri, timeStep, totpCode, verifyTotp,
} from "@/lib/auth/totp";

// RFC 6238 appendix B, SHA-1 key "12345678901234567890".
const RFC_KEY = Buffer.from("12345678901234567890");
const RFC_VECTORS: Array<[seconds: number, code: string]> = [
  [59, "94287082"],
  [1111111109, "07081804"],
  [1111111111, "14050471"],
  [1234567890, "89005924"],
  [2000000000, "69279037"],
];

describe("TOTP", () => {
  it.each(RFC_VECTORS)("matches the RFC 6238 vector at T=%i", (seconds, code) => {
    expect(hotp(RFC_KEY, timeStep(seconds * 1000), 8)).toBe(code);
  });

  it("round-trips base32 and uses the RFC key through the public API", () => {
    const secret = base32Encode(RFC_KEY);
    expect(secret).toBe("GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ");
    expect(base32Decode(secret).equals(RFC_KEY)).toBe(true);
    expect(totpCode(secret, 59_000)).toBe("287082");
  });

  it("encodes partial 5-bit groups and decodes RFC 4648 text with padding, spaces or lower case", () => {
    // RFC 4648 section 10 test vectors, padding dropped.
    const vectors: Array<[string, string]> = [["f", "MY"], ["fo", "MZXQ"], ["foo", "MZXW6"], ["foob", "MZXW6YQ"], ["fooba", "MZXW6YTB"], ["foobar", "MZXW6YTBOI"]];
    for (const [plain, encoded] of vectors) {
      expect(base32Encode(Buffer.from(plain))).toBe(encoded);
      expect(base32Decode(encoded).toString()).toBe(plain);
    }
    expect(base32Decode("mzxw 6ytb oi======").toString()).toBe("foobar");
  });

  it("refuses characters outside the base32 alphabet", () => {
    expect(() => base32Decode("MZXW1")).toThrow("Invalid base32");
  });

  it("accepts one step of drift, refuses two, and never accepts a step twice", () => {
    const secret = newTotpSecret();
    const now = 1_800_000_000_000;
    const step = timeStep(now);
    expect(verifyTotp(secret, totpCode(secret, now - 30_000), null, now)).toBe(step - 1);
    expect(verifyTotp(secret, totpCode(secret, now + 30_000), null, now)).toBe(step + 1);
    expect(verifyTotp(secret, totpCode(secret, now - 60_000), null, now)).toBeNull();
    expect(verifyTotp(secret, totpCode(secret, now), step, now)).toBeNull();
    expect(verifyTotp(secret, totpCode(secret, now), step - 1, now)).toBe(step);
  });

  it("rejects malformed codes", () => {
    const secret = newTotpSecret();
    expect(verifyTotp(secret, "12345", null)).toBeNull();
    expect(verifyTotp(secret, "abcdef", null)).toBeNull();
  });

  it("builds an otpauth URI authenticator apps can scan", () => {
    expect(otpauthUri("ABC", "admin")).toBe("otpauth://totp/BranchOps%3Aadmin?secret=ABC&issuer=BranchOps&algorithm=SHA1&digits=6&period=30");
  });
});

describe("recovery codes", () => {
  it("issues ten distinct grouped codes and hashes them ignoring case, spaces and dashes", async () => {
    const codes = newRecoveryCodes();
    expect(new Set(codes).size).toBe(10);
    for (const code of codes) expect(code).toMatch(/^[a-z2-7]{4}(-[a-z2-7]{4}){3}$/);
    const first = codes[0]!;
    expect(await hashRecoveryCode(first.toUpperCase().replace(/-/g, " "), "admin-1")).toBe(await hashRecoveryCode(first, "admin-1"));
  });

  it("salts the hash with the admin id", async () => {
    expect(await hashRecoveryCode("aaaa-bbbb-cccc-dddd", "admin-1")).not.toBe(await hashRecoveryCode("aaaa-bbbb-cccc-dddd", "admin-2"));
  });
});
