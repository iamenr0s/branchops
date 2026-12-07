import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { SelectionBar } from "@/components/pr-table/selection-bar";
import { MAX_BULK } from "@/lib/validation/bulk";
import { prFixture } from "../fixtures/detail";

const mocks = vi.hoisted(() => ({ toast: { success: vi.fn(), error: vi.fn() } }));
vi.mock("sonner", () => ({ toast: mocks.toast }));
vi.mock("@/server/actions/bulk", () => ({ previewBulkAction: vi.fn(), runBulkAction: vi.fn() }));

const bulk = { labels: [], people: [], simulated: true };
const prs = (n: number, state: "OPEN" | "MERGED" | "CLOSED" = "OPEN") =>
  Array.from({ length: n }, (_, i) => prFixture({ id: `acme/web#${i + 1}`, number: i + 1, state }));
const bulkButton = () => screen.getByRole("button", { name: "Bulk actions" });

beforeEach(() => vi.clearAllMocks());

describe("SelectionBar", () => {
  it("renders nothing without a selection", () => {
    const { container } = render(<SelectionBar selected={[]} onClear={vi.fn()} bulk={bulk} />);
    expect(container).toBeEmptyDOMElement();
  });

  it("disables bulk actions beyond the limit and says why", () => {
    render(<SelectionBar selected={prs(MAX_BULK + 1)} onClear={vi.fn()} bulk={bulk} />);
    expect(bulkButton()).toBeDisabled();
    expect(screen.getByText(`Select at most ${MAX_BULK} open pull requests for bulk actions`)).toBeInTheDocument();
  });

  it("allows bulk actions at exactly the limit", () => {
    render(<SelectionBar selected={prs(MAX_BULK)} onClear={vi.fn()} bulk={bulk} />);
    expect(bulkButton()).toBeEnabled();
    expect(screen.queryByText(/Select at most/)).not.toBeInTheDocument();
  });

  it("disables bulk actions when nothing selected is open", () => {
    render(<SelectionBar selected={[...prs(1, "MERGED"), ...prs(1, "CLOSED")]} onClear={vi.fn()} bulk={bulk} />);
    expect(bulkButton()).toBeDisabled();
    expect(screen.getByText("Bulk actions apply to open pull requests only")).toBeInTheDocument();
  });

  it("copies the selected references, one per line", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    const user = userEvent.setup();
    // user-event installs its own clipboard on setup; replace it after.
    Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });
    render(<SelectionBar selected={prs(2)} onClear={vi.fn()} bulk={bulk} />);
    await user.click(screen.getByRole("button", { name: "Copy references" }));
    expect(writeText).toHaveBeenCalledWith("acme/web#1\nacme/web#2");
    await waitFor(() => expect(mocks.toast.success).toHaveBeenCalledWith("Copied 2 reference(s)"));
  });
});
