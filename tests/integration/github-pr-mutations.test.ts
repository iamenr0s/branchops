import { http, HttpResponse } from "msw";
import { setupServer } from "msw/node";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { createGitHubClient } from "@/lib/github/client";
import { GitHubError } from "@/lib/github/errors";
import { executeGitHubAction } from "@/lib/github/pr-mutations";
import type { PullRequestAction } from "@/types/pr-detail";
import { detailFixture } from "../fixtures/detail";

const API = "https://api.github.com";
const server = setupServer();
beforeAll(() => server.listen({ onUnhandledFrame: "error" }));
afterEach(() => {
  server.resetHandlers();
  vi.restoreAllMocks();
});
afterAll(() => server.close());

interface Call {
  method: string;
  path: string;
  body: unknown;
}

let calls: Call[];
let pauses: number[];
beforeEach(() => {
  calls = [];
  pauses = [];
  // The 1 s gap between mutations: record it and resolve immediately; leave every other timer alone.
  const real = globalThis.setTimeout;
  vi.spyOn(globalThis, "setTimeout").mockImplementation(((fn: () => void, ms?: number, ...args: unknown[]) => {
    if (ms === 1000) {
      pauses.push(ms);
      return real(fn, 0);
    }
    return real(fn, ms, ...args);
  }) as typeof setTimeout);
});

/** Records every request; `respond` picks the response per call. */
function record(respond: (c: Call) => Response = () => HttpResponse.json({})) {
  server.use(
    http.all(`${API}/*`, async ({ request }) => {
      const text = await request.text();
      const call = { method: request.method, path: decodeURIComponent(new URL(request.url).pathname), body: text ? JSON.parse(text) : null };
      calls.push(call);
      return respond(call);
    }),
  );
}

let n = 0;
const client = () => createGitHubClient({ token: "ghu_testTokenValueABCDEFGHIJKLMNOP", owner: `account:mut-${++n}`, sleep: async () => {} });
const ref = { owner: "acme", repo: "web", number: 42 };
const detail = detailFixture();
const exec = (action: PullRequestAction, d = detail) => executeGitHubAction(client(), ref, d, action);

describe("executeGitHubAction requests", () => {
  it("review sends event and commit_id, with body", async () => {
    record();
    expect(await exec({ type: "review", event: "REQUEST_CHANGES", body: "Fix" })).toBe("Changes requested");
    expect(calls).toEqual([{ method: "POST", path: "/repos/acme/web/pulls/42/reviews", body: { event: "REQUEST_CHANGES", commit_id: detail.headSha, body: "Fix" } }]);
  });

  it("review omits a blank body", async () => {
    record();
    await exec({ type: "review", event: "APPROVE", body: "   " });
    expect(calls[0]!.body).toEqual({ event: "APPROVE", commit_id: detail.headSha });
  });

  it("a COMMENT review submits and says so", async () => {
    record();
    expect(await exec({ type: "review", event: "COMMENT", body: "Looks fine" })).toBe("Review comment submitted");
    expect(calls[0]!.body).toEqual({ event: "COMMENT", commit_id: detail.headSha, body: "Looks fine" });
  });

  it("comment posts to the issue comments endpoint", async () => {
    record();
    await exec({ type: "comment", body: "Hello" });
    expect(calls).toEqual([{ method: "POST", path: "/repos/acme/web/issues/42/comments", body: { body: "Hello" } }]);
  });

  it("requestReviewers splits @org/team into team_reviewers", async () => {
    record();
    await exec({ type: "requestReviewers", reviewers: ["bob", "@acme/core", "carol"] });
    expect(calls).toEqual([{ method: "POST", path: "/repos/acme/web/pulls/42/requested_reviewers", body: { reviewers: ["bob", "carol"], team_reviewers: ["core"] } }]);
  });

  it("merge sends only merge_method and sha (no bypass/admin flags)", async () => {
    record();
    expect(await exec({ type: "merge", method: "SQUASH" })).toBe("Merged: squash and merge");
    expect(calls).toHaveLength(1);
    expect(calls[0]).toMatchObject({ method: "PUT", path: "/repos/acme/web/pulls/42/merge" });
    expect(Object.keys(calls[0]!.body as object).sort()).toEqual(["merge_method", "sha"]);
    expect(calls[0]!.body).toEqual({ merge_method: "squash", sha: detail.headSha });
  });

  it.each([["MERGE", "merge"], ["REBASE", "rebase"]] as const)("merge method %s is sent as %s", async (method, wire) => {
    record();
    await exec({ type: "merge", method });
    expect(calls[0]!.body).toEqual({ merge_method: wire, sha: detail.headSha });
  });

  it("updateBranch sends expected_head_sha", async () => {
    record(() => HttpResponse.json({ message: "Updating pull request branch." }, { status: 202 }));
    expect(await exec({ type: "updateBranch" })).toBe("Branch update started");
    expect(calls).toEqual([{ method: "PUT", path: "/repos/acme/web/pulls/42/update-branch", body: { expected_head_sha: detail.headSha } }]);
  });

  it.each([["close", "closed"], ["reopen", "open"]] as const)("%s PATCHes state %s", async (type, state) => {
    record();
    await exec({ type });
    expect(calls).toEqual([{ method: "PATCH", path: "/repos/acme/web/pulls/42", body: { state } }]);
  });

  it.each([["convertToDraft", "convertPullRequestToDraft"], ["markReady", "markPullRequestReadyForReview"]] as const)(
    "%s uses the GraphQL %s mutation with the node id",
    async (type, mutation) => {
      record(() => HttpResponse.json({ data: { [mutation]: { pullRequest: { id: detail.nodeId } } } }));
      await exec({ type });
      expect(calls).toHaveLength(1);
      expect(calls[0]).toMatchObject({ method: "POST", path: "/graphql", body: { variables: { id: detail.nodeId } } });
      expect((calls[0]!.body as { query: string }).query).toContain(mutation);
    },
  );

  it("draft toggles refuse without a node id and send nothing", async () => {
    record();
    await expect(exec({ type: "markReady" }, detailFixture({ nodeId: null }))).rejects.toMatchObject({ code: "VALIDATION" });
    expect(calls).toEqual([]);
  });
});

describe("assignees and labels", () => {
  it("names assignees the API ignored and pauses between the add and the remove", async () => {
    record((c) => (c.method === "POST" ? HttpResponse.json({ assignees: [{ login: "Bob" }] }) : HttpResponse.json({ assignees: [] })));
    const msg = await exec({ type: "setAssignees", add: ["bob", "mallory"], remove: ["carol"] });
    expect(msg).toBe("Assignees updated; GitHub could not assign mallory");
    expect(calls).toEqual([
      { method: "POST", path: "/repos/acme/web/issues/42/assignees", body: { assignees: ["bob", "mallory"] } },
      { method: "DELETE", path: "/repos/acme/web/issues/42/assignees", body: { assignees: ["carol"] } },
    ]);
    expect(pauses).toEqual([1000]);
  });

  it("only removes, without a POST or a pause, when nobody is added", async () => {
    record();
    expect(await exec({ type: "setAssignees", add: [], remove: ["carol"] })).toBe("Assignees updated");
    expect(calls).toEqual([{ method: "DELETE", path: "/repos/acme/web/issues/42/assignees", body: { assignees: ["carol"] } }]);
    expect(pauses).toEqual([]);
  });

  it("reports plain success when every assignee was applied", async () => {
    record(() => HttpResponse.json({ assignees: [{ login: "bob" }] }));
    expect(await exec({ type: "setAssignees", add: ["bob"], remove: [] })).toBe("Assignees updated");
    expect(pauses).toEqual([]);
  });

  it("adds labels, removes each one, and tolerates a 404 on DELETE", async () => {
    record((c) => (c.method === "DELETE" && c.path.endsWith("/gone") ? HttpResponse.json({ message: "Label does not exist" }, { status: 404 }) : HttpResponse.json([])));
    expect(await exec({ type: "setLabels", add: ["bug"], remove: ["gone", "needs review"] })).toBe("Labels updated");
    expect(calls.map((c) => [c.method, c.path])).toEqual([
      ["POST", "/repos/acme/web/issues/42/labels"],
      ["DELETE", "/repos/acme/web/issues/42/labels/gone"],
      ["DELETE", "/repos/acme/web/issues/42/labels/needs review"],
    ]);
    expect(calls[0]!.body).toEqual({ labels: ["bug"] });
    expect(pauses).toEqual([1000, 1000]);
  });

  it("propagates non-404 label errors", async () => {
    record(() => HttpResponse.json({ message: "Forbidden" }, { status: 403 }));
    await expect(exec({ type: "setLabels", add: [], remove: ["bug"] })).rejects.toMatchObject({ code: "FORBIDDEN" });
  });
});

describe("errors", () => {
  it("a 405 on merge becomes GitHubError CONFLICT", async () => {
    record(() => HttpResponse.json({ message: "Pull Request is not mergeable" }, { status: 405 }));
    const err = await exec({ type: "merge", method: "MERGE" }).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(GitHubError);
    expect(err).toMatchObject({ code: "CONFLICT", status: 405 });
    expect(calls).toHaveLength(1);
  });

  it("a 409 (head moved) on merge is also CONFLICT", async () => {
    record(() => HttpResponse.json({ message: "Head branch was modified" }, { status: 409 }));
    await expect(exec({ type: "merge", method: "MERGE" })).rejects.toMatchObject({ code: "CONFLICT", status: 409 });
  });
});
