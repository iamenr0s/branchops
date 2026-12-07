import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { CommitsTab } from "@/components/pr-detail/commits-tab";
import type { Commit } from "@/types/pr-detail";
import { AUTHOR, detailFixture } from "../fixtures/detail";

const now = new Date(Date.UTC(2026, 10, 20));
const commit = (sha: string, message: string): Commit => ({
  sha, message, author: { login: AUTHOR, name: null, avatarUrl: null, isBot: false }, committedAt: "2026-11-19T10:00:00Z",
});
const commits = [commit("1111111aaaa", "First"), commit("2222222bbbb", "Second")];

describe("CommitsTab", () => {
  it("says when only the most recent commits are shown", () => {
    render(<CommitsTab detail={detailFixture({ commits, commitsTruncated: true })} now={now} />);
    expect(screen.getByText("Showing the most recent 2 commits.")).toBeInTheDocument();
  });

  it("omits the truncation notice for a complete list", () => {
    render(<CommitsTab detail={detailFixture({ commits })} now={now} />);
    expect(screen.queryByText(/Showing the most recent/)).not.toBeInTheDocument();
  });

  it("shows plain short SHAs when the pull request has no URL", () => {
    render(<CommitsTab detail={detailFixture({ commits, pr: { url: "" } })} now={now} />);
    expect(screen.queryByRole("link")).not.toBeInTheDocument();
    expect(screen.getByText("2222222").tagName).toBe("CODE");
    expect(screen.getAllByRole("listitem")[0]).toHaveTextContent("Second"); // newest first
  });
});
