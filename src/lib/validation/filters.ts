import { z } from "zod";

export const VIEW_IDS = [
  "all",
  "mine",
  "needs-my-review",
  "awaiting-review",
  "approved",
  "ready",
  "blocked",
  "failed-checks",
  "conflicts",
  "stale",
  "drafts",
  "dependencies",
  "recently-merged",
  "merged-this-week",
] as const;
export type ViewId = (typeof VIEW_IDS)[number];

export const REVIEW_VALUES = ["APPROVED", "CHANGES_REQUESTED", "REVIEW_REQUIRED", "NONE"] as const;
export const CI_VALUES = ["SUCCESS", "FAILURE", "PENDING", "NONE"] as const;
export const READINESS_VALUES = ["READY", "BLOCKED", "PENDING", "DRAFT", "CLOSED"] as const;
export const TRI_STATE = ["any", "only", "exclude"] as const;

const text = z.string().trim().max(200);
const list = z.array(text.min(1)).max(100);

/** Filter state shared by the URL, the filter UI and saved views. */
export const filterStateSchema = z.object({
  view: z.enum(VIEW_IDS).default("all"),
  q: text.default(""),
  orgs: list.default([]),
  repos: list.default([]),
  authors: list.default([]),
  reviewers: list.default([]),
  labels: list.default([]),
  branch: text.default(""),
  review: z.array(z.enum(REVIEW_VALUES)).max(REVIEW_VALUES.length).default([]),
  ci: z.array(z.enum(CI_VALUES)).max(CI_VALUES.length).default([]),
  readiness: z.array(z.enum(READINESS_VALUES)).max(READINESS_VALUES.length).default([]),
  ageMin: z.number().int().min(0).max(3650).optional(),
  ageMax: z.number().int().min(0).max(3650).optional(),
  draft: z.enum(TRI_STATE).default("any"),
  bots: z.enum(TRI_STATE).default("any"),
});

export type FilterState = z.infer<typeof filterStateSchema>;

export const DEFAULT_FILTERS: FilterState = filterStateSchema.parse({});
