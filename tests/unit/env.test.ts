import { afterEach, describe, expect, it, vi } from "vitest";
import { appPrivateKey, isDemoOnly, isGitHubConfigured, type Env } from "@/lib/env";

const live: Env = {
  AUTH_SECRET: "s", AUTH_GITHUB_ID: "Iv1.x", AUTH_GITHUB_SECRET: "y", GITHUB_APP_ID: "123",
  GITHUB_APP_PRIVATE_KEY: "-----BEGIN RSA PRIVATE KEY-----\\nabc\\n-----END RSA PRIVATE KEY-----", ENCRYPTION_KEYS: "k1:abc",
  POLL_INTERVAL_SECONDS: 300,
};

describe("live GitHub mode", () => {
  it("needs every credential; without any one of them the app is demo only", () => {
    expect(isGitHubConfigured(live)).toBe(true);
    expect(isDemoOnly(live)).toBe(false);
    for (const key of ["AUTH_SECRET", "AUTH_GITHUB_ID", "AUTH_GITHUB_SECRET", "GITHUB_APP_ID", "GITHUB_APP_PRIVATE_KEY", "ENCRYPTION_KEYS"] as const) {
      const env = { ...live, [key]: undefined };
      expect(isGitHubConfigured(env), key).toBe(false);
      expect(isDemoOnly(env), key).toBe(true);
    }
  });

  it("is forced off by DEMO_MODE=true even when configured", () => {
    expect(isDemoOnly({ ...live, DEMO_MODE: "true" })).toBe(true);
    expect(isDemoOnly({ ...live, DEMO_MODE: "false" })).toBe(false);
  });
});

describe("appPrivateKey", () => {
  it("turns literal \\n from env files into newlines", () => {
    expect(appPrivateKey(live)).toBe("-----BEGIN RSA PRIVATE KEY-----\nabc\n-----END RSA PRIVATE KEY-----");
  });

  it("says when the key is missing", () => {
    expect(() => appPrivateKey({ ...live, GITHUB_APP_PRIVATE_KEY: undefined })).toThrow("GITHUB_APP_PRIVATE_KEY is not set");
  });
});

describe("getEnv", () => {
  afterEach(() => vi.unstubAllEnvs());
  const load = async (vars: Record<string, string>) => {
    for (const [k, v] of Object.entries(vars)) vi.stubEnv(k, v);
    vi.resetModules();
    return (await import("@/lib/env")).getEnv();
  };

  // Regression: `cp .env.example .env` leaves lines such as `AUTH_SECRET=`, which arrive as "" and failed validation.
  it("treats blank values as unset, so a fresh copy of .env.example starts in demo mode", async () => {
    const blank = ["ADMIN_SETUP_TOKEN", "AUTH_SECRET", "AUTH_GITHUB_ID", "AUTH_GITHUB_SECRET", "GITHUB_APP_ID", "GITHUB_APP_SLUG", "GITHUB_APP_PRIVATE_KEY", "GITHUB_WEBHOOK_SECRET", "ENCRYPTION_KEYS", "DEMO_MODE"];
    const env = await load({ ...Object.fromEntries(blank.map((k) => [k, ""])), POLL_INTERVAL_SECONDS: " " });
    for (const k of blank) expect(env[k as keyof Env], k).toBeUndefined();
    expect(env.POLL_INTERVAL_SECONDS).toBe(300); // the default, not 0 (which turns polling off)
    expect(isDemoOnly(env)).toBe(true);
  });

  it("reads set values", async () => {
    const env = await load({ POLL_INTERVAL_SECONDS: "0", GITHUB_APP_ID: " 123 ", DEMO_MODE: "false" });
    expect(env).toMatchObject({ POLL_INTERVAL_SECONDS: 0, GITHUB_APP_ID: "123", DEMO_MODE: "false" });
  });

  it.each([["-1"], ["86401"], ["1.5"], ["soon"]])("refuses POLL_INTERVAL_SECONDS=%s", async (value) => {
    await expect(load({ POLL_INTERVAL_SECONDS: value })).rejects.toThrow();
  });

  it("refuses a DEMO_MODE other than true or false", async () => {
    await expect(load({ DEMO_MODE: "yes" })).rejects.toThrow();
  });
});
