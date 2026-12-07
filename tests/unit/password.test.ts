import { describe, expect, it } from "vitest";
import { hashPassword, hashRecoveryCode, verifyPassword } from "@/lib/crypto/password";

describe("admin password hashing", () => {
  it("verifies the right password and rejects a wrong one", async () => {
    const hash = await hashPassword("correct horse battery");
    expect(hash).toMatch(/^scrypt\$15\$8\$1\$/);
    expect(await verifyPassword("correct horse battery", hash)).toBe(true);
    expect(await verifyPassword("correct horse batterY", hash)).toBe(false);
  });

  it("salts each hash", async () => {
    expect(await hashPassword("same password here")).not.toBe(await hashPassword("same password here"));
  });

  it("rejects malformed or out-of-bounds hashes without throwing", async () => {
    const hash = await hashPassword("correct horse battery");
    expect(await verifyPassword("x", "not-a-hash")).toBe(false);
    expect(await verifyPassword("correct horse battery", hash.replace("scrypt$15$", "scrypt$30$"))).toBe(false);
    expect(await verifyPassword("correct horse battery", `${hash}$extra`)).toBe(false);
    const truncated = hash.replace(/[^$]+$/, Buffer.alloc(16).toString("base64")); // a 16-byte key is too short to trust
    expect(await verifyPassword("correct horse battery", truncated)).toBe(false);
  });

  it("rejects in-bounds parameters that would exceed scrypt's memory cap, instead of throwing", async () => {
    const hash = await hashPassword("correct horse battery");
    await expect(verifyPassword("correct horse battery", hash.replace("scrypt$15$8$", "scrypt$20$32$"))).resolves.toBe(false);
    await expect(verifyPassword("correct horse battery", hash.replace("scrypt$15$8$", "scrypt$20$1$"))).resolves.toBe(false);
    // Fits in memory, but OpenSSL requires N < 2^(16·r)
    await expect(verifyPassword("correct horse battery", hash.replace("scrypt$15$8$", "scrypt$16$1$"))).resolves.toBe(false);
    expect(await verifyPassword("correct horse battery", hash)).toBe(true); // the defaults still fit
  });
});

describe("recovery code hashing", () => {
  it("ignores case, spaces and dashes", async () => {
    expect(await hashRecoveryCode("AAAA BBBB-CCCC DDDD", "admin-1")).toBe(await hashRecoveryCode("aaaa-bbbb-cccc-dddd", "admin-1"));
  });

  it("salts the hash with the admin id", async () => {
    expect(await hashRecoveryCode("aaaa-bbbb-cccc-dddd", "admin-1")).not.toBe(await hashRecoveryCode("aaaa-bbbb-cccc-dddd", "admin-2"));
  });
});
