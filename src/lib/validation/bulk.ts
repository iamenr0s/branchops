import { z } from "zod";
import { prIdSchema, pullRequestActionSchema } from "@/lib/validation/pr-actions";

export const MAX_BULK = 50;

/** Bulk operations of §6, expressed as the single-PR actions they run per PR. */
export const BULK_ACTION_TYPES = ["merge", "approve", "requestReviewers", "setLabels", "close", "updateBranch"] as const;
export type BulkActionType = (typeof BULK_ACTION_TYPES)[number];

export const bulkActionSchema = pullRequestActionSchema.refine(
  (a) =>
    a.type === "merge" ||
    (a.type === "review" && a.event === "APPROVE") ||
    a.type === "requestReviewers" ||
    (a.type === "setLabels" && a.add.length > 0 && a.remove.length === 0) ||
    a.type === "close" ||
    a.type === "updateBranch",
  "This action is not available in bulk",
);

const prIds = z.array(prIdSchema).min(1).max(MAX_BULK).refine((ids) => new Set(ids).size === ids.length, "Duplicate pull requests");

export const previewBulkInputSchema = z.object({ action: bulkActionSchema, prIds });

export const runBulkInputSchema = z.object({
  action: bulkActionSchema,
  /** One idempotency key per PR per user intent: a retried bulk run never repeats a write that happened. */
  items: z
    .array(z.object({ prId: prIdSchema, idempotencyKey: z.uuid() }))
    .min(1)
    .max(MAX_BULK)
    .refine((items) => new Set(items.map((i) => i.prId)).size === items.length, "Duplicate pull requests"),
});
