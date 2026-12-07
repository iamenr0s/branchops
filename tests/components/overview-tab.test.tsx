import { render, screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { OverviewTab } from "@/components/pr-detail/overview-tab";
import { mergeBlockers } from "@/lib/pr/eligibility";
import { detailFixture } from "../fixtures/detail";

const field = (label: string) => screen.getByText(label, { selector: "dt" }).nextElementSibling as HTMLElement;

describe("OverviewTab", () => {
  it("lists every blocker and the branch rules that apply, without the ones that do not", () => {
    const detail = detailFixture({
      pr: { isBehind: true, ciStatus: "FAILURE", mergeStateStatus: "BLOCKED" },
      checks: [{ name: "build", state: "FAILURE", required: false, url: null, summary: null }],
      requiredApprovals: 0,
      requireConversationResolution: false,
      requireUpToDate: true,
      mergeQueueEnabled: true,
      allowedMergeMethods: [],
    });
    const blockers = mergeBlockers(detail);
    expect(blockers.length).toBeGreaterThan(0);
    render(<OverviewTab detail={detail} />);
    const reqs = screen.getByRole("region", { name: "Merge requirements" });
    for (const b of blockers) expect(within(reqs).getByText(b)).toBeInTheDocument();
    expect(reqs).not.toHaveTextContent("All requirements met");
    expect(reqs).not.toHaveTextContent("Required approvals");
    expect(reqs).not.toHaveTextContent("Required checks");
    expect(reqs).not.toHaveTextContent("Conversations must be resolved");
    expect(reqs).toHaveTextContent("Branch must be up to date");
    expect(reqs).toHaveTextContent("Base branch uses a merge queue");
    expect(reqs).toHaveTextContent("No merge methods enabled");
  });

  it("says when every requirement is met, and names the required checks and merge methods", () => {
    render(<OverviewTab detail={detailFixture()} />);
    const reqs = screen.getByRole("region", { name: "Merge requirements" });
    expect(reqs).toHaveTextContent("All requirements met");
    expect(reqs).toHaveTextContent("Required checks: build");
    expect(reqs).toHaveTextContent("Create a merge commit · Squash and merge · Rebase and merge");
    expect(reqs).not.toHaveTextContent("merge queue");
  });

  it("names requested reviewers and assignees, or says None, as it does for missing labels", () => {
    const { unmount } = render(<OverviewTab detail={detailFixture({ pr: { requestedReviewers: ["bob", "carol"], assignees: ["dave"] } })} />);
    expect(field("Requested reviewers")).toHaveTextContent("bob, carol");
    expect(field("Assignees")).toHaveTextContent("dave");
    expect(field("Labels")).toHaveTextContent("bug");
    unmount();
    render(<OverviewTab detail={detailFixture({ pr: { labels: [] } })} />);
    expect(field("Requested reviewers")).toHaveTextContent("None");
    expect(field("Assignees")).toHaveTextContent("None");
    expect(field("Labels")).toHaveTextContent("None");
  });
});
