import { z } from "zod";

const weight = z.number().int().min(-100).max(100);

export const scoringRulesSchema = z
  .object({
    agePerDay: z.number().min(0).max(10),
    ageCapDays: z.number().int().min(1).max(365),
    reviewRequestedFromMe: weight,
    changesRequested: weight,
    approved: weight,
    awaitingReview: weight,
    ciFailing: weight,
    ciPending: weight,
    perUnresolvedConversation: weight,
    readyToMerge: weight,
    conflicts: weight,
    draft: weight,
    importanceWeight: z.number().min(0).max(2),
    staleDays: z.number().int().min(1).max(365),
  })
  .strict();
