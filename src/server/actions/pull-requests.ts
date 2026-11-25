"use server";

import { getDataSource } from "@/lib/data-source/factory";
import { EligibilityError, NotFoundError } from "@/lib/data-source/types";
import { GitHubError } from "@/lib/github/errors";
import { checkAction } from "@/lib/pr/eligibility";
import { runActionInputSchema } from "@/lib/validation/pr-actions";
import type { ActionResult } from "@/server/actions/result";
import { invalidateUser } from "@/server/cache";
import { getRequestContext } from "@/server/context";
import { writeAudit } from "@/server/services/audit";
import { beginIdempotent, completeIdempotent, releaseIdempotent, requestHash } from "@/server/services/idempotency";
import type { ActionOutcome, PullRequestAction } from "@/types/pr-detail";

type Result = ActionResult<ActionOutcome>;

/** Audit metadata: what was done, never bodies or other user content. */
function auditMeta(action: PullRequestAction) {
  switch (action.type) {
    case "review":
      return { event: action.event, hasBody: action.body.trim().length > 0 };
    case "merge":
      return { method: action.method };
    case "requestReviewers":
      return { reviewers: action.reviewers.join(",") };
    case "setAssignees":
    case "setLabels":
      return { add: action.add.join(","), remove: action.remove.join(",") };
    default:
      return {};
  }
}

function errorInfo(err: unknown): { message: string; code: string } {
  if (err instanceof EligibilityError) return { message: err.message, code: "NOT_ELIGIBLE" };
  if (err instanceof NotFoundError) return { message: err.message, code: "NOT_FOUND" };
  if (err instanceof GitHubError) return { message: err.userMessage, code: err.code };
  return { message: "The action failed. Nothing was changed.", code: "UNKNOWN" };
}

/**
 * The mutation pipeline (ADR-002) for every PR write:
 * validate → authenticate → idempotency → revalidate against fresh state → execute → audit → typed result.
 */
export async function runPullRequestAction(input: unknown): Promise<Result> {
  const parsed = runActionInputSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message ?? "Invalid input" };
  const { prId, action, idempotencyKey } = parsed.data;

  const ctx = await getRequestContext();
  if (ctx.mode === "anonymous") return { ok: false, error: "Sign in required" };
  const source = await getDataSource(ctx);
  const simulated = source.mode === "demo";
  const viewer = await source.getViewer();
  const auditBase = { actor: viewer.login, action: `pull_request.${action.type}`, target: prId, metadata: auditMeta(action) };

  const claim = await beginIdempotent<Result>(ctx, idempotencyKey, action.type, requestHash({ prId, action }));
  if (claim.status === "completed") return claim.result;
  if (claim.status === "in-progress") return { ok: false, error: "This action is already in progress." };
  if (claim.status === "mismatch") return { ok: false, error: "Duplicate request key for a different action." };

  let executed: Result | null = null;
  try {
    // Data isolation + fresh state: the data source only returns PRs this user can access, uncached.
    const detail = await source.getPullRequestDetail(prId);
    const verdict = checkAction(detail, viewer.login, action);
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
