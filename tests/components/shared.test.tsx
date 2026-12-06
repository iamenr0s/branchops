import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { Button } from "@/components/ui/button";
import { CIStatus } from "@/components/shared/ci-status";
import { ConfirmAction } from "@/components/shared/confirm-action";
import { ErrorState } from "@/components/shared/error-state";
import { LabelChip } from "@/components/shared/label-chip";
import { Markdown } from "@/components/shared/markdown";
import { ReadinessBadge } from "@/components/shared/readiness-badge";
import { ReviewStatus } from "@/components/shared/review-status";

describe("Markdown (untrusted PR content)", () => {
  it("renders GitHub-flavoured Markdown", () => {
    render(<Markdown>{"## Summary\n\n- [x] done\n\n| a | b |\n|---|---|\n| 1 | 2 |"}</Markdown>);
    expect(screen.getByRole("heading", { name: "Summary" })).toBeInTheDocument();
    expect(screen.getByRole("checkbox")).toBeChecked();
    expect(screen.getByRole("table")).toBeInTheDocument();
  });

  it("never renders raw HTML: scripts, event handlers, images and frames are dropped, inline text is kept", () => {
    const { container } = render(
      <Markdown>
        {'<script>alert(1)</script><iframe src="https://evil.example"></iframe>\n\ntext <b onmouseover="x()">bold</b> <img src="https://tracker.example/p.gif"> end'}
      </Markdown>,
    );
    expect(container.querySelector("script, img, iframe, b")).toBeNull();
    expect(container.innerHTML).not.toMatch(/onmouseover|alert|tracker/);
    expect(container.textContent).toContain("text bold");
  });

  it("drops Markdown images too, so untrusted content cannot make the browser fetch tracking pixels", () => {
    const { container } = render(<Markdown>{"![pixel](https://tracker.example/p.gif)"}</Markdown>);
    expect(container.querySelector("img")).toBeNull();
  });

  it("drops javascript: links and opens real links safely in a new tab", () => {
    render(<Markdown>{"[bad](javascript:alert(1)) [good](https://example.com)"}</Markdown>);
    expect(screen.getByText("bad").closest("a")?.getAttribute("href") ?? "").not.toMatch(/^javascript:/i);
    const good = screen.getByRole("link", { name: "good" });
    expect(good).toHaveAttribute("href", "https://example.com");
    expect(good).toHaveAttribute("target", "_blank");
    expect(good).toHaveAttribute("rel", "noopener noreferrer nofollow");
  });

  it("says so when there is no description", () => {
    render(<Markdown>{"   "}</Markdown>);
    expect(screen.getByText("No description provided.")).toBeInTheDocument();
  });
});

describe("ConfirmAction", () => {
  const setup = (onConfirm = vi.fn()) => {
    render(<ConfirmAction trigger={<Button>Close PR</Button>} title="Close this pull request?" description="It can be reopened later." confirmLabel="Close" destructive onConfirm={onConfirm} />);
    return { onConfirm, user: userEvent.setup() };
  };

  it("asks in an accessible dialog and runs only after confirming", async () => {
    const { onConfirm, user } = setup();
    await user.click(screen.getByRole("button", { name: "Close PR" }));
    const dialog = screen.getByRole("alertdialog", { name: "Close this pull request?" });
    expect(dialog).toHaveAccessibleDescription("It can be reopened later.");
    expect(onConfirm).not.toHaveBeenCalled();
    await user.click(screen.getByRole("button", { name: "Close" }));
    expect(onConfirm).toHaveBeenCalledOnce();
    expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument();
  });

  it("does nothing when cancelled with the button or Escape", async () => {
    const { onConfirm, user } = setup();
    await user.click(screen.getByRole("button", { name: "Close PR" }));
    await user.click(screen.getByRole("button", { name: "Cancel" }));
    await user.click(screen.getByRole("button", { name: "Close PR" }));
    await user.keyboard("{Escape}");
    expect(onConfirm).not.toHaveBeenCalled();
    expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument();
  });
});

describe("status components", () => {
  it("shows the approval count only for more than one approval", () => {
    const { rerender } = render(<ReviewStatus decision="APPROVED" approvals={3} />);
    expect(screen.getByText(/\(3\)$/)).toBeInTheDocument();
    rerender(<ReviewStatus decision="APPROVED" approvals={1} />);
    expect(screen.queryByText(/\(1\)$/)).not.toBeInTheDocument();
  });

  it("colours CI and readiness by status (green, red, amber, grey)", () => {
    const tone = (el: HTMLElement) => el.closest("span.inline-flex")!.className;
    render(
      <>
        <CIStatus status="SUCCESS" />
        <CIStatus status="FAILURE" />
        <ReadinessBadge readiness="PENDING" />
        <ReadinessBadge readiness="DRAFT" />
      </>,
    );
    const pills = document.querySelectorAll("span.inline-flex");
    expect([...pills].map((p) => p.className.match(/text-(success|failure|pending|draft)/)?.[1])).toEqual(["success", "failure", "pending", "draft"]);
    expect(tone(pills[0] as HTMLElement)).toContain("text-success");
  });

  it("uses a label's colour only when it is a valid hex value", () => {
    const { container } = render(
      <>
        <LabelChip label={{ name: "bug", color: "d73a4a" }} />
        <LabelChip label={{ name: "evil", color: "red;background:url(x)" }} />
      </>,
    );
    const dots = container.querySelectorAll<HTMLElement>("span[aria-hidden]");
    expect(dots[0]!.style.backgroundColor).toBe("rgb(215, 58, 74)");
    expect(dots[1]!.style.backgroundColor).toBe("currentcolor");
  });
});

describe("ErrorState", () => {
  it("is announced as an alert and offers a retry only when one is possible", async () => {
    const onRetry = vi.fn();
    const { rerender } = render(<ErrorState title="Could not load" message="GitHub is unreachable." onRetry={onRetry} />);
    expect(screen.getByRole("alert")).toHaveTextContent("Could not load");
    await userEvent.setup().click(screen.getByRole("button", { name: "Try again" }));
    expect(onRetry).toHaveBeenCalledOnce();
    rerender(<ErrorState title="Could not load" message="Nope." />);
    expect(screen.queryByRole("button")).not.toBeInTheDocument();
  });
});
