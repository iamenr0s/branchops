import { screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { FilesTab } from "@/components/pr-detail/files-tab";
import { MAX_RENDERED_LINES } from "@/components/pr-detail/diff-view";
import { TimelineTab } from "@/components/pr-detail/timeline-tab";
import type { ChangedFile, FilesPayload, TimelineEvent } from "@/types/pr-detail";
import { detailFixture } from "../fixtures/detail";
import { renderWithClient } from "./render";

// use-pr-detail also holds the action hook, which imports the server action and the router.
vi.mock("@/server/actions/pull-requests", () => ({ runPullRequestAction: vi.fn() }));
vi.mock("next/navigation", async () => (await import("./fake-router")).navigationMock);

const PR_ID = "acme/web#42";
let payload: FilesPayload;
let status: number;
const fetchMock = vi.fn(async () =>
  new Response(JSON.stringify(status === 200 ? payload : { error: "Pull request not found" }), { status }),
);
beforeEach(() => {
  status = 200;
  payload = { files: [], truncated: false };
  vi.stubGlobal("fetch", fetchMock);
});
afterEach(() => vi.unstubAllGlobals());

const file = (path: string, patch: string | null, extra: Partial<ChangedFile> = {}): ChangedFile => ({
  path, previousPath: null, status: "modified", additions: 1, deletions: 1, patch, ...extra,
});
const hunk = (n: number) => `@@ -1,${n} +1,${n} @@`;
/** A patch of `n` added lines. */
const added = (n: number) => [hunk(n), ...Array.from({ length: n }, (_, i) => `+line ${i + 1}`)].join("\n");

async function renderFiles(files: ChangedFile[], truncated = false) {
  payload = { files, truncated };
  const view = renderWithClient(<FilesTab prId={PR_ID} />);
  expect(screen.getByLabelText("Loading changed files")).toHaveAttribute("aria-busy", "true");
  await screen.findAllByRole("region");
  return view;
}
const diffRows = (path: string) => within(screen.getByRole("table", { name: `Diff of ${path}` })).getAllByRole("row");

describe("FilesTab", () => {
  it("loads the files for this PR and shows a diff with old and new line numbers", async () => {
    await renderFiles([file("src/app.ts", "@@ -10,2 +10,2 @@\n const a = 1;\n-const b = 2;\n+const b = 3;")]);
    expect(fetchMock).toHaveBeenCalledWith(`/api/pulls/files?id=${encodeURIComponent(PR_ID)}`, { cache: "no-store" });
    const rows = diffRows("src/app.ts").map((r) => within(r).getAllByRole("cell").map((c) => c.textContent));
    // The +/- column is hidden from assistive tech; "(added)"/"(removed)" says it instead.
    expect(rows).toEqual([
      ["", "", "@@ -10,2 +10,2 @@"],
      ["10", "10", "const a = 1;"],
      ["11", "", "const b = 2; (removed)"],
      ["", "11", "const b = 3; (added)"],
    ]);
  });

  it("highlights code as elements and never runs markup from the diff", async () => {
    await renderFiles([file("src/x.ts", '@@ -1 +1 @@\n+const html = "<img src=x onerror=alert(1)>";')]);
    const table = screen.getByRole("table", { name: "Diff of src/x.ts" });
    expect(table.querySelector(".hljs-keyword")).toHaveTextContent("const");
    expect(table.querySelector("img")).toBeNull();
    expect(table).toHaveTextContent("<img src=x onerror=alert(1)>");
  });

  it("shows files in a language it cannot highlight as plain text", async () => {
    await renderFiles([file("notes.unknownext", "@@ -1,2 +1,2 @@\n context\n+const <b>x</b>")]);
    const table = screen.getByRole("table", { name: "Diff of notes.unknownext" });
    expect(table).toHaveTextContent("const <b>x</b>");
    expect(table.querySelector("[class^='hljs-']")).toBeNull();
    expect(table.querySelector("b")).toBeNull();
  });

  it("explains files without a diff, and shows renames", async () => {
    await renderFiles([file("logo.png", null, { previousPath: "old-logo.png", status: "renamed" })]);
    const region = screen.getByRole("region", { name: "logo.png" });
    expect(region).toHaveTextContent("old-logo.png → logo.png");
    expect(region).toHaveTextContent("Diff not shown: binary file or too large for the API.");
    expect(within(region).getByRole("button", { name: "Expand logo.png" })).toBeDisabled();
  });

  it("collapses large diffs until asked, then shows more lines in steps", async () => {
    const lines = MAX_RENDERED_LINES + 100;
    const { user } = await renderFiles([file("big.ts", added(lines))]);
    expect(screen.queryByRole("table", { name: "Diff of big.ts" })).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Expand big.ts" }));
    expect(diffRows("big.ts")).toHaveLength(MAX_RENDERED_LINES);
    await user.click(screen.getByRole("button", { name: "Show 101 more lines" }));
    expect(diffRows("big.ts")).toHaveLength(lines + 1);
    expect(screen.queryByRole("button", { name: /more lines/ })).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Collapse big.ts" }));
    expect(screen.queryByRole("table", { name: "Diff of big.ts" })).not.toBeInTheDocument();
  });

  // Regression: "\ No newline at end of file" markers are not shown, so they must not count as hidden lines.
  it("does not offer more lines when only a no-newline marker is left", async () => {
    const patch = `${added(MAX_RENDERED_LINES - 1)}\n\\ No newline at end of file`;
    const { user } = await renderFiles([file("edge.ts", patch)]);
    await user.click(screen.getByRole("button", { name: "Expand edge.ts" }));
    expect(diffRows("edge.ts")).toHaveLength(MAX_RENDERED_LINES);
    expect(screen.queryByRole("button", { name: /more lines/ })).not.toBeInTheDocument();
  });

  it("says when only some files were loaded, or none changed", async () => {
    const { unmount } = await renderFiles([file("a.ts", added(1))], true);
    expect(screen.getByRole("note")).toHaveTextContent("Showing the first 1 files.");
    unmount();
    payload = { files: [], truncated: false };
    renderWithClient(<FilesTab prId={PR_ID} />);
    expect(await screen.findByText("No changed files.")).toBeInTheDocument();
  });

  it("shows a load error", async () => {
    status = 404;
    renderWithClient(<FilesTab prId={PR_ID} />);
    expect(await screen.findByRole("alert")).toHaveTextContent("Pull request not found");
  });

  it("loads the files again from the error state's Try again", async () => {
    status = 502;
    const { user } = renderWithClient(<FilesTab prId={PR_ID} />);
    await screen.findByRole("alert");
    status = 200;
    payload = { files: [file("src/app.ts", added(1))], truncated: false };
    await user.click(screen.getByRole("button", { name: "Try again" }));
    expect(await screen.findByRole("table", { name: "Diff of src/app.ts" })).toBeInTheDocument();
  });
});

describe("TimelineTab wording", () => {
  const at = (i: number) => new Date(Date.UTC(2026, 10, 1, i)).toISOString();
  const events: Array<[TimelineEvent["kind"], string | null, string]> = [
    ["COMMITTED", "Fix tests", "pushed a commit: Fix tests"],
    ["COMMITTED", null, "pushed a commit"],
    ["REVIEWED", "approved these changes", "approved these changes"],
    ["REVIEWED", null, "reviewed"],
    ["COMMENTED", null, "commented"],
    ["REVIEW_REQUESTED", "bob", "requested a review from bob"],
    ["REVIEW_REQUESTED", null, "requested a review from someone"],
    ["OPENED", null, "opened the pull request"],
    ["ASSIGNED", "carol", "assigned carol"],
    ["ASSIGNED", null, "assigned someone"],
    ["UNASSIGNED", "carol", "unassigned carol"],
    ["UNASSIGNED", null, "unassigned someone"],
    ["LABELED", "bug", "added the label bug"],
    ["LABELED", null, "added the label"],
    ["UNLABELED", "bug", "removed the label bug"],
    ["UNLABELED", null, "removed the label"],
    ["CONVERTED_TO_DRAFT", null, "converted it to a draft"],
    ["READY_FOR_REVIEW", null, "marked it ready for review"],
    ["BRANCH_UPDATED", null, "updated the branch with the base branch"],
    ["BRANCH_UPDATED", "a rebase", "updated the branch with a rebase"],
    ["MERGED", "squash", "merged the pull request (squash)"],
    ["MERGED", null, "merged the pull request"],
    ["CLOSED", null, "closed the pull request"],
    ["REOPENED", null, "reopened the pull request"],
  ];

  it("describes every kind of activity", () => {
    const timeline = events.map(([kind, detail], i) => ({ id: `e${i}`, kind, actor: "alice", at: at(i), detail }));
    renderWithClient(<TimelineTab detail={detailFixture({ timeline })} now={new Date(Date.UTC(2026, 10, 2))} />);
    const items = screen.getAllByRole("listitem").reverse(); // shown newest first
    events.forEach(([, , text], i) => expect(items[i]).toHaveTextContent(`alice ${text}`));
  });

  it("says when there is no activity", () => {
    renderWithClient(<TimelineTab detail={detailFixture({ timeline: [] })} now={new Date(Date.UTC(2026, 10, 2))} />);
    expect(screen.getByText("No activity.")).toBeInTheDocument();
  });
});
