import { describe, expect, it } from "vitest";
import { mapFile, mapPullRequestDetail, MAX_PATCH_BYTES, type GqlDetailPullRequest, type GqlDetailResponse } from "@/lib/github/pr-detail";
import { gqlPullRequest } from "../fixtures/github";

const user = (login: string) => ({ __typename: "User", login, avatarUrl: `https://avatars.example/${login}` });
type Context = NonNullable<NonNullable<NonNullable<GqlDetailPullRequest["checksCommit"]>["nodes"]>[number]>["commit"]["statusCheckRollup"];
type Ctx = NonNullable<NonNullable<NonNullable<Context>["contexts"]>["nodes"]>[number];
const run = (name: string, status: string, conclusion: string | null, isRequired = false): Ctx => ({
  __typename: "CheckRun", name, status, conclusion, detailsUrl: `https://ci.example/${name}`, title: `${name} title`, isRequired,
});

function response(pr: Partial<GqlDetailPullRequest> = {}, repo: Partial<NonNullable<GqlDetailResponse["repository"]>> = {}): GqlDetailResponse {
  return {
    repository: {
      viewerPermission: "WRITE",
      mergeCommitAllowed: false,
      squashMergeAllowed: true,
      rebaseMergeAllowed: true,
      labels: { nodes: [{ name: "bug", color: "d73a4a" }, null] },
      assignableUsers: { nodes: [{ login: "alice" }, { login: "bob" }] },
      pullRequest: {
        ...gqlPullRequest(),
        id: "PR_kwDO42",
        body: "## Hello",
        headRefOid: "f".repeat(40),
        isMergeQueueEnabled: false,
        viewerCanUpdateBranch: true,
        reviews: {
          nodes: [
            { id: "rv2", state: "APPROVED", body: "LGTM", submittedAt: "2026-11-03T10:00:00Z", author: user("dave") },
            { id: "rv1", state: "PENDING", body: "draft", submittedAt: null, author: user("viewer") },
            { id: "rv3", state: "PENDING", body: "draft2", submittedAt: "2026-11-04T10:00:00Z", author: user("viewer") },
            { id: "rv4", state: "COMMENTED", body: "q", submittedAt: "2026-11-02T10:00:00Z", author: user("carol") },
            null,
          ],
        },
        comments: { nodes: [{ id: "c1", body: "Nice", createdAt: "2026-11-05T10:00:00Z", author: user("bob") }] },
        threads: { nodes: [{ id: "t1", path: "src/a.ts", line: 3, isResolved: false, comments: { nodes: [{ id: "tc1", body: "why?", createdAt: "2026-11-02T11:00:00Z", author: user("carol") }] } }] },
        history: {
          totalCount: 2,
          nodes: [
            { commit: { oid: "1".repeat(40), messageHeadline: "Initial", committedDate: "2026-11-01T11:00:00Z", author: { name: "Alice", user: { login: "alice", avatarUrl: "a" } } } },
            { commit: { oid: "2".repeat(40), messageHeadline: "Fix", committedDate: "2026-11-06T11:00:00Z", author: { name: "Some One", user: null } } },
          ],
        },
        checksCommit: {
          nodes: [{
            commit: {
              statusCheckRollup: {
                contexts: {
                  nodes: [
                    run("build", "COMPLETED", "SUCCESS", true),
                    run("e2e", "IN_PROGRESS", null),
                    run("slow", "COMPLETED", "TIMED_OUT"),
                    run("cancelled", "COMPLETED", "CANCELLED"),
                    run("optional", "COMPLETED", "SKIPPED"),
                    run("info", "COMPLETED", "NEUTRAL"),
                    { __typename: "StatusContext", context: "ci/legacy", state: "ERROR", targetUrl: "https://legacy.example/1", description: "boom", isRequired: true },
                    { __typename: "StatusContext", context: "ci/ok", state: "SUCCESS", targetUrl: null, description: null, isRequired: false },
                    { __typename: "StatusContext", context: "ci/wait", state: "PENDING", targetUrl: null, description: null, isRequired: false },
                  ],
                },
              },
            },
          }],
        },
        timelineItems: {
          nodes: [
            { __typename: "LabeledEvent", createdAt: "2026-11-01T12:00:00Z", actor: { login: "alice" }, label: { name: "bug" } },
            { __typename: "ReviewRequestedEvent", createdAt: "2026-11-01T10:30:00Z", actor: { login: "alice" }, requestedReviewer: { __typename: "Team", name: "core" } },
            { __typename: "AssignedEvent", createdAt: "2026-11-07T10:00:00Z", actor: null, assignee: { __typename: "User", login: "bob" } },
            { __typename: "SomethingNew", createdAt: "2026-11-07T11:00:00Z" },
          ],
        },
        ...pr,
      },
      ...repo,
    },
  };
}

const map = (res: GqlDetailResponse = response()) => mapPullRequestDetail(res, "acme", "web")!;

describe("mapPullRequestDetail", () => {
  it("maps check run and status context states", () => {
    const states = Object.fromEntries(map().checks.map((c) => [c.name, c.state]));
    expect(states).toEqual({
      build: "SUCCESS", e2e: "PENDING", slow: "FAILURE", cancelled: "FAILURE", optional: "SKIPPED", info: "NEUTRAL",
      "ci/legacy": "FAILURE", "ci/ok": "SUCCESS", "ci/wait": "PENDING",
    });
  });

  it("passes isRequired through and maps detailsUrl/targetUrl to url", () => {
    const checks = map().checks;
    expect(checks.find((c) => c.name === "build")).toEqual({ name: "build", state: "SUCCESS", required: true, url: "https://ci.example/build", summary: "build title" });
    expect(checks.find((c) => c.name === "ci/legacy")).toEqual({ name: "ci/legacy", state: "FAILURE", required: true, url: "https://legacy.example/1", summary: "boom" });
    expect(checks.find((c) => c.name === "ci/ok")).toMatchObject({ required: false, url: null });
  });

  it("excludes PENDING reviews", () => {
    expect(map().reviews.map((r) => r.id)).toEqual(["rv2", "rv4"]);
  });

  it("merges events with typed items into one sorted timeline", () => {
    const t = map().timeline;
    const sorted = [...t].sort((a, b) => a.at.localeCompare(b.at));
    expect(t).toEqual(sorted);
    expect(t.map((e) => e.kind)).toEqual(["OPENED", "REVIEW_REQUESTED", "COMMITTED", "LABELED", "REVIEWED", "REVIEWED", "COMMENTED", "COMMITTED", "ASSIGNED"]);
    expect(t.find((e) => e.kind === "REVIEW_REQUESTED")?.detail).toBe("core");
    expect(t.find((e) => e.kind === "ASSIGNED")).toMatchObject({ actor: "ghost", detail: "bob" });
    expect(t.find((e) => e.kind === "LABELED")?.detail).toBe("bug");
  });

  it("maps repository-level fields", () => {
    const d = map();
    expect(d.allowedMergeMethods).toEqual(["SQUASH", "REBASE"]);
    expect(d.viewerPermission).toBe("WRITE");
    expect(d.nodeId).toBe("PR_kwDO42");
    expect(d.headSha).toBe("f".repeat(40));
    expect(d.availableLabels).toEqual([{ name: "bug", color: "d73a4a" }]);
    expect(d.assignableUsers).toEqual(["alice", "bob"]);
    expect(d.viewerCanUpdateBranch).toBe(true);
    expect(d.mergeQueueEnabled).toBe(false);
    expect(d.threads[0]).toMatchObject({ id: "t1", isResolved: false, comments: [{ id: "tc1", body: "why?" }] });
    expect(d.commits[1]!.author).toMatchObject({ login: "Some One", avatarUrl: null });
  });

  it("maps every merge method flag", () => {
    expect(map(response({}, { mergeCommitAllowed: true, squashMergeAllowed: false, rebaseMergeAllowed: false })).allowedMergeMethods).toEqual(["MERGE"]);
  });

  it("treats a null viewerPermission as NONE", () => {
    expect(map(response({}, { viewerPermission: null })).viewerPermission).toBe("NONE");
  });

  it("returns null when the repository or pull request is missing", () => {
    expect(mapPullRequestDetail({ repository: null }, "acme", "web")).toBeNull();
    expect(mapPullRequestDetail(response({}, { pullRequest: null }), "acme", "web")).toBeNull();
  });

  it("sets commitsTruncated from totalCount", () => {
    expect(map().commitsTruncated).toBe(false);
    const res = response();
    res.repository!.pullRequest!.history.totalCount = 250;
    expect(map(res).commitsTruncated).toBe(true);
  });

  it("tolerates a missing status rollup", () => {
    expect(map(response({ checksCommit: { nodes: [{ commit: { statusCheckRollup: null } }] } })).checks).toEqual([]);
  });
});

describe("mapFile", () => {
  const file = { filename: "src/a.ts", status: "modified", additions: 1, deletions: 0, patch: "@@ -1 +1 @@\n+x" };

  it("keeps small patches and maps the previous name", () => {
    expect(mapFile({ ...file, status: "renamed", previous_filename: "src/old.ts" })).toEqual({
      path: "src/a.ts", previousPath: "src/old.ts", status: "renamed", additions: 1, deletions: 0, patch: file.patch,
    });
  });

  it("drops patches above MAX_PATCH_BYTES and keeps one exactly at the limit", () => {
    expect(mapFile({ ...file, patch: "x".repeat(MAX_PATCH_BYTES + 1) }).patch).toBeNull();
    expect(mapFile({ ...file, patch: "x".repeat(MAX_PATCH_BYTES) }).patch).toHaveLength(MAX_PATCH_BYTES);
  });

  it("maps a missing patch to null and an unknown status to changed", () => {
    const { patch: _p, ...noPatch } = file;
    void _p;
    expect(mapFile(noPatch).patch).toBeNull();
    expect(mapFile({ ...file, status: "exploded" }).status).toBe("changed");
  });
});
