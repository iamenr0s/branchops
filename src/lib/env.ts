import "server-only";
import { z } from "zod";

const optional = z.string().trim().min(1).optional();

const schema = z.object({
  DEMO_MODE: z.enum(["true", "false"]).optional(),
  // When set, the first-run admin setup form must present it (ADR-031).
  ADMIN_SETUP_TOKEN: optional,
  AUTH_SECRET: optional,
  AUTH_GITHUB_ID: optional,
  AUTH_GITHUB_SECRET: optional,
  GITHUB_APP_ID: optional,
  GITHUB_APP_SLUG: optional,
  GITHUB_APP_PRIVATE_KEY: optional,
  GITHUB_WEBHOOK_SECRET: optional,
  ENCRYPTION_KEYS: optional,
  POLL_INTERVAL_SECONDS: z.coerce.number().int().min(0).max(86_400).default(300),
});

export type Env = z.infer<typeof schema>;

let cached: Env | null = null;
export function getEnv(): Env {
  // `KEY=` lines (as shipped in .env.example) arrive as "": treat them as unset so defaults and optional checks apply.
  cached ??= schema.parse(Object.fromEntries(Object.entries(process.env).filter(([, v]) => v?.trim())));
  return cached;
}

/** Everything needed for live GitHub mode. Without it the app runs in demo mode only. */
export function isGitHubConfigured(env: Env = getEnv()): boolean {
  return Boolean(env.AUTH_SECRET && env.AUTH_GITHUB_ID && env.AUTH_GITHUB_SECRET && env.GITHUB_APP_ID && env.GITHUB_APP_PRIVATE_KEY && env.ENCRYPTION_KEYS);
}

/** Demo for everyone: forced by DEMO_MODE=true, or because GitHub is not configured. */
export function isDemoOnly(env: Env = getEnv()): boolean {
  return env.DEMO_MODE === "true" || !isGitHubConfigured(env);
}

/** PEM keys are often stored with literal "\n" in env files. */
export function appPrivateKey(env: Env = getEnv()): string {
  if (!env.GITHUB_APP_PRIVATE_KEY) throw new Error("GITHUB_APP_PRIVATE_KEY is not set");
  return env.GITHUB_APP_PRIVATE_KEY.replace(/\\n/g, "\n");
}
