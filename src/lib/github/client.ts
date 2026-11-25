import "server-only";
import { Octokit } from "@octokit/core";
import { decideRetry, type Headers } from "@/lib/github/backoff";
import { codeForStatus, GitHubError } from "@/lib/github/errors";
import { recordRateLimit } from "@/lib/github/rate-limit";

export interface GitHubClientOptions {
  token: string;
  /** Who the token belongs to, for rate-limit tracking and de-duplication (never the token itself). */
  owner: string;
  sleep?: (ms: number) => Promise<void>;
  random?: () => number;
  baseUrl?: string;
}

// On globalThis: Next.js bundles route handlers, server actions and pages separately, so module-level state
// would exist once per bundle instead of once per process.
const gc = globalThis as unknown as { __prccInFlight?: Map<string, Promise<unknown>> };
const inFlight = (gc.__prccInFlight ??= new Map());
const defaultSleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

interface RequestErrorLike {
  status?: number;
  response?: { headers?: Headers; data?: unknown };
  message?: string;
}

function isReadOnly(options: Record<string, unknown>): boolean {
  if (String(options.method).toUpperCase() === "GET") return true;
  return options.url === "/graphql" && typeof options.query === "string" && !/^\s*mutation\b/.test(options.query);
}

/**
 * The single wrapper every GitHub call goes through: rate-limit tracking, retries with backoff and jitter,
 * in-flight de-duplication of identical reads, and conversion to typed, redacted errors.
 */
export function createGitHubClient({ token, owner, sleep = defaultSleep, random = Math.random, baseUrl }: GitHubClientOptions): Octokit {
  const octokit = new Octokit({ auth: token, userAgent: "pr-command-centre", ...(baseUrl ? { baseUrl } : {}) });

  octokit.hook.wrap("request", async (request, options) => {
    const opts = options as unknown as Record<string, unknown>;
    const readOnly = isReadOnly(opts);
    const run = async () => {
      for (let attempt = 0; ; attempt++) {
        try {
          const response = await request(options);
          recordRateLimit(owner, response.headers as Headers);
          return response;
        } catch (err) {
          const e = err as RequestErrorLike;
          const status = typeof e.status === "number" ? e.status : null;
          const headers = e.response?.headers ?? {};
          recordRateLimit(owner, headers);
          const decision = decideRetry({ attempt, status, headers, nowMs: Date.now(), random });
          // A write that failed with 5xx/network may still have been applied: never resend it.
          // Rate-limited requests are rejected before processing, so those are safe to retry.
          if (decision.retry && (readOnly || decision.rateLimited)) {
            await sleep(decision.delayMs);
            continue;
          }
          if (status === null && err instanceof GitHubError) throw err;
          throw new GitHubError(
            status === null ? "UNAVAILABLE" : codeForStatus(status, decision.rateLimited),
            status,
            e.message,
            decision.rateLimited ? decision.delayMs : undefined,
          );
        }
      }
    };

    if (!readOnly) return run();
    const { headers: _h, request: _r, ...rest } = opts;
    void _h;
    void _r;
    const key = `${owner}:${JSON.stringify(rest)}`;
    const existing = inFlight.get(key) as ReturnType<typeof run> | undefined;
    if (existing) return existing;
    const promise = run().finally(() => inFlight.delete(key));
    inFlight.set(key, promise);
    return promise;
  });

  return octokit;
}
