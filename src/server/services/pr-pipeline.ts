import "server-only";
import type { PRDataSource } from "@/lib/data-source/types";
import { EligibilityError, NotFoundError } from "@/lib/data-source/types";
import { GitHubError } from "@/lib/github/errors";
import { checkAction } from "@/lib/pr/eligibility";
import type { ActionResult } from "@/server/actions/result";
import { invalidateUser } from "@/server/cache";
import type { RequestContext } from "@/server/context";
import { writeAudit } from "@/server/services/audit";
import { beginIdempotent, completeIdempotent, releaseIdempotent, requestHash } from "@/server/services/idempotency";
import type { ActionOutcome, PullRequestAction } from "@/types/pr-detail";

export type PipelineResult = ActionResult<ActionOutcome>;
export type UserContext = Exclude<RequestContext, { mode: "anonymous" }>;

/** Audit metadata: what was done, never bodies or other user content. */
function auditMeta(action: PullRequestAction, bulk: boolean) {
  const base = bulk ? { bulk: true } : {};
  switch (action.type) {
    case "review":
      return { ...base, event: action.event, hasBody: action.body.trim().length > 0 };
    case "merge":
      return { ...base, method: action.method };
    case "requestReviewers":
      return { ...base, reviewers: action.reviewers.join(",") };
    case "setAssignees":
    case "setLabels":
      return { ...base, add: action.add.join(","), remove: action.remove.join(",") };
    default:
      return base;
  }
}

/** Typed, redacted error for the browser: only fixed or GitHub-sanitised messages. */
export function errorInfo(err: unknown): { message: string; code: string } {
  if (err instanceof EligibilityError) return { message: err.message, code: "NOT_ELIGIBLE" };
  if (err instanceof NotFoundError) return { message: err.message, code: "NOT_FOUND" };
  if (err instanceof GitHubError) return { message: err.userMessage, code: err.code };
  return { message: "The action failed. Nothing was changed.", code: "UNKNOWN" };
}

/**
 * The mutation pipeline (ADR-002) for one PR write, after input validation and authentication:
 * idempotency → revalidate against fresh state → execute → audit → typed result.
 * Single actions and every item of a bulk operation run through here.
 */
export async function executePrAction(
  ctx: UserContext,
  source: PRDataSource,
  viewer: string,
  prId: string,
  action: PullRequestAction,
  idempotencyKey: string,
  options: { bulk?: boolean } = {},
): Promise<PipelineResult> {
  const simulated = source.mode === "demo";
  const auditBase = { actor: viewer, action: `pull_request.${action.type}`, target: prId, metadata: auditMeta(action, options.bulk ?? false) };

  const claim = await beginIdempotent<PipelineResult>(ctx, idempotencyKey, action.type, requestHash({ prId, action }));
  if (claim.status === "completed") return claim.result;
  if (claim.status === "in-progress") return { ok: false, error: "This action is already in progress." };
  if (claim.status === "mismatch") return { ok: false, error: "Duplicate request key for a different action." };

  let executed: PipelineResult | null = null;
  try {
    // Data isolation + fresh state: the data source only returns PRs this user can access, uncached.
    const detail = await source.getPullRequestDetail(prId);
    const verdict = checkAction(detail, viewer, action);
    if (!verdict.allowed) throw new EligibilityError(verdict.reason);

    const outcome = await source.executeAction(prId, action, detail);
    executed = { ok: true, data: outcome, simulated };
    if (ctx.mode === "github") invalidateUser(ctx.userId);
    await writeAudit(ctx, { ...auditBase, result: "SUCCESS" });
    await completeIdempotent(ctx, idempotencyKey, executed);
    return executed;
  } catch (err) {
    // The write already happened: report success and keep the key claimed so a retry cannot repeat it.
    // shortcut: a lost SUCCESS audit row is not retried; add an outbox if audit completeness must be guaranteed.
    if (executed) return executed;
    const { message, code } = errorInfo(err);
    await writeAudit(ctx, { ...auditBase, result: err instanceof EligibilityError ? "REJECTED" : "FAILURE", errorCode: code });
    await releaseIdempotent(ctx, idempotencyKey);
    return { ok: false, error: message };
  }
}
