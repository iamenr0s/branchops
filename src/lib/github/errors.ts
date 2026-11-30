import "server-only";

export type GitHubErrorCode =
  | "UNAUTHORIZED" // token missing, expired or revoked: reconnect the account
  | "FORBIDDEN" // authenticated but not permitted (permissions, protection rules)
  | "NOT_FOUND"
  | "RATE_LIMITED"
  | "CONFLICT"
  | "VALIDATION"
  | "UNAVAILABLE" // GitHub 5xx or network failure
  | "UNKNOWN";

const MESSAGES: Record<GitHubErrorCode, string> = {
  UNAUTHORIZED: "GitHub rejected the credentials. Reconnect the GitHub account.",
  FORBIDDEN: "GitHub did not permit this request.",
  NOT_FOUND: "The resource was not found or is not accessible.",
  RATE_LIMITED: "GitHub rate limit reached. Try again shortly.",
  CONFLICT: "GitHub refused the change because the pull request changed or is not mergeable. Refresh and try again.",
  VALIDATION: "GitHub rejected the request as invalid.",
  UNAVAILABLE: "GitHub is unavailable right now.",
  UNKNOWN: "The GitHub request failed.",
};

/** Typed, redacted GitHub error. Never carries tokens, headers or request bodies. */
export class GitHubError extends Error {
  /** Fixed text safe to show in the browser (the full message may carry redacted GitHub detail). */
  readonly userMessage: string;
  constructor(
    readonly code: GitHubErrorCode,
    readonly status: number | null,
    detail?: string,
    readonly retryAfterMs?: number,
  ) {
    super(detail ? `${MESSAGES[code]} (${redact(detail).slice(0, 200)})` : MESSAGES[code]);
    this.name = "GitHubError";
    this.userMessage = MESSAGES[code];
  }
}

const SECRET_PATTERNS: RegExp[] = [
  // Includes the stateless `ghs_<appId>_<JWT>` installation token format (contains dots and dashes).
  /\bgh[pousr]_[A-Za-z0-9_.-]{16,}/g,
  /\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}/g,
  /\bgithub_pat_[A-Za-z0-9_]{20,}\b/g,
  /\b(bearer|token)\s+[A-Za-z0-9._~+/=-]{8,}/gi,
  /-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?-----END [A-Z ]*PRIVATE KEY-----/g,
];

export function redact(text: string): string {
  return SECRET_PATTERNS.reduce((t, re) => t.replace(re, "[REDACTED]"), text);
}

export function codeForStatus(status: number, rateLimited: boolean): GitHubErrorCode {
  if (rateLimited || status === 429) return "RATE_LIMITED";
  if (status === 401) return "UNAUTHORIZED";
  if (status === 403) return "FORBIDDEN";
  if (status === 404) return "NOT_FOUND";
  if (status === 405 || status === 409) return "CONFLICT"; // 405: not mergeable, 409: head changed
  if (status === 422) return "VALIDATION";
  if (status >= 500) return "UNAVAILABLE";
  return "UNKNOWN";
}
