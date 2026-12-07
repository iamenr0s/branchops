import { screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { BulkDialog } from "@/components/bulk/bulk-dialog";
import type { BulkActionType } from "@/lib/validation/bulk";
import type { PullRequest } from "@/types/pr";
import { prFixture } from "../fixtures/detail";
import { renderWithClient } from "./render";

const mocks = vi.hoisted(() => ({ preview: vi.fn(), run: vi.fn(), toast: { success: vi.fn(), warning: vi.fn() } }));
vi.mock("@/server/actions/bulk", () => ({ previewBulkAction: mocks.preview, runBulkAction: mocks.run }));
vi.mock("sonner", () => ({ toast: mocks.toast }));

const prs: PullRequest[] = [prFixture({ id: "acme/web#1", title: "Add login" }), prFixture({ id: "acme/web#2", title: "Fix footer" })];
const previewOk = {
  ok: true as const,
  data: [
    { prId: "acme/web#1", title: "Add login", eligible: true, reason: null },
    { prId: "acme/web#2", title: "Fix footer", eligible: false, reason: "Required checks are failing" },
  ],
};

function open(type: BulkActionType, simulated = false, selected = prs) {
  const onClose = vi.fn();
  const onFinished = vi.fn();
  const view = renderWithClient(
    <BulkDialog type={type} selected={selected} labels={["bug", "ui"]} people={["bob", "carol"]} simulated={simulated} onClose={onClose} onFinished={onFinished} />,
  );
  return { ...view, onClose, onFinished };
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.preview.mockResolvedValue(previewOk);
});

describe("BulkDialog", () => {
  it("checks eligibility at once for an action without inputs, and lists eligible and skipped PRs with the reason", async () => {
    open("close");
    expect(await screen.findByText("1 eligible")).toBeInTheDocument();
    expect(mocks.preview).toHaveBeenCalledWith({ action: { type: "close" }, prIds: ["acme/web#1", "acme/web#2"] });
    const list = screen.getByRole("list", { name: "Affected pull requests" });
    expect(within(list).getByText("Add login")).toBeInTheDocument();
    expect(within(list).getByText("Required checks are failing")).toBeInTheDocument();
    expect(screen.getByText(/1 will be skipped/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Close 1 pull request" })).toBeEnabled();
  });

  it("runs only the eligible PRs, each with its own idempotency key, and shows per-PR results", async () => {
    mocks.run.mockResolvedValue({ ok: true, simulated: false, data: [{ prId: "acme/web#1", ok: true, message: "Closed" }] });
    const { user, onFinished, onClose } = open("close");
    await user.click(await screen.findByRole("button", { name: "Close 1 pull request" }));

    const results = await screen.findByRole("list", { name: "Results" });
    const [call] = mocks.run.mock.calls[0]!;
    expect(call.action).toEqual({ type: "close" });
    expect(call.items).toEqual([{ prId: "acme/web#1", idempotencyKey: expect.stringMatching(/^[0-9a-f-]{36}$/) }]);
    expect(within(results).getByText("Closed")).toBeInTheDocument();
    expect(within(results).getByText("Skipped: Required checks are failing")).toBeInTheDocument();
    expect(mocks.toast.success).toHaveBeenCalledWith("Close pull requests: 1 succeeded, 1 skipped", { description: undefined });

    await user.click(screen.getByRole("button", { name: "Done" }));
    expect(onFinished).toHaveBeenCalledOnce();
    expect(onClose).toHaveBeenCalledOnce();
  });

  it("reuses the same idempotency keys when a failed run is retried, so nothing is done twice", async () => {
    mocks.run.mockResolvedValueOnce({ ok: false, error: "Another bulk operation is running." });
    mocks.run.mockResolvedValueOnce({ ok: true, simulated: false, data: [{ prId: "acme/web#1", ok: true, message: "Closed" }] });
    const { user } = open("close");
    await user.click(await screen.findByRole("button", { name: "Close 1 pull request" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Another bulk operation is running.");
    await user.click(screen.getByRole("button", { name: "Close 1 pull request" }));
    await screen.findByRole("list", { name: "Results" });
    expect(mocks.run.mock.calls[1]![0].items).toEqual(mocks.run.mock.calls[0]![0].items);
  });

  it("reports per-PR failures as a warning and labels simulated results", async () => {
    mocks.preview.mockResolvedValue({ ok: true, data: previewOk.data.map((p) => ({ ...p, eligible: true, reason: null })) });
    mocks.run.mockResolvedValue({
      ok: true,
      simulated: true,
      data: [
        { prId: "acme/web#1", ok: true, message: "Approved" },
        { prId: "acme/web#2", ok: false, error: "You cannot approve your own pull request" },
      ],
    });
    const { user } = open("approve", true);
    expect(screen.getByText(/Simulated: nothing is sent to GitHub\./)).toBeInTheDocument();
    await user.click(await screen.findByRole("button", { name: "Approve 2 pull requests" }));
    const results = await screen.findByRole("list", { name: "Results" });
    expect(within(results).getByText("Approved (simulated)")).toBeInTheDocument();
    expect(within(results).getByText("You cannot approve your own pull request")).toBeInTheDocument();
    expect(mocks.toast.warning).toHaveBeenCalledWith("Approve eligible pull requests: 1 succeeded, 1 failed", {
      description: "Simulated: nothing was sent to GitHub.",
    });
  });

  it("cannot run when nothing is eligible", async () => {
    mocks.preview.mockResolvedValue({ ok: true, data: previewOk.data.map((p) => ({ ...p, eligible: false, reason: "Draft" })) });
    open("updateBranch");
    expect(await screen.findByText("0 eligible")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Update 0 pull requests" })).toBeDisabled();
  });

  it("shows a failed eligibility check and lets the user retry it", async () => {
    mocks.preview.mockRejectedValueOnce(new Error("network"));
    const { user } = open("close");
    expect(await screen.findByRole("alert")).toHaveTextContent("Eligibility could not be checked.");
    await user.click(screen.getByRole("button", { name: "Retry check" }));
    expect(await screen.findByText("1 eligible")).toBeInTheDocument();
  });

  it("asks for a merge method first, defaulting to squash", async () => {
    const { user } = open("merge");
    expect(mocks.preview).not.toHaveBeenCalled();
    expect(screen.getByRole("combobox", { name: "Merge method" })).toHaveTextContent(/squash/i);
    await user.click(screen.getByRole("button", { name: "Check eligibility" }));
    await screen.findByText("1 eligible");
    expect(mocks.preview).toHaveBeenCalledWith({ action: { type: "merge", method: "SQUASH" }, prIds: ["acme/web#1", "acme/web#2"] });
    await user.click(screen.getByRole("button", { name: "Back" }));
    expect(screen.getByRole("button", { name: "Check eligibility" })).toBeInTheDocument();
  });

  it("needs at least one label before checking, then sends the picked labels", async () => {
    const { user } = open("setLabels");
    const check = screen.getByRole("button", { name: "Check eligibility" });
    expect(check).toBeDisabled();
    await user.click(screen.getByRole("button", { name: "Labels" }));
    await user.click(await screen.findByRole("option", { name: /^ui/ }));
    await user.keyboard("{Escape}");
    await waitFor(() => expect(check).toBeEnabled());
    await user.click(check);
    await screen.findByText("1 eligible");
    expect(mocks.preview).toHaveBeenCalledWith({ action: { type: "setLabels", add: ["ui"], remove: [] }, prIds: expect.any(Array) });
  });

  it("needs at least one reviewer before checking", async () => {
    const { user } = open("requestReviewers");
    expect(screen.getByRole("button", { name: "Check eligibility" })).toBeDisabled();
    await user.click(screen.getByRole("button", { name: "Reviewers" }));
    await user.click(await screen.findByRole("option", { name: /^carol/ }));
    await user.keyboard("{Escape}");
    await user.click(screen.getByRole("button", { name: "Check eligibility" }));
    await screen.findByText("1 eligible");
    expect(mocks.preview.mock.calls[0]![0].action).toEqual({ type: "requestReviewers", reviewers: ["carol"] });
  });

  it("sends the merge method picked, and keeps the form open with the reason when the check fails", async () => {
    mocks.preview.mockResolvedValue({ ok: false, error: "Rate limited by GitHub" });
    const { user } = open("merge");
    await user.click(screen.getByRole("combobox", { name: "Merge method" }));
    await user.click(await screen.findByRole("option", { name: "Rebase and merge" }));
    await user.click(screen.getByRole("button", { name: "Check eligibility" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Rate limited by GitHub");
    expect(mocks.preview.mock.calls[0]![0].action).toEqual({ type: "merge", method: "REBASE" });
    expect(screen.getByRole("button", { name: "Check eligibility" })).toBeInTheDocument();
  });

  it("says the run did not complete when it fails outright, and lets it be retried", async () => {
    mocks.run.mockRejectedValueOnce(new Error("network"));
    const { user } = open("close");
    await user.click(await screen.findByRole("button", { name: "Close 1 pull request" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("The bulk operation did not complete. Retry to finish the remaining pull requests.");
    expect(screen.getByRole("button", { name: "Close 1 pull request" })).toBeEnabled();
  });

  it("cannot be dismissed while checking, and finishes when dismissed after a run", async () => {
    let resolve: (value: unknown) => void = () => {};
    mocks.preview.mockReturnValueOnce(new Promise((r) => (resolve = r)));
    mocks.run.mockResolvedValue({ ok: true, simulated: false, data: [{ prId: "acme/web#1", ok: true, message: "Closed" }] });
    const { user, onClose, onFinished } = open("close");
    expect(await screen.findByText("Checking eligibility against current state…")).toBeInTheDocument();
    await user.keyboard("{Escape}");
    expect(onClose).not.toHaveBeenCalled();
    resolve(previewOk);
    await user.click(await screen.findByRole("button", { name: "Close 1 pull request" }));
    await screen.findByRole("list", { name: "Results" });
    await user.keyboard("{Escape}");
    expect(onFinished).toHaveBeenCalledOnce();
    expect(onClose).toHaveBeenCalledOnce();
  });

  it("counts a single selected PR, and falls back to the server's titles for PRs outside the selection", async () => {
    mocks.run.mockResolvedValue({
      ok: true,
      simulated: false,
      data: [
        { prId: "acme/web#1", ok: true, message: "Closed" },
        { prId: "acme/web#9", ok: false, error: "Not found" },
      ],
    });
    const { user } = open("close", false, [prs[0]!]);
    expect(screen.getByText(/^1 pull request selected\./)).toBeInTheDocument();
    const affected = await screen.findByRole("list", { name: "Affected pull requests" });
    expect(within(affected).getByText("Fix footer")).toBeInTheDocument(); // blocked PR #2 was not selected
    await user.click(screen.getByRole("button", { name: "Close 1 pull request" }));
    const results = await screen.findByRole("list", { name: "Results" });
    expect(within(results).getByText("Not found")).toBeInTheDocument();
    expect(within(results).getByText("Fix footer")).toBeInTheDocument();
  });

  it("closes on Cancel without running anything", async () => {
    const { user, onClose, onFinished } = open("close");
    await user.click(await screen.findByRole("button", { name: "Cancel" }));
    expect(onClose).toHaveBeenCalledOnce();
    expect(onFinished).not.toHaveBeenCalled();
    expect(mocks.run).not.toHaveBeenCalled();
  });
});
