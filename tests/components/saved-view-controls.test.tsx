import { screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { SavedViewControls } from "@/components/views/saved-view-controls";
import { DEFAULT_FILTERS } from "@/lib/validation/filters";
import type { SavedView } from "@/types/settings";
import { renderWithClient } from "./render";

const mocks = vi.hoisted(() => ({ saveView: vi.fn(), updateViewFilters: vi.fn(), toast: { success: vi.fn(), error: vi.fn() } }));
vi.mock("sonner", () => ({ toast: mocks.toast }));
vi.mock("@/server/actions/user-settings", () => ({ saveViewAction: mocks.saveView, updateViewFiltersAction: mocks.updateViewFilters }));

const existing: SavedView = { id: "sv1", name: "Drafts in web", filters: { ...DEFAULT_FILTERS, view: "drafts" } };
const changed = { ...existing.filters, q: "login" };

function renderControls(active: SavedView | null = null, filters = DEFAULT_FILTERS) {
  const onSaved = vi.fn();
  return { ...renderWithClient(<SavedViewControls filters={filters} active={active} savedViews={[existing]} onSaved={onSaved} />), onSaved };
}

beforeEach(() => vi.clearAllMocks());

describe("SavedViewControls", () => {
  it("warns that a taken name replaces that view, and confirms it as updated without a demo note when live", async () => {
    mocks.saveView.mockResolvedValue({ ok: true, simulated: false, data: existing });
    const { user, onSaved } = renderControls();
    await user.click(screen.getByRole("button", { name: "Save view" }));
    const dialog = screen.getByRole("dialog", { name: "Save view" });
    await user.type(within(dialog).getByRole("textbox", { name: "Name" }), " drafts IN web ");
    expect(within(dialog).getByRole("status")).toHaveTextContent("Replaces the filters of the existing view “Drafts in web”.");
    await user.click(within(dialog).getByRole("button", { name: "Replace view" }));
    await waitFor(() => expect(onSaved).toHaveBeenCalledWith(existing));
    expect(mocks.toast.success).toHaveBeenCalledWith("View “Drafts in web” updated", { description: undefined });
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("ignores Enter on a blank name", async () => {
    const { user } = renderControls();
    await user.click(screen.getByRole("button", { name: "Save view" }));
    await user.type(within(screen.getByRole("dialog")).getByRole("textbox", { name: "Name" }), "   {Enter}");
    expect(mocks.saveView).not.toHaveBeenCalled();
    expect(screen.getByRole("dialog")).toBeInTheDocument();
  });

  it("closes the dialog on Cancel without saving", async () => {
    const { user } = renderControls();
    await user.click(screen.getByRole("button", { name: "Save view" }));
    await user.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Cancel" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(mocks.saveView).not.toHaveBeenCalled();
  });

  it("shows only Update and Save once the open view's filters change, and reports a failed update", async () => {
    mocks.updateViewFilters.mockResolvedValue({ ok: false, error: "View not found" });
    const { user, onSaved, unmount } = renderControls(existing, existing.filters);
    expect(screen.queryByRole("button")).not.toBeInTheDocument(); // unchanged saved view: nothing to save
    unmount();
    renderControls(existing, changed);
    await user.click(screen.getByRole("button", { name: "Update “Drafts in web”" }));
    await waitFor(() => expect(mocks.toast.error).toHaveBeenCalledWith("View not updated", { description: "View not found" }));
    expect(mocks.updateViewFilters).toHaveBeenCalledWith({ id: "sv1", filters: changed });
    expect(onSaved).not.toHaveBeenCalled();
  });
});
