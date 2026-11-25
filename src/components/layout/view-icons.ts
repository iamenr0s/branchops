import {
  Archive, Bot, CircleCheckBig, CircleSlash, CircleX, Clock, Eye, GitMerge, GitPullRequest, GitPullRequestDraft,
  type LucideIcon, ThumbsUp, TriangleAlert, User, UserCheck,
} from "lucide-react";
import type { ViewId } from "@/lib/validation/filters";

export const VIEW_ICONS: Record<ViewId, LucideIcon> = {
  all: GitPullRequest,
  mine: User,
  "needs-my-review": UserCheck,
  "awaiting-review": Eye,
  approved: ThumbsUp,
  ready: CircleCheckBig,
  blocked: CircleSlash,
  "failed-checks": CircleX,
  conflicts: TriangleAlert,
  stale: Clock,
  drafts: GitPullRequestDraft,
  dependencies: Bot,
  "recently-merged": Archive,
  "merged-this-week": GitMerge,
};
