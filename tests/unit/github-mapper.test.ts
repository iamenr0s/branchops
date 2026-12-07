import { describe, expect, it } from "vitest";
import { DEFAULT_REPO_SETTINGS, mapCIStatus, mapPullRequest, mapRepository } from "@/lib/github/mapper";
import { gqlPullRequest } from "../fixtures/github";

const repo = { owner: "acme", name: "web" };

describe("mapCIStatus", () => {
  it.each([
    ["SUCCESS", "SUCCESS"],
    ["FAILURE", "FAILURE"],
    ["ERROR", "FAILURE"],
    ["PENDING", "PENDING"],
    ["EXPECTED", "PENDING"],
    [null, "NONE"],
    [undefined, "NONE"],
    ["SOMETHING_NEW", "NONE"],
  ] as const)("%s → %s", (input, out) => {
    expect(mapCIStatus(input)).toBe(out);
  });
});

describe("mapPullRequest", () => {
  it("maps the base fixture", () => {
    const pr = mapPullRequest(gqlPullRequest(), repo);
    expect(pr.id).toBe("acme/web#42");
    expect(pr.repoFullName).toBe("acme/web");
    expect(pr.author).toEqual({ login: "alice", name: null, avatarUrl: "https://avatars.example/alice", isBot: false });
    expect(pr.ciStatus).toBe("SUCCESS");
    expect(pr.labels).toEqual([{ name: "bug", color: "d73a4a" }]);
    expect(pr.approvals).toBe(1);
    expect(pr.reviewers).toEqual(["dave"]);
    expect(pr.firstReviewAt).toBe("2026-11-02T10:00:00Z");
    expect(pr.isBehind).toBe(false);
  });

  it("suffixes bot logins with [bot] once", () => {
    const bot = mapPullRequest(gqlPullRequest({ author: { __typename: "Bot", login: "dependabot", avatarUrl: null } }), repo).author;
    expect(bot).toMatchObject({ login: "dependabot[bot]", isBot: true });
    const already = mapPullRequest(gqlPullRequest({ author: { __typename: "Bot", login: "renovate[bot]", avatarUrl: null } }), repo).author;
    expect(already.login).toBe("renovate[bot]");
  });

  it("maps a deleted author to ghost", () => {
    expect(mapPullRequest(gqlPullRequest({ author: null }), repo).author).toEqual({ login: "ghost", name: null, avatarUrl: null, isBot: false });
  });

  it("counts unresolved threads", () => {
    const pr = mapPullRequest(gqlPullRequest({ reviewThreads: { nodes: [{ isResolved: false }, { isResolved: true }, null, { isResolved: false }] } }), repo);
    expect(pr.unresolvedThreads).toBe(2);
  });

  it("defaults reviewDecision, merge state and rollup", () => {
    const pr = mapPullRequest(gqlPullRequest({ reviewDecision: null, mergeStateStatus: "SOMETHING_NEW", commits: { nodes: [] } }), repo);
    expect(pr.reviewDecision).toBe("NONE");
    expect(pr.mergeStateStatus).toBe("UNKNOWN");
    expect(pr.ciStatus).toBe("NONE");
    expect(mapPullRequest(gqlPullRequest({ mergeStateStatus: null }), repo).mergeStateStatus).toBe("UNKNOWN");
  });

  it("sets isBehind for BEHIND", () => {
    const pr = mapPullRequest(gqlPullRequest({ mergeStateStatus: "BEHIND" }), repo);
    expect(pr.mergeStateStatus).toBe("BEHIND");
    expect(pr.isBehind).toBe(true);
  });

  it("maps team review requests to @org/team and drops empty ones", () => {
    const pr = mapPullRequest(
      gqlPullRequest({
        reviewRequests: {
          nodes: [
            { requestedReviewer: { __typename: "User", login: "carol" } },
            { requestedReviewer: { __typename: "Team", combinedSlug: "acme/platform" } },
            { requestedReviewer: null },
            { requestedReviewer: { __typename: "Mannequin" } },
            null,
          ],
        },
      }),
      repo,
    );
    expect(pr.requestedReviewers).toEqual(["carol", "@acme/platform"]);
  });

  it("tolerates null connections", () => {
    const pr = mapPullRequest(gqlPullRequest({ labels: null, assignees: null, reviewRequests: null, latestOpinionatedReviews: null, firstReview: null, reviewThreads: null, commits: null }), repo);
    expect(pr).toMatchObject({ labels: [], assignees: [], requestedReviewers: [], reviewers: [], approvals: 0, firstReviewAt: null, unresolvedThreads: 0, ciStatus: "NONE" });
  });
});

describe("mapRepository", () => {
  const node = {
    name: "web",
    nameWithOwner: "acme/web",
    isPrivate: true,
    owner: { login: "acme" },
    defaultBranchRef: null,
    mergeCommitAllowed: false,
    squashMergeAllowed: true,
    rebaseMergeAllowed: true,
  };

  it("lists every merge method the repository allows, merge commits first", () => {
    expect(mapRepository({ ...node, mergeCommitAllowed: true }, DEFAULT_REPO_SETTINGS).allowedMergeMethods).toEqual(["MERGE", "SQUASH", "REBASE"]);
    expect(mapRepository({ ...node, mergeCommitAllowed: true, squashMergeAllowed: false, rebaseMergeAllowed: false }, DEFAULT_REPO_SETTINGS).allowedMergeMethods).toEqual(["MERGE"]);
  });

  it("maps merge methods, default branch fallback and settings", () => {
    const r = mapRepository(node, { ...DEFAULT_REPO_SETTINGS, favourite: true, importance: 4 });
    expect(r).toMatchObject({ id: "acme/web", owner: "acme", name: "web", isPrivate: true, defaultBranch: "main", allowedMergeMethods: ["SQUASH", "REBASE"], favourite: true, importance: 4, included: true });
    expect(mapRepository({ ...node, defaultBranchRef: { name: "trunk" } }, DEFAULT_REPO_SETTINGS).defaultBranch).toBe("trunk");
  });
});
