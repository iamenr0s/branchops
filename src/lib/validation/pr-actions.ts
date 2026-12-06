import { z } from "zod";

/** `owner/repo#number`, the PR id used across the app. GitHub never names an owner or repository "." or "..", which would rewrite REST paths. */
export const prIdSchema = z.string().trim().max(250).regex(/^(?!\.{1,2}\/)[\w.-]+\/(?!\.{1,2}#)[\w.-]+#\d{1,9}$/, "Invalid pull request id");

export function parsePrId(id: string): { owner: string; repo: string; number: number } {
  const [full, num] = prIdSchema.parse(id).split("#") as [string, string];
  const [owner, repo] = full.split("/") as [string, string];
  return { owner, repo, number: Number(num) };
}

const login = z.string().trim().min(1).max(100).regex(/^[\w.-]+(\[bot\])?$|^@[\w.-]+\/[\w.-]+$/, "Invalid user or team");
const logins = z.array(login).max(20);
// "." and ".." would rewrite the REST path (DELETE …/labels/{name}); GitHub label names never need them.
const labelName = z.string().trim().min(1).max(100).refine((n) => !/^\.{1,2}$/.test(n), "Invalid label name");
const body = z.string().max(65_536);

export const pullRequestActionSchema = z.discriminatedUnion("type", [
  z.object({ type: z.literal("review"), event: z.enum(["APPROVE", "REQUEST_CHANGES", "COMMENT"]), body: body.default("") }),
  z.object({ type: z.literal("comment"), body }),
  z.object({ type: z.literal("requestReviewers"), reviewers: logins.min(1) }),
  z.object({ type: z.literal("setAssignees"), add: logins.default([]), remove: logins.default([]) }),
  z.object({ type: z.literal("setLabels"), add: z.array(labelName).max(20).default([]), remove: z.array(labelName).max(20).default([]) }),
  z.object({ type: z.literal("convertToDraft") }),
  z.object({ type: z.literal("markReady") }),
  z.object({ type: z.literal("updateBranch") }),
  z.object({ type: z.literal("merge"), method: z.enum(["MERGE", "SQUASH", "REBASE"]) }),
  z.object({ type: z.literal("close") }),
  z.object({ type: z.literal("reopen") }),
]);

export const runActionInputSchema = z.object({
  prId: prIdSchema,
  action: pullRequestActionSchema,
  /** Client-generated per user intent (one click); a retry with the same key returns the first result. */
  idempotencyKey: z.uuid(),
});
export type RunActionInput = z.infer<typeof runActionInputSchema>;
