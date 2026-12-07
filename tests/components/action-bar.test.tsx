import { act, renderHook, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ActionBar } from "@/components/pr-detail/action-bar";
import { ConversationTab } from "@/components/pr-detail/conversation-tab";
import { useRunAction } from "@/hooks/use-pr-detail";
import type { PullRequestAction, PullRequestDetail } from "@/types/pr-detail";
import { AUTHOR, detailFixture, VIEWER } from "../fixtures/detail";
import { newQueryClient, Providers, renderWithClient } from "./render";

const mocks = vi.hoisted(() => ({
  runAction: vi.fn(),
  toast: { info: vi.fn(), loading: vi.fn(() => "toast-1"), success: vi.fn(), error: vi.fn() },
}));
vi.mock("sonner", () => ({ toast: mocks.toast }));
vi.mock("@/server/actions/pull-requests", () => ({ runPullRequestAction: mocks.runAction }));

beforeEach(() => vi.clearAllMocks());

function bar(detail: PullRequestDetail, opts: { viewer?: string; pending?: boolean; simulated?: boolean } = {}) {
  const run = vi.fn<(a: PullRequestAction) => Promise<unknown>>().mockResolvedValue({});
  const view = renderWithClient(<ActionBar detail={detail} viewer={opts.viewer ?? VIEWER} run={run} pending={opts.pending ?? false} simulated={opts.simulated ?? false} />);
  return { ...view, run };
}
const button = (name: string | RegExp) => screen.getByRole("button", { name });

describe("ActionBar: merge", () => {
  it("merges only after confirmation, with the chosen method, and says simulated in demo mode", async () => {
    const { user, run } = bar(detailFixture(), { simulated: true });
    await user.click(screen.getByRole("combobox", { name: "Merge method" }));
    await user.click(await screen.findByRole("option", { name: "Rebase" }));
    await user.click(button(/^Merge$/));
    const dialog = screen.getByRole("alertdialog", { name: "Rebase and merge?" });
    expect(dialog).toHaveTextContent("protection rules are never bypassed");
    expect(dialog).toHaveTextContent("Simulated: nothing is sent to GitHub.");
    expect(run).not.toHaveBeenCalled();
    await user.click(within(dialog).getByRole("button", { name: "Merge" }));
    expect(run).toHaveBeenCalledWith({ type: "merge", method: "REBASE" });
  });

  it("names the only allowed method on the button and shows no method picker", () => {
    bar(detailFixture({ allowedMergeMethods: ["SQUASH"] }));
    expect(button(/Squash and merge/)).toBeInTheDocument();
    expect(screen.queryByRole("combobox", { name: "Merge method" })).not.toBeInTheDocument();
  });

  it.each([
    ["a merge queue", detailFixture({ mergeQueueEnabled: true }), "The base branch uses a merge queue; add it to the queue on GitHub"],
    ["read-only access", detailFixture({ viewerPermission: "READ" }), "Merging needs write access"],
    ["no merge methods", detailFixture({ allowedMergeMethods: [] }), "No merge methods are enabled for this repository"],
    ["conflicts", detailFixture({ pr: { mergeable: "CONFLICTING", mergeStateStatus: "DIRTY" } }), undefined],
  ])("keeps Merge focusable but disabled, with the reason, for %s", async (_case, detail, reason) => {
    const { user, run } = bar(detail);
    const merge = button(/merge/i);
    expect(merge).toHaveAttribute("aria-disabled", "true");
    expect(merge).toHaveAccessibleDescription(reason ?? expect.stringMatching(/.+/));
    await user.click(merge);
    expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument();
    expect(mocks.toast.info).toHaveBeenCalledWith(reason ?? expect.any(String));
    expect(run).not.toHaveBeenCalled();
  });
});

describe("ActionBar: other actions", () => {
  it("closes only after confirmation", async () => {
    const { user, run } = bar(detailFixture());
    await user.click(button("Close"));
    const dialog = screen.getByRole("alertdialog", { name: "Close this pull request?" });
    await user.click(within(dialog).getByRole("button", { name: "Cancel" }));
    expect(run).not.toHaveBeenCalled();
    await user.click(button("Close"));
    await user.click(screen.getByRole("button", { name: "Close pull request" }));
    expect(run).toHaveBeenCalledWith({ type: "close" });
  });

  it("offers Reopen instead of Close on a closed PR, but not on a merged one", async () => {
    const { user, run, unmount } = bar(detailFixture({ pr: { state: "CLOSED" } }));
    expect(screen.queryByRole("button", { name: "Close" })).not.toBeInTheDocument();
    await user.click(button("Reopen"));
    expect(run).toHaveBeenCalledWith({ type: "reopen" });
    unmount();
    bar(detailFixture({ pr: { state: "MERGED" } }));
    expect(button("Reopen")).toHaveAccessibleDescription("Merged pull requests cannot be reopened");
  });

  it("toggles draft state in the right direction", async () => {
    const { user, run, unmount } = bar(detailFixture());
    await user.click(button("Convert to draft"));
    expect(run).toHaveBeenCalledWith({ type: "convertToDraft" });
    unmount();
    const ready = bar(detailFixture({ pr: { isDraft: true } }));
    await ready.user.click(button("Ready for review"));
    expect(ready.run).toHaveBeenCalledWith({ type: "markReady" });
  });

  it("updates a branch that is behind, and explains why not otherwise", async () => {
    const { user, run, unmount } = bar(detailFixture({ pr: { isBehind: true } }));
    await user.click(button("Update branch"));
    expect(run).toHaveBeenCalledWith({ type: "updateBranch" });
    unmount();
    bar(detailFixture({ pr: { isBehind: false } }));
    expect(button("Update branch")).toHaveAccessibleDescription("Branch is already up to date with the base branch");
  });

  it("blocks every action while one is running", () => {
    bar(detailFixture({ pr: { isBehind: true } }), { pending: true });
    expect(screen.getByRole("toolbar", { name: "Pull request actions" })).toHaveAttribute("aria-busy", "true");
    expect(button("Update branch")).toHaveAttribute("aria-disabled", "true");
  });
});

describe("Picker", () => {
  it("drops unapplied picks when closed, so reopening starts from the PR's labels", async () => {
    const { user, run } = bar(detailFixture({ pr: { labels: [{ name: "bug", color: "d73a4a" }] } }));
    await user.click(button("Labels"));
    await user.click(screen.getByRole("option", { name: /enhancement/ }));
    expect(screen.getByRole("status")).toHaveTextContent("1 to add, 0 to remove");
    await user.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByRole("button", { name: "Apply" })).not.toBeInTheDocument());
    await user.click(button("Labels"));
    expect(screen.getByRole("status")).toHaveTextContent("No changes");
    expect(run).not.toHaveBeenCalled();
  });

  it("applies only the difference, and never offers the author as a reviewer", async () => {
    const { user, run } = bar(detailFixture({ pr: { labels: [{ name: "bug", color: "d73a4a" }] } }));
    await user.click(button("Labels"));
    expect(screen.getByRole("status")).toHaveTextContent("No changes");
    expect(screen.getByRole("button", { name: "Apply" })).toBeDisabled();
    await user.click(screen.getByRole("option", { name: /enhancement/ }));
    await user.click(screen.getByRole("option", { name: /bug/ }));
    expect(screen.getByRole("status")).toHaveTextContent("1 to add, 1 to remove");
    await user.click(screen.getByRole("button", { name: "Apply" }));
    expect(run).toHaveBeenCalledWith({ type: "setLabels", add: ["enhancement"], remove: ["bug"] });
    await waitFor(() => expect(screen.queryByRole("button", { name: "Apply" })).not.toBeInTheDocument());

    await user.click(button("Reviewers"));
    expect(screen.queryByRole("option", { name: new RegExp(AUTHOR) })).not.toBeInTheDocument();
    await user.click(screen.getByRole("option", { name: /bob/ }));
    await user.click(screen.getByRole("button", { name: "Apply" }));
    expect(run).toHaveBeenLastCalledWith({ type: "requestReviewers", reviewers: ["bob"] });
  });

  it("keeps already requested reviewers locked, since removing them is not supported", async () => {
    const { user } = bar(detailFixture({ pr: { requestedReviewers: ["bob"] } }));
    await user.click(button("Reviewers"));
    expect(screen.getByRole("option", { name: /bob/ })).toHaveAttribute("aria-disabled", "true");
  });

  it("stays open when applying fails, so the choice is not lost", async () => {
    const { user, run } = bar(detailFixture());
    run.mockRejectedValueOnce(new Error("Forbidden"));
    await user.click(button("Assignees"));
    await user.click(screen.getByRole("option", { name: /bob/ }));
    await user.click(screen.getByRole("button", { name: "Apply" }));
    expect(screen.getByRole("button", { name: "Apply" })).toBeInTheDocument();
  });

  it("cannot be opened without triage access", () => {
    bar(detailFixture({ viewerPermission: "READ" }));
    expect(button("Labels")).toHaveAccessibleDescription("Changing labels needs triage access or higher");
  });

  // Regression: the labels picker used to probe with a placeholder label "x", which never exists, so it was always disabled.
  it("opens the labels picker for anyone with triage access", () => {
    bar(detailFixture({ viewerPermission: "TRIAGE" }));
    expect(button("Labels")).not.toHaveAttribute("aria-disabled");
  });

  it("explains a disabled labels picker when the repository has no labels", () => {
    bar(detailFixture({ availableLabels: [] }));
    expect(button("Labels")).toHaveAccessibleDescription("This repository has no labels");
  });
});

describe("ReviewDialog", () => {
  it("approves by default, and needs a comment to request changes", async () => {
    const { user, run } = bar(detailFixture());
    await user.click(button("Review"));
    expect(screen.getByRole("radio", { name: /^Approve/ })).toBeChecked();
    await user.click(screen.getByRole("radio", { name: /^Request changes/ }));
    expect(screen.getByRole("button", { name: "Submit review" })).toBeDisabled();
    expect(screen.getByText("A comment is required", { selector: "p" })).toBeInTheDocument();
    await user.type(screen.getByLabelText("Comment"), "Please add tests");
    await user.click(screen.getByRole("button", { name: "Submit review" }));
    expect(run).toHaveBeenCalledWith({ type: "review", event: "REQUEST_CHANGES", body: "Please add tests" });
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
  });

  it("on your own PR, only allows a comment review and explains why", async () => {
    const { user, run } = bar(detailFixture(), { viewer: AUTHOR });
    await user.click(button("Review"));
    expect(screen.getByRole("radio", { name: /^Comment/ })).toBeChecked();
    const approve = screen.getByRole("radio", { name: /^Approve/ });
    expect(approve).toBeDisabled();
    expect(approve.closest("label")).toHaveTextContent("You cannot approve or request changes on your own pull request");
    await user.type(screen.getByLabelText("Comment"), "Self note");
    await user.click(screen.getByRole("button", { name: "Submit review" }));
    expect(run).toHaveBeenCalledWith({ type: "review", event: "COMMENT", body: "Self note" });
  });

  it("cannot be opened on a closed PR", () => {
    bar(detailFixture({ pr: { state: "CLOSED" } }));
    expect(button("Review")).toHaveAccessibleDescription("Only open pull requests can be reviewed");
  });
});

describe("failed actions", () => {
  // useRunAction reports the error in a toast; the controls must swallow the rejection and stay usable.
  const failing = () => vi.fn<(a: PullRequestAction) => Promise<unknown>>().mockRejectedValue(new Error("GitHub said no"));
  const failingBar = (detail: PullRequestDetail) => {
    const run = failing();
    const view = renderWithClient(<ActionBar detail={detail} viewer={VIEWER} run={run} pending={false} simulated={false} />);
    return { ...view, run };
  };

  it("swallows the rejection from every button and confirmation, leaving the bar usable", async () => {
    const open = failingBar(detailFixture({ pr: { isBehind: true } }));
    await open.user.click(button(/^Squash and merge$|^Merge$/));
    await open.user.click(within(screen.getByRole("alertdialog")).getByRole("button", { name: "Merge" }));
    await open.user.click(button("Convert to draft"));
    await open.user.click(button("Update branch"));
    await open.user.click(button("Close"));
    await open.user.click(screen.getByRole("button", { name: "Close pull request" }));
    expect(open.run.mock.calls.map(([a]) => a.type)).toEqual(["merge", "convertToDraft", "updateBranch", "close"]);
    expect(button("Update branch")).not.toHaveAttribute("aria-disabled", "true");
    open.unmount();

    const closed = failingBar(detailFixture({ pr: { state: "CLOSED" } }));
    await closed.user.click(button("Reopen"));
    expect(closed.run).toHaveBeenCalledWith({ type: "reopen" });
  });

  it("keeps the review dialog open with its comment when submitting fails, and Cancel closes it unsent", async () => {
    const { user, run } = failingBar(detailFixture());
    await user.click(button("Review"));
    await user.type(screen.getByLabelText("Comment"), "Looks good");
    await user.click(screen.getByRole("button", { name: "Submit review" }));
    expect(run).toHaveBeenCalledOnce();
    expect(screen.getByRole("dialog")).toBeInTheDocument();
    expect(screen.getByLabelText("Comment")).toHaveValue("Looks good");
    await user.click(screen.getByRole("button", { name: "Cancel" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(run).toHaveBeenCalledOnce();
  });

  it("keeps a comment's text when posting it fails", async () => {
    const run = failing();
    const { user } = renderWithClient(<ConversationTab detail={detailFixture()} viewer={VIEWER} run={run} pending={false} now={new Date("2026-11-25T12:00:00Z")} />);
    const box = screen.getByRole("textbox", { name: "Add a comment" });
    await user.type(box, "Ship it");
    await user.click(screen.getByRole("button", { name: "Comment" }));
    expect(run).toHaveBeenCalledWith({ type: "comment", body: "Ship it" });
    expect(box).toHaveValue("Ship it");
  });
});

describe("useRunAction", () => {
  const pr = detailFixture().pr;
  const ok = (simulated: boolean) => ({ ok: true, simulated, data: { message: "Closed", pr } });

  function hook() {
    const client = newQueryClient();
    const invalidate = vi.spyOn(client, "invalidateQueries");
    const { result } = renderHook(() => useRunAction(pr.id), { wrapper: ({ children }) => <Providers client={client}>{children}</Providers> });
    return { result, invalidate };
  }

  it("reuses the idempotency key when the same action is retried after a failure, and uses a new one after success", async () => {
    mocks.runAction.mockResolvedValueOnce({ ok: false, error: "Rate limited" }).mockResolvedValue(ok(false));
    const { result } = hook();
    await act(() => result.current.mutateAsync({ type: "close" }).catch(() => undefined));
    await act(() => result.current.mutateAsync({ type: "close" }));
    await act(() => result.current.mutateAsync({ type: "close" }));
    const keys = mocks.runAction.mock.calls.map(([input]) => input.idempotencyKey);
    expect(keys[0]).toBe(keys[1]);
    expect(keys[2]).not.toBe(keys[1]);
    expect(mocks.toast.error).toHaveBeenCalledWith("Action not completed", { id: "toast-1", description: "Rate limited" });
  });

  it("uses a new key for a different action", async () => {
    mocks.runAction.mockResolvedValue({ ok: false, error: "no" });
    const { result } = hook();
    await act(() => result.current.mutateAsync({ type: "close" }).catch(() => undefined));
    await act(() => result.current.mutateAsync({ type: "updateBranch" }).catch(() => undefined));
    const [a, b] = mocks.runAction.mock.calls.map(([input]) => input.idempotencyKey);
    expect(a).not.toBe(b);
  });

  it("labels simulated results and refreshes the PR, its files and the list", async () => {
    mocks.runAction.mockResolvedValue(ok(true));
    const { result, invalidate } = hook();
    await act(() => result.current.mutateAsync({ type: "close" }));
    expect(mocks.toast.success).toHaveBeenCalledWith("Closed", { id: "toast-1", description: "Simulated: nothing was sent to GitHub." });
    expect(invalidate).toHaveBeenCalledTimes(3);
  });

  it("names the PR on GitHub for a real result", async () => {
    mocks.runAction.mockResolvedValue(ok(false));
    const { result } = hook();
    await act(() => result.current.mutateAsync({ type: "close" }));
    expect(mocks.toast.success).toHaveBeenCalledWith("Closed", { id: "toast-1", description: `${pr.repoFullName}#${pr.number} on GitHub` });
  });
});
