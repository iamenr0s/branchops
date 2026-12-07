import { describe, expect, it, vi } from "vitest";
import { buildColumns, GROUP_VALUE_LABEL, type PrScores } from "@/components/pr-table/columns";
import { CATEGORY_LABEL } from "@/lib/scoring/score";
import { prFixture } from "../fixtures/detail";

vi.mock("@/server/actions/pull-requests", () => ({ runPullRequestAction: vi.fn() }));

// Sorting and grouping read these accessors; the table only calls them for the column in use.
const pr = prFixture({
  id: "acme/web#7", title: "Fix login", headRef: "fix/login", additions: 12, deletions: 3, mergeable: "CONFLICTING", mergeStateStatus: "DIRTY",
  createdAt: "2026-11-01T00:00:00Z", updatedAt: "2026-11-02T00:00:00Z",
  labels: [{ name: "bug", color: "d73a4a" }, { name: "ui", color: "0e8a16" }],
});
const scores: PrScores = new Map([[pr.id, { score: 42, parts: [], multiplier: 1, category: "conflicts" }]]);

function values(target = pr, s = scores) {
  return Object.fromEntries(
    buildColumns(new Date(), () => {}, s).flatMap((c) => ("accessorFn" in c && c.accessorFn ? [[c.id, c.accessorFn(target, 0)]] : [])),
  );
}

describe("PR table column values", () => {
  it("derives every sortable or groupable value from the pull request", () => {
    expect(values()).toEqual({
      repo: pr.repoFullName, org: pr.owner, title: "Fix login", priority: 42, author: pr.author.login, branches: "fix/login",
      review: pr.reviewDecision, ci: pr.ciStatus, readiness: "BLOCKED", category: "conflicts", conflicts: 1,
      conversations: pr.unresolvedThreads, changes: 15, labels: "bug, ui", created: "2026-11-01T00:00:00Z", updated: "2026-11-02T00:00:00Z",
    });
  });

  it("ranks an unscored PR at zero, waiting, and without conflicts when mergeable", () => {
    const v = values(prFixture({ mergeable: "MERGEABLE" }), new Map());
    expect(v).toMatchObject({ priority: 0, category: "waiting", conflicts: 0 });
  });
});

describe("group headers", () => {
  it("name each grouped value in words", () => {
    expect(GROUP_VALUE_LABEL.review!("CHANGES_REQUESTED")).toBe("Changes requested");
    expect(GROUP_VALUE_LABEL.ci!("FAILURE")).toBe("Failing");
    expect(GROUP_VALUE_LABEL.readiness!("READY")).toBe("Ready");
    expect(GROUP_VALUE_LABEL.category!("closed")).toBe(CATEGORY_LABEL.closed);
  });
});
