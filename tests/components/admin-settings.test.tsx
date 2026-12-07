import { screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { AdminMfaSettings } from "@/components/settings/admin-mfa-settings";
import { AdminPasswordForm } from "@/components/settings/admin-password-form";
import { router } from "./fake-router";
import { renderWithClient } from "./render";

const mocks = vi.hoisted(() => ({
  changePassword: vi.fn(),
  startMfa: vi.fn(),
  confirmMfa: vi.fn(),
  disableMfa: vi.fn(),
  regenerateCodes: vi.fn(),
  toast: { success: vi.fn(), error: vi.fn() },
}));
vi.mock("next/navigation", async () => (await import("./fake-router")).navigationMock);
vi.mock("sonner", () => ({ toast: mocks.toast }));
vi.mock("@/server/actions/admin", () => ({
  changePasswordAction: mocks.changePassword,
  startMfaAction: mocks.startMfa,
  confirmMfaAction: mocks.confirmMfa,
  disableMfaAction: mocks.disableMfa,
  regenerateCodesAction: mocks.regenerateCodes,
}));

beforeEach(() => vi.clearAllMocks());

const CODES = ["aaaa-1111", "bbbb-2222", "cccc-3333"];
const off = { enabled: false, available: true, recoveryCodesLeft: 0 };
const on = { enabled: true, available: true, recoveryCodesLeft: 7 };

describe("AdminPasswordForm", () => {
  async function submit(user: ReturnType<typeof renderWithClient>["user"]) {
    await user.type(screen.getByLabelText("Current password"), "old-password-123");
    await user.type(screen.getByLabelText("New password"), "new-password-456");
    await user.type(screen.getByLabelText("Confirm new password"), "new-password-456");
    await user.click(screen.getByRole("button", { name: "Change password" }));
  }

  it("sends the three fields, then clears them and confirms", async () => {
    mocks.changePassword.mockResolvedValue({ ok: true });
    const { user } = renderWithClient(<AdminPasswordForm />);
    expect(screen.getByLabelText("New password")).toHaveAccessibleDescription("At least 12 characters.");
    await submit(user);
    await waitFor(() => expect(mocks.toast.success).toHaveBeenCalledWith("Password changed. Other sessions were logged out."));
    const form: FormData = mocks.changePassword.mock.lastCall![1];
    expect(Object.fromEntries(form)).toEqual({ currentPassword: "old-password-123", password: "new-password-456", confirm: "new-password-456" });
    expect(screen.getByLabelText("Current password")).toHaveValue("");
  });

  it("shows why the change was refused", async () => {
    mocks.changePassword.mockResolvedValue({ ok: false, error: "Current password is wrong" });
    const { user } = renderWithClient(<AdminPasswordForm />);
    await submit(user);
    expect(await screen.findByRole("alert")).toHaveTextContent("Current password is wrong");
    expect(mocks.toast.success).not.toHaveBeenCalled();
  });
});

describe("AdminMfaSettings", () => {
  it("explains what the server needs when two-step verification is unavailable", () => {
    renderWithClient(<AdminMfaSettings status={{ ...off, available: false }} />);
    expect(screen.getByText(/needs/)).toHaveTextContent("ENCRYPTION_KEYS");
    expect(screen.queryByRole("button")).not.toBeInTheDocument();
  });

  it("turns it on: password, scan the secret, confirm a code, then show the recovery codes once", async () => {
    mocks.startMfa.mockResolvedValue({ ok: true, secret: "JBSWY3DPEHPK3PXP", uri: "otpauth://totp/BranchOps?secret=JBSWY3DPEHPK3PXP" });
    mocks.confirmMfa.mockResolvedValue({ ok: true, recoveryCodes: CODES });
    const { user } = renderWithClient(<AdminMfaSettings status={off} />);
    await user.type(screen.getByLabelText("Current password"), "hunter2-hunter2");
    await user.click(screen.getByRole("button", { name: "Set up two-step verification" }));
    expect(mocks.startMfa).toHaveBeenCalledWith("hunter2-hunter2");

    expect(await screen.findByLabelText("Authenticator secret")).toHaveTextContent("JBSW Y3DP EHPK 3PXP");
    expect(screen.getByRole("link", { name: "open it in the app" })).toHaveAttribute("href", "otpauth://totp/BranchOps?secret=JBSWY3DPEHPK3PXP");
    await user.click(screen.getByRole("button", { name: "Copy" }));
    expect(await navigator.clipboard.readText()).toBe("JBSWY3DPEHPK3PXP"); // the raw secret, not the spaced display
    await user.type(screen.getByLabelText("Code from the app"), "123456");
    await user.click(screen.getByRole("button", { name: "Turn on" }));
    expect(mocks.confirmMfa).toHaveBeenCalledWith("123456");

    const codes = await screen.findByRole("list", { name: "Recovery codes" });
    expect(within(codes).getAllByRole("listitem").map((li) => li.textContent)).toEqual(CODES);
    await user.click(screen.getByRole("button", { name: "Copy codes" }));
    expect(await navigator.clipboard.readText()).toBe(CODES.join("\n"));
    await user.click(screen.getByRole("button", { name: "I've saved them" }));
    expect(router.refresh).toHaveBeenCalled();
    expect(screen.queryByRole("list", { name: "Recovery codes" })).not.toBeInTheDocument();
  });

  it("shows a wrong code and stays on the scan step; Cancel goes back", async () => {
    mocks.startMfa.mockResolvedValue({ ok: true, secret: "JBSWY3DPEHPK3PXP", uri: "otpauth://x" });
    mocks.confirmMfa.mockResolvedValue({ ok: false, error: "That code is not valid" });
    const { user } = renderWithClient(<AdminMfaSettings status={off} />);
    await user.type(screen.getByLabelText("Current password"), "hunter2-hunter2");
    await user.click(screen.getByRole("button", { name: "Set up two-step verification" }));
    await user.type(await screen.findByLabelText("Code from the app"), "000000");
    await user.click(screen.getByRole("button", { name: "Turn on" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("That code is not valid");
    await user.click(screen.getByRole("button", { name: "Cancel" }));
    expect(screen.getByRole("button", { name: "Set up two-step verification" })).toBeInTheDocument();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("refuses to start with a wrong password", async () => {
    mocks.startMfa.mockResolvedValue({ ok: false, error: "Password is wrong" });
    const { user } = renderWithClient(<AdminMfaSettings status={off} />);
    await user.type(screen.getByLabelText("Current password"), "nope-nope-nope");
    await user.click(screen.getByRole("button", { name: "Set up two-step verification" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Password is wrong");
    expect(screen.queryByLabelText("Authenticator secret")).not.toBeInTheDocument();
  });

  it("when on, issues new recovery codes with the password and a current code", async () => {
    mocks.regenerateCodes.mockResolvedValue({ ok: true, recoveryCodes: CODES });
    const { user } = renderWithClient(<AdminMfaSettings status={on} />);
    expect(screen.getByText(/7 of 10 recovery codes left/)).toBeInTheDocument();
    await user.type(screen.getByLabelText("Current password"), "hunter2-hunter2");
    await user.type(screen.getByLabelText("Verification or recovery code"), "654321");
    await user.click(screen.getByRole("button", { name: "Get new recovery codes" }));
    expect(mocks.regenerateCodes).toHaveBeenCalledWith("hunter2-hunter2", "654321");
    expect(await screen.findByRole("list", { name: "Recovery codes" })).toBeInTheDocument();
  });

  it("when on, turns it off with the password and a code, or shows why not", async () => {
    mocks.disableMfa.mockResolvedValueOnce({ ok: false, error: "That code is not valid" }).mockResolvedValueOnce({ ok: true });
    const { user } = renderWithClient(<AdminMfaSettings status={on} />);
    await user.type(screen.getByLabelText("Current password"), "hunter2-hunter2");
    await user.type(screen.getByLabelText("Verification or recovery code"), "000000");
    await user.click(screen.getByRole("button", { name: "Turn off two-step verification" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("That code is not valid");
    expect(router.refresh).not.toHaveBeenCalled();
    await user.click(screen.getByRole("button", { name: "Turn off two-step verification" }));
    await waitFor(() => expect(router.refresh).toHaveBeenCalled());
    expect(mocks.disableMfa).toHaveBeenLastCalledWith("hunter2-hunter2", "000000");
    expect(screen.getByLabelText("Current password")).toHaveValue("");
  });
});
