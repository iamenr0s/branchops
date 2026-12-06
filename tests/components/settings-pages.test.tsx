import { screen, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import AccountsSettingsPage from "@/app/(dashboard)/settings/accounts/page";
import AuditLogPage from "@/app/(dashboard)/settings/audit-log/page";
import type { AuditView } from "@/server/services/audit";
import { renderWithClient } from "./render";

class Redirect extends Error {
  constructor(readonly url: string) {
    super(`redirect ${url}`);
  }
}

const state = vi.hoisted(() => ({
  mode: "github" as "github" | "demo" | "anonymous",
  appSlug: "branchops app" as string | undefined,
  connections: [] as unknown[],
  audit: [] as unknown[],
}));
vi.mock("next/navigation", async () => ({
  ...(await import("./fake-router")).navigationMock,
  redirect: (url: string) => {
    throw new Redirect(url);
  },
}));
vi.mock("@/lib/env", () => ({ getEnv: () => ({ GITHUB_APP_SLUG: state.appSlug }) }));
vi.mock("@/lib/data-source/factory", () => ({ getDataSource: async () => ({ mode: state.mode, listConnections: async () => state.connections }) }));
vi.mock("@/server/context", () => ({ getRequestContext: async () => ({ mode: state.mode }) }));
vi.mock("@/server/services/audit", () => ({ listAudit: async () => state.audit }));
vi.mock("@/server/actions/session", () => ({ connectGitHubAccount: vi.fn() }));
vi.mock("@/server/actions/repositories", () => ({ rediscoverRepositories: vi.fn() }));

beforeEach(() => {
  Object.assign(state, { mode: "github", appSlug: "branchops app", connections: [], audit: [] });
});

const hourAgo = () => new Date(Date.now() - 3_600_000).toISOString();

describe("accounts settings page", () => {
  const alice = {
    login: "alice", avatarUrl: null, lastDiscoveredAt: hourAgo(),
    rateLimit: { remaining: 4321, limit: 5000, resetAt: new Date(Date.now() + 600_000).toISOString() },
    installations: [
      { login: "acme corp", kind: "ORGANIZATION", repositoryCount: 7 },
      { login: "alice", kind: "USER", repositoryCount: 1 },
    ],
  };
  const fresh = { login: "alice-work", avatarUrl: null, lastDiscoveredAt: null, rateLimit: null, installations: [] };

  it("lists each live account with its rate limit, discovery and installations", async () => {
    state.connections = [alice, fresh];
    renderWithClient(await AccountsSettingsPage());

    const first = within(screen.getByRole("region", { name: "GitHub account alice" }));
    expect(first.getByText(/API: 4,321\/5,000 left/)).toBeInTheDocument();
    expect(first.getByText(/Discovered/)).toBeInTheDocument();
    expect(first.getByLabelText("Organisation")).toBeInTheDocument();
    expect(first.getByLabelText("Personal account")).toBeInTheDocument();
    expect(first.getByText("7 repositories")).toBeInTheDocument();
    expect(first.getByText("1 repository")).toBeInTheDocument();
    expect(first.getAllByRole("link", { name: "View pull requests" })[0]).toHaveAttribute("href", "/?org=acme%20corp");
    expect(first.queryByText("Simulated")).not.toBeInTheDocument();

    const second = within(screen.getByRole("region", { name: "GitHub account alice-work" }));
    expect(second.getByText("Discovery pending")).toBeInTheDocument();
    expect(second.queryByText(/API:/)).not.toBeInTheDocument();
    expect(second.getByText(/No installations visible to this account/)).toBeInTheDocument();
  });

  it("links to installing the GitHub App and connecting another account", async () => {
    renderWithClient(await AccountsSettingsPage());
    expect(screen.getByRole("link", { name: "Install on an organisation" })).toHaveAttribute("href", "https://github.com/apps/branchops%20app/installations/new");
    expect(screen.getByRole("button", { name: "Connect another account" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Rediscover/ })).toBeInTheDocument();
  });

  it("hides the install link when no GitHub App slug is configured", async () => {
    state.appSlug = undefined;
    renderWithClient(await AccountsSettingsPage());
    expect(screen.queryByRole("link", { name: "Install on an organisation" })).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Connect another account" })).toBeInTheDocument();
  });

  it("labels the demo identity as simulated and offers no GitHub connections", async () => {
    state.mode = "demo";
    state.connections = [{ ...alice, rateLimit: null }];
    renderWithClient(await AccountsSettingsPage());
    expect(screen.getByText(/Demo mode uses one simulated GitHub identity/)).toBeInTheDocument();
    expect(screen.getByText("Simulated")).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "Install on an organisation" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Connect another account" })).not.toBeInTheDocument();
  });
});

describe("audit log page", () => {
  const entry = (overrides: Partial<AuditView>): AuditView => ({
    id: "e1", actor: "alice", action: "pr.merge", target: "acme/web#42", result: "SUCCESS", errorCode: null, simulated: false, createdAt: hourAgo(), ...overrides,
  });

  it("sends anonymous visitors to sign in", async () => {
    state.mode = "anonymous";
    await expect(AuditLogPage()).rejects.toMatchObject({ url: "/sign-in" });
  });

  it("shows an empty state before any action", async () => {
    renderWithClient(await AuditLogPage());
    expect(screen.getByText("No actions yet")).toBeInTheDocument();
    expect(screen.queryByRole("table")).not.toBeInTheDocument();
  });

  it("lists each entry with its result, error code and whether it was simulated", async () => {
    state.audit = [
      entry({}),
      entry({ id: "e2", action: "pr.approve", result: "FAILURE", errorCode: "FORBIDDEN" }),
      entry({ id: "e3", action: "pr.close", result: "REJECTED", simulated: true }),
    ];
    renderWithClient(await AuditLogPage());
    const rows = screen.getAllByRole("row").slice(1).map((r) => r.textContent);
    expect(rows).toEqual([
      expect.stringMatching(/pr\.mergeacme\/web#42successalice$/),
      expect.stringMatching(/pr\.approveacme\/web#42failure · FORBIDDENalice$/),
      expect.stringMatching(/pr\.closeacme\/web#42rejectedSimulatedalice$/),
    ]);
  });
});
