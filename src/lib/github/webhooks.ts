import "server-only";
import { createHmac, timingSafeEqual } from "node:crypto";
import { z } from "zod";

/** Verifies `X-Hub-Signature-256` (HMAC-SHA256 of the raw body) in constant time. */
export function verifyWebhookSignature(rawBody: string | Buffer, signature: string | null, secret: string): boolean {
  if (!signature?.startsWith("sha256=")) return false;
  const expected = Buffer.from(`sha256=${createHmac("sha256", secret).update(rawBody).digest("hex")}`);
  const given = Buffer.from(signature);
  return given.length === expected.length && timingSafeEqual(given, expected);
}

/** Events whose payload names a repository whose PR data may have changed. */
export const REPOSITORY_EVENTS = new Set([
  "pull_request",
  "pull_request_review",
  "pull_request_review_comment",
  "pull_request_review_thread",
  "check_suite",
  "check_run",
  "status",
  "push",
]);

/** A user revoked the app's authorization: their user tokens are dead and must be deleted. */
export const REVOCATION_EVENT = "github_app_authorization";

export const INSTALLATION_EVENTS = new Set(["installation", "installation_repositories"]);

// Only the fields we act on; everything else in the (untrusted) payload is ignored.
export const webhookPayloadSchema = z.object({
  action: z.string().optional(),
  installation: z.object({ id: z.number().int() }).optional(),
  repository: z.object({ full_name: z.string().max(200) }).optional(),
  // Only used for authorization revocation; a malformed sender must not reject the whole delivery.
  sender: z.object({ id: z.number().int() }).optional().catch(undefined),
});
export type WebhookPayload = z.infer<typeof webhookPayloadSchema>;
