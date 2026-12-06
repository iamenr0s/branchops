import { render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import AdminAccountPage from "@/app/(dashboard)/settings/admin/page";
import NotificationSettingsPage from "@/app/(dashboard)/settings/notifications/page";
import RepositoriesSettingsPage from "@/app/(dashboard)/settings/repositories/page";
import ScoringSettingsPage from "@/app/(dashboard)/settings/scoring/page";

class Redirect extends Error {
  constructor(readonly url: string) {
    super(`redirect ${url}`);
  }
}

const state = vi.hoisted(() => ({
  mode: "github" as "github" | "demo" | "anonymous",
  admin: { username: "root" } as { username: string } | null,
  mfa: { enabled: false } as object | null,
}));
// The child components have their own tests; stub them to see what each page passes down.
const { props, stub } = vi.hoisted(() => {
  const props: Record<string, unknown> = {};
  const stub = (name: string) => (p: object) => {
    props[name] = p;
    return name;
  };
  return { props, stub };
});

vi.mock("next/navigation", () => ({
  redirect: (url: string) => {
    throw new Redirect(url);
  },
}));
vi.mock("@/server/context", () => ({ getRequestContext: async () => ({ mode: state.mode }) }));
vi.mock("@/server/services/notifications", () => ({
  getPrefs: async () => ({ review_requested: ["in_app"] }),
  listTargets: async () => [{ kind: "SLACK", configured: true, enabled: false }],
}));
vi.mock("@/server/services/user-settings", () => ({ getScoringRules: async () => ({ ageWeight: 3 }) }));
vi.mock("@/lib/data-source/factory", () => ({ getDataSource: async () => ({ mode: state.mode, listRepositories: async () => [{ id: "r1" }] }) }));
vi.mock("@/server/services/admin-auth", () => ({ getAdminSession: async () => state.admin }));
vi.mock("@/server/services/admin-account", () => ({ getMfaStatus: async () => state.mfa }));
vi.mock("@/server/actions/admin", () => ({ adminLogoutAction: vi.fn() }));
vi.mock("@/components/settings/notification-settings", () => ({ NotificationSettings: stub("NotificationSettings") }));
vi.mock("@/components/settings/scoring-settings", () => ({ ScoringSettings: stub("ScoringSettings") }));
vi.mock("@/components/settings/repository-settings", () => ({ RepositorySettings: stub("RepositorySettings") }));
vi.mock("@/components/settings/admin-password-form", () => ({ AdminPasswordForm: stub("AdminPasswordForm") }));
vi.mock("@/components/settings/admin-mfa-settings", () => ({ AdminMfaSettings: stub("AdminMfaSettings") }));

beforeEach(() => {
  Object.assign(state, { mode: "github", admin: { username: "root" }, mfa: { enabled: false } });
  for (const k of Object.keys(props)) delete props[k];
});

describe.each([
  ["notifications", NotificationSettingsPage],
  ["scoring", ScoringSettingsPage],
])("%s settings page", (_, Page) => {
  it("sends anonymous visitors to sign in", async () => {
    state.mode = "anonymous";
    await expect(Page()).rejects.toMatchObject({ url: "/sign-in" });
  });
});

describe("settings pages pass their data and demo flag down", () => {
  it.each(["github", "demo"] as const)("notifications in %s mode", async (mode) => {
    state.mode = mode;
    render(await NotificationSettingsPage());
    expect(screen.getByRole("heading", { name: "Notification settings" })).toBeInTheDocument();
    expect(props.NotificationSettings).toEqual({
      initialPrefs: { review_requested: ["in_app"] },
      targets: [{ kind: "SLACK", configured: true, enabled: false }],
      simulated: mode === "demo",
    });
  });

  it.each(["github", "demo"] as const)("scoring in %s mode", async (mode) => {
    state.mode = mode;
    render(await ScoringSettingsPage());
    expect(screen.getByRole("heading", { name: "Prioritisation" })).toBeInTheDocument();
    expect(props.ScoringSettings).toEqual({ initial: { ageWeight: 3 }, simulated: mode === "demo" });
  });

  it.each(["github", "demo"] as const)("repositories in %s mode", async (mode) => {
    state.mode = mode;
    render(await RepositoriesSettingsPage());
    expect(screen.getByRole("heading", { name: "Repositories" })).toBeInTheDocument();
    expect(props.RepositorySettings).toEqual({ repositories: [{ id: "r1" }], simulated: mode === "demo" });
  });
});

describe("admin account page", () => {
  it.each([
    ["no admin session", { admin: null }],
    ["no admin account", { mfa: null }],
  ])("sends visitors with %s to sign in", async (_, patch) => {
    Object.assign(state, patch);
    await expect(AdminAccountPage()).rejects.toMatchObject({ url: "/sign-in" });
  });

  it("shows the logged-in admin, password and two-step sections and a log-out button", async () => {
    render(await AdminAccountPage());
    expect(screen.getByText("root")).toBeInTheDocument();
    expect(screen.getByRole("region", { name: "Password" })).toHaveTextContent("AdminPasswordForm");
    expect(screen.getByRole("region", { name: "Two-step verification" })).toHaveTextContent("AdminMfaSettings");
    expect(props.AdminMfaSettings).toEqual({ status: { enabled: false } });
    expect(screen.getByRole("button", { name: "Log out" })).toHaveAttribute("type", "submit");
  });
});
