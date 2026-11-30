import { randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";
import { bulkActionSchema, MAX_BULK, previewBulkInputSchema, runBulkInputSchema } from "@/lib/validation/bulk";

describe("bulkActionSchema", () => {
  it.each([
    { type: "merge", method: "SQUASH" },
    { type: "review", event: "APPROVE" },
    { type: "requestReviewers", reviewers: ["bob"] },
    { type: "setLabels", add: ["bug"] },
    { type: "close" },
    { type: "updateBranch" },
  ])("accepts %o", (action) => {
    expect(bulkActionSchema.safeParse(action).success).toBe(true);
  });

  it.each([
    { type: "comment", body: "hi" },
    { type: "review", event: "REQUEST_CHANGES", body: "no" },
    { type: "review", event: "COMMENT", body: "x" },
    { type: "setLabels", add: ["bug"], remove: ["wip"] },
    { type: "setLabels", add: [] },
    { type: "convertToDraft" },
    { type: "reopen" },
    { type: "requestReviewers", reviewers: [] },
  ])("rejects %o", (action) => {
    expect(bulkActionSchema.safeParse(action).success).toBe(false);
  });
});

describe("bulk inputs", () => {
  const item = (n: number) => ({ prId: `acme/web#${n}`, idempotencyKey: randomUUID() });
  const close = { type: "close" };

  it("accepts up to MAX_BULK distinct items", () => {
    expect(runBulkInputSchema.safeParse({ action: close, items: Array.from({ length: MAX_BULK }, (_, i) => item(i + 1)) }).success).toBe(true);
  });

  it("rejects duplicates, too many, none and bad keys", () => {
    expect(runBulkInputSchema.safeParse({ action: close, items: [item(1), item(1)] }).success).toBe(false);
    expect(runBulkInputSchema.safeParse({ action: close, items: Array.from({ length: MAX_BULK + 1 }, (_, i) => item(i + 1)) }).success).toBe(false);
    expect(runBulkInputSchema.safeParse({ action: close, items: [] }).success).toBe(false);
    expect(runBulkInputSchema.safeParse({ action: close, items: [{ prId: "acme/web#1", idempotencyKey: "x" }] }).success).toBe(false);
    expect(previewBulkInputSchema.safeParse({ action: close, prIds: ["acme/web#1", "acme/web#1"] }).success).toBe(false);
  });
});
