import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DetailPanel } from "@/components/pr-detail/detail-panel";
import { PREF_KEYS } from "@/lib/preferences";
import type { PullsPayload } from "@/types/pr";
import type { PullRequestDetail } from "@/types/pr-detail";
import { AUTHOR, detailFixture, VIEWER } from "../fixtures/detail";
import { router as nav } from "./fake-router";
import { renderWithClient } from "./render";

const mocks = vi.hoisted(() => ({ runAction: vi.fn(), toast: { info: vi.fn(), loading: vi.fn(), success: vi.fn(), error: vi.fn() } }));

// The URL is the panel's state (?pr=).
vi.mock("next/navigation", async () => (await import("./fake-router")).navigationMock);
// The Files tab is code-split with next/dynamic (diff highlighting); a stub keeps this test about the panel.
vi.mock("next/dynamic", () => ({ default: () => () => <p>Files tab content</p> }));
vi.mock("sonner", () => ({ toast: mocks.toast }));
vi.mock("@/server/actions/pull-requests", () => ({ runPullRequestAction: mocks.runAction }));

const dev = (login: string) => ({ login, name: null, avatarUrl: null, isBot: false });
const PR_ID = "acme/web#42";
const pulls = { mode: "demo", viewer: { login: VIEWER }, organisations: [], repositories: [], pullRequests: [], savedViews: [], fetchedAt: new Date().toISOString() } as unknown as PullsPayload;

const richDetail = (): PullRequestDetail =>
  detailFixture({
    pr: { additions: 120, deletions: 7 },
    body: "## Why\n\nBecause.",
    reviews: [{ id: "r1", author: dev("bob"), state: "APPROVED", body: "Looks good", submittedAt: "2026-11-20T10:00:00Z" }],
    comments: [{ id: "c1", author: dev(AUTHOR), body: "Thanks!", createdAt: "2026-11-20T11:00:00Z" }],
    threads: [
      { id: "t1", path: "src/app.ts", line: 12, isResolved: false, comments: [{ id: "tc1", author: dev("bob"), body: "Rename this", createdAt: "2026-11-20T09:00:00Z" }] },
      { id: "t2", path: "README.md", line: null, isResolved: true, comments: [] },
    ],
    commits: [
      { sha: "1111111aaaa", message: "First commit", author: dev(AUTHOR), committedAt: "2026-11-19T10:00:00Z" },
      { sha: "2222222bbbb", message: "Second commit", author: dev(AUTHOR), committedAt: "2026-11-19T11:00:00Z" },
    ],
    checks: [
      { name: "lint", state: "SUCCESS", required: false, url: "https://ci.example/lint", summary: null },
      { name: "e2e", state: "FAILURE", required: false, url: "javascript:alert(1)", summary: "2 failed" },
    ],
    timeline: [
      { id: "e1", kind: "OPENED", actor: AUTHOR, at: "2026-11-19T09:00:00Z", detail: null },
      { id: "e2", kind: "LABELED", actor: "bob", at: "2026-11-20T09:00:00Z", detail: "bug" },
    ],
  });

let detail: PullRequestDetail;
let detailStatus: number;
const fetchMock = vi.fn(async (url: string) => {
  const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
  if (url.startsWith("/api/pulls/detail")) return detailStatus === 200 ? json(detail) : json({ error: "GitHub is unavailable" }, detailStatus);
  if (url === "/api/pulls") return json(pulls);
  throw new Error(`unexpected fetch ${url}`);
});

beforeEach(() => {
  vi.clearAllMocks();
  nav.setQuery("");
  detail = richDetail();
  detailStatus = 200;
  vi.stubGlobal("fetch", fetchMock);
  window.localStorage.clear();
});
afterEach(() => vi.unstubAllGlobals());

const openQuery = `pr=${encodeURIComponent(PR_ID)}`;
async function openPanel(query = openQuery) {
  nav.setQuery(query);
  const view = renderWithClient(<DetailPanel />);
  await screen.findByRole("heading", { name: detail.pr.title });
  return view;
}

describe("DetailPanel", () => {
  it("renders nothing without ?pr=", () => {
    renderWithClient(<DetailPanel />);
    expect(screen.queryByRole("complementary")).not.toBeInTheDocument();
  });

  it("shows a loading state, then the PR header with its status and a safe link to GitHub", async () => {
    nav.setQuery(openQuery);
    renderWithClient(<DetailPanel />);
    expect(screen.getByLabelText("Loading pull request")).toHaveAttribute("aria-busy", "true");
    const panel = await screen.findByRole("complementary", { name: detail.pr.title });
    expect(fetchMock).toHaveBeenCalledWith(`/api/pulls/detail?id=${encodeURIComponent(PR_ID)}`, { cache: "no-store" });
    expect(within(panel).getByText("acme/web #42")).toBeInTheDocument();
    expect(within(panel).getByText("+120")).toBeInTheDocument();
    expect(within(panel).getByText("Simulated actions")).toBeInTheDocument();
    const github = within(panel).getByRole("link", { name: "Open on GitHub" });
    expect(github).toHaveAttribute("href", detail.pr.url);
    expect(github).toHaveAttribute("rel", "noopener noreferrer");
    expect(within(panel).getByRole("toolbar", { name: "Pull request actions" })).toBeInTheDocument();
  });

  it("shows a load error with the server's message, and retries", async () => {
    detailStatus = 502;
    nav.setQuery(openQuery);
    const { user } = renderWithClient(<DetailPanel />);
    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent("Pull request could not be loaded");
    expect(alert).toHaveTextContent("GitHub is unavailable");
    detailStatus = 200;
    await user.click(within(alert).getByRole("button", { name: "Try again" }));
    expect(await screen.findByRole("heading", { name: detail.pr.title })).toBeInTheDocument();
  });

  it("shows the HTTP status when the error response is not JSON, such as a proxy's HTML page", async () => {
    vi.stubGlobal("fetch", async (url: string) =>
      url.startsWith("/api/pulls/detail") ? new Response("<html>Gateway Timeout</html>", { status: 504, headers: { "content-type": "text/html" } }) : fetchMock(url),
    );
    nav.setQuery(openQuery);
    renderWithClient(<DetailPanel />);
    expect(await screen.findByRole("alert")).toHaveTextContent("Request failed (504)");
  });

  it("closes with the close button or Escape, keeping the rest of the URL", async () => {
    const { user } = await openPanel(`view=mine&${openQuery}`);
    await user.click(screen.getByRole("button", { name: "Close details (Esc)" }));
    expect(nav.replace).toHaveBeenLastCalledWith("/?view=mine", { scroll: false });
    expect(screen.queryByRole("complementary")).not.toBeInTheDocument();

    act(() => nav.setQuery(openQuery));
    await screen.findByRole("heading", { name: detail.pr.title });
    await user.keyboard("{Escape}");
    expect(nav.replace).toHaveBeenLastCalledWith("/", { scroll: false });
  });

  it("does not close on Escape while typing, so a draft comment is never lost", async () => {
    const { user } = await openPanel();
    await user.click(screen.getByRole("tab", { name: /Conversation/ }));
    const box = screen.getByRole("textbox", { name: "Add a comment" });
    await user.type(box, "Half-written{Escape}");
    expect(nav.replace).not.toHaveBeenCalled();
    expect(box).toHaveValue("Half-written");
  });

  it("takes focus when opened and gives it back to the opener when closed", async () => {
    const { user } = renderWithClient(
      <>
        <button type="button" onClick={() => nav.setQuery(openQuery)}>Open PR</button>
        <DetailPanel />
      </>,
    );
    const opener = screen.getByRole("button", { name: "Open PR" });
    await user.click(opener);
    expect(await screen.findByRole("complementary")).toHaveFocus();
    await screen.findByRole("heading", { name: detail.pr.title });
    await user.click(screen.getByRole("button", { name: "Close details (Esc)" }));
    await waitFor(() => expect(opener).toHaveFocus());
  });

  it("resizes from the keyboard within limits and remembers the width", async () => {
    const { user } = await openPanel();
    const handle = screen.getByRole("separator", { name: "Resize details panel" });
    expect(handle).toHaveAttribute("aria-valuenow", "720");
    handle.focus();
    await user.keyboard("{ArrowLeft}");
    expect(handle).toHaveAttribute("aria-valuenow", "752");
    expect(window.localStorage.getItem(PREF_KEYS.detailWidth)).toBe("752");
    await user.keyboard("{End}");
    expect(handle).toHaveAttribute("aria-valuenow", "420");
    await user.keyboard("{ArrowRight}");
    expect(handle).toHaveAttribute("aria-valuenow", "420"); // never below the minimum
    await user.keyboard("{Home}");
    expect(handle).toHaveAttribute("aria-valuenow", handle.getAttribute("aria-valuemax"));
  });

  it("resizes by dragging the handle, and stops when released", async () => {
    await openPanel();
    const handle = screen.getByRole("separator", { name: "Resize details panel" });
    fireEvent.pointerDown(handle, { clientX: 1000, pointerId: 1 });
    fireEvent.pointerMove(handle, { clientX: 950 }); // dragging left widens the panel
    expect(handle).toHaveAttribute("aria-valuenow", "770");
    fireEvent.pointerMove(handle, { clientX: 0 });
    expect(handle).toHaveAttribute("aria-valuenow", "784"); // window width (1024) minus the sidebar (240)
    fireEvent.pointerMove(handle, { clientX: 1500 });
    expect(handle).toHaveAttribute("aria-valuenow", "420"); // never below the minimum
    fireEvent.pointerUp(handle);
    fireEvent.pointerMove(handle, { clientX: 0 });
    expect(handle).toHaveAttribute("aria-valuenow", "420");
    expect(window.localStorage.getItem(PREF_KEYS.detailWidth)).toBe("420");
  });

  it("leaves other keys on the resize handle alone", async () => {
    await openPanel();
    const handle = screen.getByRole("separator", { name: "Resize details panel" });
    expect(fireEvent.keyDown(handle, { key: "a" })).toBe(true); // not default-prevented
    expect(handle).toHaveAttribute("aria-valuenow", "720");
  });

  it("narrows a saved width when the window shrinks", async () => {
    window.localStorage.setItem(PREF_KEYS.detailWidth, "1600");
    await openPanel();
    const handle = screen.getByRole("separator", { name: "Resize details panel" });
    expect(handle).toHaveAttribute("aria-valuenow", "784"); // shown clamped to 1024 - 240
    act(() => void window.dispatchEvent(new Event("resize")));
    await waitFor(() => expect(window.localStorage.getItem(PREF_KEYS.detailWidth)).toBe("784"));
  });

  it("makes the rest of the app inert on mobile, following the breakpoint, and releases it on close", async () => {
    let onChange = () => {};
    const query = { matches: true, addEventListener: (_: string, fn: () => void) => (onChange = fn), removeEventListener: vi.fn() };
    vi.stubGlobal("matchMedia", () => query);
    const shell = document.body.appendChild(Object.assign(document.createElement("div"), { id: "app-shell" }));
    try {
      const { user } = await openPanel();
      expect(shell.inert).toBe(true);
      query.matches = false;
      act(() => onChange());
      expect(shell.inert).toBe(false);
      query.matches = true;
      act(() => onChange());
      await user.click(screen.getByRole("button", { name: "Close details (Esc)" }));
      await waitFor(() => expect(shell.inert).toBe(false));
      expect(query.removeEventListener).toHaveBeenCalledWith("change", onChange);
    } finally {
      shell.remove();
    }
  });

  it("shows live PRs without the simulated badge, and no GitHub link when the PR has no URL", async () => {
    vi.stubGlobal("fetch", async (url: string) =>
      new Response(JSON.stringify(url === "/api/pulls" ? { ...pulls, mode: "github" } : detailFixture({ pr: { url: "" } })), { status: 200 }),
    );
    await openPanel();
    expect(screen.queryByText("Simulated actions")).not.toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "Open on GitHub" })).not.toBeInTheDocument();
  });

  it("shows an error when the pull request list behind the panel fails to load", async () => {
    vi.stubGlobal("fetch", async (url: string) =>
      url === "/api/pulls" ? new Response(JSON.stringify({ error: "down" }), { status: 500 }) : new Response(JSON.stringify(detail), { status: 200 }),
    );
    nav.setQuery(openQuery);
    renderWithClient(<DetailPanel />);
    expect(await screen.findByText("Pull request could not be loaded")).toBeInTheDocument();
    expect(screen.getByText("No data.")).toBeInTheDocument();
  });
});

describe("detail tabs", () => {
  it("overview: merge requirements, people and the rendered description", async () => {
    await openPanel();
    const reqs = screen.getByRole("region", { name: "Merge requirements" });
    expect(reqs).toHaveTextContent("Required approvals: 1");
    expect(reqs).toHaveTextContent("Conversations must be resolved");
    expect(screen.getByRole("heading", { name: "Why" })).toBeInTheDocument();
  });

  it("overview: says when the PR is no longer open", async () => {
    detail = detailFixture({ pr: { state: "MERGED" } });
    await openPanel();
    expect(screen.getByRole("region", { name: "Merge requirements" })).toHaveTextContent("This pull request is merged.");
  });

  it("conversation: reviews and comments in order, open threads, and posting a comment", async () => {
    mocks.runAction.mockResolvedValue({ ok: true, simulated: true, data: { message: "Commented", pr: detail.pr } });
    const { user } = await openPanel();
    await user.click(screen.getByRole("tab", { name: /Conversation/ }));
    const thread = screen.getByRole("region", { name: "Reviews and comments" });
    const articles = within(thread).getAllByRole("article");
    expect(articles.map((a) => a.textContent)).toEqual([expect.stringContaining("approved"), expect.stringContaining("Thanks!")]);
    expect(screen.getByRole("region", { name: "Review threads" })).toHaveTextContent("1 unresolved");

    const submit = screen.getByRole("button", { name: "Comment" });
    expect(submit).toBeDisabled();
    await user.type(screen.getByRole("textbox", { name: "Add a comment" }), "Ship it");
    await user.click(submit);
    await waitFor(() => expect(mocks.runAction).toHaveBeenCalledWith(expect.objectContaining({ prId: PR_ID, action: { type: "comment", body: "Ship it" } })));
    await waitFor(() => expect(screen.getByRole("textbox", { name: "Add a comment" })).toHaveValue(""));
  });

  it("files: loads only when the tab is opened", async () => {
    const { user } = await openPanel();
    expect(screen.queryByText("Files tab content")).not.toBeInTheDocument();
    await user.click(screen.getByRole("tab", { name: /Files/ }));
    expect(screen.getByText("Files tab content")).toBeInTheDocument();
  });

  it("commits: newest first, linked to GitHub", async () => {
    const { user } = await openPanel();
    await user.click(screen.getByRole("tab", { name: /Commits/ }));
    const panel = screen.getByRole("tabpanel");
    const items = within(panel).getAllByRole("listitem");
    expect(items[0]).toHaveTextContent("Second commit");
    expect(within(panel).getByRole("link", { name: "2222222" })).toHaveAttribute("href", "https://github.com/acme/web/commit/2222222bbbb");
  });

  it("checks: required ones first within a state, badged Required", async () => {
    detail = {
      ...detail,
      checks: [
        { name: "optional", state: "SUCCESS", required: false, url: null, summary: null },
        { name: "build", state: "SUCCESS", required: true, url: null, summary: null },
      ],
    };
    const { user } = await openPanel();
    await user.click(screen.getByRole("tab", { name: /Checks/ }));
    const [build, optional] = within(screen.getByRole("tabpanel")).getAllByRole("listitem");
    expect(build).toHaveTextContent(/build\s*Required/);
    expect(optional).toHaveTextContent("optional");
    expect(optional).not.toHaveTextContent("Required");
  });

  it("checks: failures first, and log links only for http(s) URLs", async () => {
    const { user } = await openPanel();
    await user.click(screen.getByRole("tab", { name: /Checks/ }));
    const rows = within(screen.getByRole("tabpanel")).getAllByRole("listitem");
    expect(rows[0]).toHaveTextContent(/Failed:\s*e2e/);
    expect(within(rows[0]!).queryByRole("link")).not.toBeInTheDocument(); // javascript: URL dropped
    expect(within(rows[1]!).getByRole("link", { name: "Logs" })).toHaveAttribute("href", "https://ci.example/lint");
  });

  it("timeline: newest activity first", async () => {
    const { user } = await openPanel();
    await user.click(screen.getByRole("tab", { name: /Timeline/ }));
    const items = within(screen.getByRole("tabpanel")).getAllByRole("listitem");
    expect(items[0]).toHaveTextContent("bob added the label bug");
    expect(items[1]).toHaveTextContent(`${AUTHOR} opened the pull request`);
  });

  it("shows empty states for a PR without activity", async () => {
    detail = detailFixture({ checks: [], timeline: [], commits: [], reviews: [], comments: [] });
    const { user } = await openPanel();
    await user.click(screen.getByRole("tab", { name: /Conversation/ }));
    expect(screen.getByText("No reviews or comments yet.")).toBeInTheDocument();
    await user.click(screen.getByRole("tab", { name: /Commits/ }));
    expect(screen.getByText("No commits.")).toBeInTheDocument();
    await user.click(screen.getByRole("tab", { name: /Checks/ }));
    expect(screen.getByText("No checks reported for the latest commit.")).toBeInTheDocument();
    await user.click(screen.getByRole("tab", { name: /Timeline/ }));
    expect(screen.getByText("No activity.")).toBeInTheDocument();
  });
});
