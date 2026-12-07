import { screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from "vitest";
import { AdminLoginForm } from "@/components/auth/admin-login-form";
import { AdminSetupForm } from "@/components/auth/admin-setup-form";
import { MfaLoginForm } from "@/components/auth/mfa-login-form";
import { NotificationBell } from "@/components/notifications/notification-bell";
import { NotificationCentre } from "@/components/notifications/notification-centre";
import type { AppNotification } from "@/types/settings";
import { renderWithClient } from "./render";

const mocks = vi.hoisted(() => ({
  markRead: vi.fn(),
  login: vi.fn(),
  setup: vi.fn(),
  mfaLogin: vi.fn(),
  cancelMfa: vi.fn(),
  toast: { error: vi.fn() },
}));
vi.mock("sonner", () => ({ toast: mocks.toast }));
vi.mock("@/server/actions/user-settings", () => ({ markNotificationsReadAction: mocks.markRead }));
vi.mock("@/server/actions/admin", () => ({ adminLoginAction: mocks.login, setupAdminAction: mocks.setup, mfaLoginAction: mocks.mfaLogin, cancelMfaLoginAction: mocks.cancelMfa }));

const note = (id: string, title: string, read: boolean, event: AppNotification["event"] = "REVIEW_REQUESTED"): AppNotification => ({
  id,
  event,
  prId: `acme/web#${id}`,
  title,
  url: null,
  read,
  createdAt: new Date(Date.now() - 3_600_000).toISOString(),
});

let items: AppNotification[];
let status: number;
const fetchMock = vi.fn(async (url: string) => {
  if (url === "/api/pulls") return new Response(JSON.stringify({ fetchedAt: new Date().toISOString() }), { status: 200 });
  if (status !== 200) return new Response(JSON.stringify({ error: "Database unavailable" }), { status });
  return new Response(JSON.stringify({ items, unread: items.filter((n) => !n.read).length }), { status: 200 });
});

beforeEach(() => {
  vi.clearAllMocks();
  items = [note("1", "Review requested on Add login", false), note("2", "Fix footer was approved", true, "APPROVED"), note("3", "Checks failed on Bump deps", false, "CHECKS_FAILED")];
  status = 200;
  vi.stubGlobal("fetch", fetchMock);
  // The server marks them read; the next fetch reflects it.
  mocks.markRead.mockImplementation(async ({ ids }: { ids?: string[] }) => {
    items = items.map((n) => (!ids || ids.includes(n.id) ? { ...n, read: true } : n));
    return { ok: true, simulated: false, data: null };
  });
});
afterEach(() => vi.unstubAllGlobals());

describe("NotificationCentre", () => {
  it("lists notifications with read state, event and a link to their PR", async () => {
    renderWithClient(<NotificationCentre />);
    expect(screen.getByLabelText("Loading notifications")).toHaveAttribute("aria-busy", "true");
    const list = await screen.findByRole("list", { name: "Notifications" });
    const rows = within(list).getAllByRole("listitem");
    expect(rows).toHaveLength(3);
    expect(within(rows[0]!).getByRole("link", { name: "Review requested on Add login" })).toHaveAttribute("href", "/?pr=acme%2Fweb%231");
    expect(within(rows[0]!).getByText("Review requested")).toBeInTheDocument();
    expect(within(rows[1]!).getByText("Read")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Preferences" })).toHaveAttribute("href", "/settings/notifications");
  });

  it("filters to unread, and says when you are all caught up", async () => {
    const { user } = renderWithClient(<NotificationCentre />);
    await user.click(await screen.findByRole("button", { name: "Unread (2)" }));
    expect(within(screen.getByRole("list", { name: "Notifications" })).getAllByRole("listitem")).toHaveLength(2);
    await user.click(screen.getByRole("button", { name: "Mark all as read" }));
    expect(mocks.markRead).toHaveBeenCalledWith({ ids: undefined });
    expect(await screen.findByText("You are all caught up")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Mark all as read" })).toBeDisabled();
  });

  it("marks one as read from its button, or by opening it", async () => {
    const { user } = renderWithClient(<NotificationCentre />);
    await user.click(await screen.findByRole("button", { name: "Mark “Checks failed on Bump deps” as read" }));
    expect(mocks.markRead).toHaveBeenLastCalledWith({ ids: ["3"] });
    await waitFor(() => expect(screen.queryByRole("button", { name: "Mark “Checks failed on Bump deps” as read" })).not.toBeInTheDocument());

    await user.click(screen.getByRole("link", { name: "Review requested on Add login" }));
    expect(mocks.markRead).toHaveBeenLastCalledWith({ ids: ["1"] });
    // Opening an already read one does not send anything.
    await user.click(screen.getByRole("link", { name: "Fix footer was approved" }));
    expect(mocks.markRead).toHaveBeenCalledTimes(2);
  });

  it("explains a failure to mark as read", async () => {
    mocks.markRead.mockResolvedValue({ ok: false, error: "Not signed in" });
    const { user } = renderWithClient(<NotificationCentre />);
    await user.click(await screen.findByRole("button", { name: "Mark all as read" }));
    await waitFor(() => expect(mocks.toast.error).toHaveBeenCalledWith("Could not mark as read", { description: "Not signed in" }));
  });

  it("has an empty state and an error state", async () => {
    items = [];
    const { unmount } = renderWithClient(<NotificationCentre />);
    expect(await screen.findByText("No notifications yet")).toBeInTheDocument();
    unmount();
    status = 500;
    renderWithClient(<NotificationCentre />);
    expect(await screen.findByRole("alert")).toHaveTextContent("Database unavailable");
  });

  it("names the status when the error response is not JSON", async () => {
    const original = fetchMock.getMockImplementation()!;
    onTestFinished(() => void fetchMock.mockImplementation(original));
    fetchMock.mockImplementation(async (url: string) => (url === "/api/notifications" ? new Response("<html>Bad gateway</html>", { status: 502 }) : original(url)));
    renderWithClient(<NotificationCentre />);
    expect(await screen.findByRole("alert")).toHaveTextContent("Request failed (502)");
  });

  it("loads the list again from the error state's Try again", async () => {
    status = 500;
    const { user } = renderWithClient(<NotificationCentre />);
    await screen.findByRole("alert");
    status = 200;
    await user.click(screen.getByRole("button", { name: "Try again" }));
    expect(await screen.findByText("Review requested on Add login")).toBeInTheDocument();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });
});

describe("NotificationBell", () => {
  it("names the unread count for screen readers and caps the badge at 99+", async () => {
    const { unmount } = renderWithClient(<NotificationBell />);
    expect(await screen.findByRole("link", { name: "Notifications, 2 unread" })).toHaveAttribute("href", "/notifications");
    unmount();
    items = Array.from({ length: 120 }, (_, i) => note(String(i), `n${i}`, false));
    renderWithClient(<NotificationBell />);
    expect(await screen.findByText("99+")).toBeInTheDocument();
    unmount();
  });

  it("has a plain label with nothing unread", async () => {
    items = items.map((n) => ({ ...n, read: true }));
    renderWithClient(<NotificationBell />);
    await waitFor(() => expect(fetchMock).toHaveBeenCalledWith("/api/notifications", { cache: "no-store" }));
    expect(await screen.findByRole("link", { name: "Notifications" })).toBeInTheDocument();
  });
});

describe("sign-in forms", () => {
  it("log in: sends the credentials and keeps the username after a refusal", async () => {
    mocks.login.mockResolvedValue({ ok: false, error: "Wrong username or password", username: "admin" });
    const { user } = renderWithClient(<AdminLoginForm />);
    await user.type(screen.getByLabelText("Username"), "admin");
    await user.type(screen.getByLabelText("Password"), "wrong-password");
    await user.click(screen.getByRole("button", { name: "Log in" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Wrong username or password");
    expect(Object.fromEntries(mocks.login.mock.lastCall![1] as FormData)).toEqual({ username: "admin", password: "wrong-password" });
    expect(screen.getByLabelText("Username")).toHaveValue("admin");
    expect(screen.getByLabelText("Password")).toHaveValue("");
  });

  it("first-run setup asks for the setup token only when the server requires one", async () => {
    mocks.setup.mockResolvedValue({ ok: false, error: "Setup token is wrong", username: "admin" });
    const { user, unmount } = renderWithClient(<AdminSetupForm requireToken={false} />);
    expect(screen.queryByLabelText("Setup token")).not.toBeInTheDocument();
    unmount();
    renderWithClient(<AdminSetupForm requireToken />);
    expect(screen.getByLabelText("Password")).toHaveAccessibleDescription("At least 12 characters.");
    await user.type(screen.getByLabelText("Setup token"), "tok");
    await user.type(screen.getByLabelText("Admin username"), "admin");
    await user.type(screen.getByLabelText("Password"), "long-enough-password");
    await user.type(screen.getByLabelText("Confirm password"), "long-enough-password");
    await user.click(screen.getByRole("button", { name: "Create admin account" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Setup token is wrong");
    expect(Object.fromEntries(mocks.setup.mock.lastCall![1] as FormData)).toMatchObject({ setupToken: "tok", username: "admin" });
  });

  it("two-step login: sends the code, shows a refusal, and can go back to the password", async () => {
    mocks.mfaLogin.mockResolvedValue({ error: "That code is not valid" });
    const { user } = renderWithClient(<MfaLoginForm />);
    const code = screen.getByLabelText("Verification code");
    expect(code).toHaveAccessibleDescription("The 6-digit code from your authenticator app, or one of your recovery codes.");
    await user.type(code, "123456");
    await user.click(screen.getByRole("button", { name: "Verify" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("That code is not valid");
    expect((mocks.mfaLogin.mock.lastCall![1] as FormData).get("code")).toBe("123456");
    await user.click(screen.getByRole("button", { name: "Back to password" }));
    await waitFor(() => expect(mocks.cancelMfa).toHaveBeenCalled());
  });
});
