import { describe, expect, it } from "vitest";
import { codeForStatus, GitHubError, redact } from "@/lib/github/errors";

const jwt = "eyJhbGciOiJSUzI1NiJ9.eyJpc3MiOiIxMjM0NTYifQ.c2lnbmF0dXJlX3ZhbHVlX2hlcmU";
const secrets = [
  "ghp_abcdefghijklmnopqrstuvwxyz0123",
  "ghs_abcdefghijklmnopqrstuvwxyz0123",
  "gho_abcdefghijklmnopqrstuvwxyz0123",
  "ghu_abcdefghijklmnopqrstuvwxyz0123",
  `ghs_123_${jwt}`,
  "github_pat_11ABCDEFG0123456789_abcdefghijklmnop",
  "Bearer abc.def-ghi_jkl",
  "-----BEGIN RSA PRIVATE KEY-----\nMIIEowIBAAKCAQEA\nabc\n-----END RSA PRIVATE KEY-----",
];

describe("redact", () => {
  it.each(secrets)("removes %s", (secret) => {
    const out = redact(`request failed: ${secret} (end)`);
    expect(out).toContain("[REDACTED]");
    expect(out).not.toContain(secret);
    expect(out).toContain("request failed:");
    expect(out).toContain("(end)");
  });

  it("leaves no fragment of a stateless installation token", () => {
    const out = redact(`token ghs_123_${jwt}`);
    expect(out).not.toMatch(/eyJ|ghs_/);
  });

  it("keeps ordinary text intact", () => {
    expect(redact("Not Found - https://docs.github.com/rest")).toBe("Not Found - https://docs.github.com/rest");
  });
});

describe("GitHubError", () => {
  it("redacts the detail in message and keeps userMessage fixed", () => {
    const e = new GitHubError("FORBIDDEN", 403, "denied for ghp_abcdefghijklmnopqrstuvwxyz0123", 0);
    expect(e.message).not.toContain("ghp_abcdefghijklmnopqrstuvwxyz0123");
    expect(e.userMessage).toBe("GitHub did not permit this request.");
    expect(e.userMessage).not.toContain("denied");
    expect(e.code).toBe("FORBIDDEN");
    expect(e.status).toBe(403);
    expect(e).toBeInstanceOf(Error);
  });
});

describe("codeForStatus", () => {
  it.each([
    [401, false, "UNAUTHORIZED"],
    [403, false, "FORBIDDEN"],
    [403, true, "RATE_LIMITED"],
    [429, false, "RATE_LIMITED"],
    [404, false, "NOT_FOUND"],
    [409, false, "CONFLICT"],
    [422, false, "VALIDATION"],
    [500, false, "UNAVAILABLE"],
    [503, false, "UNAVAILABLE"],
    [418, false, "UNKNOWN"],
  ] as const)("%i (rateLimited=%s) → %s", (status, rl, code) => {
    expect(codeForStatus(status, rl)).toBe(code);
  });
});
