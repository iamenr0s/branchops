import "server-only";
import type { Octokit } from "@octokit/core";
import { GitHubError } from "@/lib/github/errors";
import { MERGE_METHOD_LABEL } from "@/lib/pr/eligibility";
import type { PullRequestAction, PullRequestDetail } from "@/types/pr-detail";

// Every endpoint here is recorded as verified in docs/GITHUB_API_LIMITATIONS.md. Writes use the user's
// own token, so GitHub attributes them to the user and enforces the user's permissions and protection rules.
// Never sends admin/bypass options.

const MERGE_METHOD = { MERGE: "merge", SQUASH: "squash", REBASE: "rebase" } as const;
/** GitHub's guidance: pause between mutations to stay under secondary rate limits. */
const MUTATION_GAP_MS = 1000;
const pause = () => new Promise((r) => setTimeout(r, MUTATION_GAP_MS));

export interface PrRef {
  owner: string;
  repo: string;
  number: number;
}

const CONVERT_TO_DRAFT = `mutation ConvertToDraft($id: ID!) { convertPullRequestToDraft(input: { pullRequestId: $id }) { pullRequest { id } } }`;
const MARK_READY = `mutation MarkReady($id: ID!) { markPullRequestReadyForReview(input: { pullRequestId: $id }) { pullRequest { id } } }`;

/** Performs the write and returns a short result message. */
export async function executeGitHubAction(client: Octokit, ref: PrRef, detail: PullRequestDetail, action: PullRequestAction): Promise<string> {
  const base = { owner: ref.owner, repo: ref.repo };
  const issue = { ...base, issue_number: ref.number };
  const pull = { ...base, pull_number: ref.number };

  switch (action.type) {
    case "review":
      // Always send `event`: without it GitHub creates a pending review instead of submitting one.
      // `commit_id` pins the review to the head we revalidated against.
      await client.request("POST /repos/{owner}/{repo}/pulls/{pull_number}/reviews", {
        ...pull,
        event: action.event,
        commit_id: detail.headSha,
        ...(action.body.trim() ? { body: action.body } : {}),
      });
      return action.event === "APPROVE" ? "Approved" : action.event === "REQUEST_CHANGES" ? "Changes requested" : "Review comment submitted";

    case "comment":
      await client.request("POST /repos/{owner}/{repo}/issues/{issue_number}/comments", { ...issue, body: action.body });
      return "Comment added";

    case "requestReviewers": {
      const teams = action.reviewers.filter((r) => r.startsWith("@")).map((r) => r.split("/")[1]!);
      const users = action.reviewers.filter((r) => !r.startsWith("@"));
      await client.request("POST /repos/{owner}/{repo}/pulls/{pull_number}/requested_reviewers", { ...pull, reviewers: users, team_reviewers: teams });
      return `Review requested from ${action.reviewers.join(", ")}`;
    }

    case "setAssignees": {
      let ignored: string[] = [];
      if (action.add.length) {
        const { data } = await client.request("POST /repos/{owner}/{repo}/issues/{issue_number}/assignees", { ...issue, assignees: action.add });
        // GitHub silently ignores users who cannot be assigned; report them instead of claiming success.
        const now = new Set((data.assignees ?? []).map((a) => a.login.toLowerCase()));
        ignored = action.add.filter((l) => !now.has(l.toLowerCase()));
      }
      if (action.remove.length) {
        if (action.add.length) await pause();
        await client.request("DELETE /repos/{owner}/{repo}/issues/{issue_number}/assignees", { ...issue, assignees: action.remove });
      }
      return ignored.length ? `Assignees updated; GitHub could not assign ${ignored.join(", ")}` : "Assignees updated";
    }

    case "setLabels": {
      if (action.add.length) await client.request("POST /repos/{owner}/{repo}/issues/{issue_number}/labels", { ...issue, labels: action.add });
      for (const [i, name] of action.remove.entries()) {
        if (i > 0 || action.add.length) await pause();
        try {
          await client.request("DELETE /repos/{owner}/{repo}/issues/{issue_number}/labels/{name}", { ...issue, name });
        } catch (err) {
          // 404: the label was not on the PR any more, which is the desired end state.
          if (!(err instanceof GitHubError && err.code === "NOT_FOUND")) throw err;
        }
      }
      return "Labels updated";
    }

    case "convertToDraft":
    case "markReady": {
      // GraphQL-only operations (no REST equivalent).
      if (!detail.nodeId) throw new GitHubError("VALIDATION", null, "missing pull request node id");
      await client.graphql(action.type === "convertToDraft" ? CONVERT_TO_DRAFT : MARK_READY, { id: detail.nodeId });
      return action.type === "convertToDraft" ? "Converted to draft" : "Marked ready for review";
    }

    case "updateBranch":
      // 202 Accepted: GitHub updates the branch asynchronously. expected_head_sha rejects a stale head (422).
      await client.request("PUT /repos/{owner}/{repo}/pulls/{pull_number}/update-branch", { ...pull, expected_head_sha: detail.headSha });
      return "Branch update started";

    case "merge":
      // `sha` makes GitHub refuse the merge (409) if the head moved after our revalidation.
      // Merge-queue branches are refused earlier by eligibility; no admin/bypass parameters exist in this call.
      await client.request("PUT /repos/{owner}/{repo}/pulls/{pull_number}/merge", { ...pull, merge_method: MERGE_METHOD[action.method], sha: detail.headSha });
      return `Merged: ${MERGE_METHOD_LABEL[action.method].toLowerCase()}`;

    case "close":
    case "reopen":
      await client.request("PATCH /repos/{owner}/{repo}/pulls/{pull_number}", { ...pull, state: action.type === "close" ? "closed" : "open" });
      return action.type === "close" ? "Pull request closed" : "Pull request reopened";
  }
}
