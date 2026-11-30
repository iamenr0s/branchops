// Per-user settings shared by server and client (saved views, scoring, notifications).
import type { FilterState } from "@/lib/validation/filters";

export interface SavedView {
  id: string;
  name: string;
  filters: FilterState;
}

/** Weights of the transparent priority score (§8). Every factor is documented in src/lib/scoring/score.ts. */
export interface ScoringRules {
  /** Points per day since the PR was opened, up to `ageCapDays`. */
  agePerDay: number;
  ageCapDays: number;
  reviewRequestedFromMe: number;
  changesRequested: number;
  approved: number;
  awaitingReview: number;
  ciFailing: number;
  ciPending: number;
  /** Points per unresolved conversation, up to 5 conversations. */
  perUnresolvedConversation: number;
  readyToMerge: number;
  conflicts: number;
  /** Negative: drafts are work in progress. */
  draft: number;
  /** Score multiplier per importance level above or below normal (1): `1 + (importance − 1) × weight`. */
  importanceWeight: number;
  /** Days without activity after which an open PR counts as stale. */
  staleDays: number;
}

export const NOTIFICATION_EVENTS = [
  "REVIEW_REQUESTED",
  "APPROVED",
  "CHECKS_FAILED",
  "READY_TO_MERGE",
  "MERGE_CONFLICT",
  "NEW_COMMENT",
  "STALE",
] as const;
export type NotificationEvent = (typeof NOTIFICATION_EVENTS)[number];

export const NOTIFICATION_CHANNELS = ["inApp", "slack", "teams"] as const;
export type NotificationChannel = (typeof NOTIFICATION_CHANNELS)[number];

export type NotificationPrefs = Record<NotificationEvent, Record<NotificationChannel, boolean>>;

export interface AppNotification {
  id: string;
  event: NotificationEvent;
  prId: string;
  title: string;
  url: string | null;
  read: boolean;
  createdAt: string;
}

export type WebhookKind = "SLACK" | "TEAMS";

/** What the browser may know about a stored webhook: never the URL itself (it is a secret). */
export interface WebhookTargetView {
  kind: WebhookKind;
  configured: boolean;
  enabled: boolean;
  host: string | null;
}
