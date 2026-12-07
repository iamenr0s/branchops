import type { DehydratedState } from "@tanstack/react-query";
import { render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import DashboardLayout from "@/app/(dashboard)/layout";

class Redirect extends Error {
  constructor(readonly url: string) {
    super(`redirect ${url}`);
  }
}

const state = vi.hoisted(() => ({
  mode: "github" as "github" | "demo" | "anonymous",
  demoOnly: false,
  calls: [] as string[],
  pullsError: null as Error | null,
  notificationsError: null as Error | null,
  hydrated: null as DehydratedState | null,
  shell: null as { canLeaveDemo: boolean } | null,
}));

vi.mock("next/navigation", () => ({
  redirect: (url: string) => {
    throw new Redirect(url);
  },
}));
vi.mock("@/server/context", () => ({ getRequestContext: async () => ({ mode: state.mode }) }));
vi.mock("@/lib/env", () => ({ isDemoOnly: () => state.demoOnly }));
vi.mock("@/server/services/pulls", () => ({
  getPullsPayload: async () => {
    state.calls.push("pulls");
    if (state.pullsError) throw state.pullsError;
    return { pulls: [{ id: "pr1" }] };
  },
}));
vi.mock("@/server/services/notifications", () => ({
  listNotifications: async (ctx: { mode: string }) => {
    state.calls.push(`notifications:${ctx.mode}`);
    if (state.notificationsError) throw state.notificationsError;
    return [{ id: "n1" }];
  },
}));
// AppShell has its own tests; capture what the layout hands it and what it dehydrates.
vi.mock("@/components/layout/app-shell", () => ({
  AppShell: ({ canLeaveDemo, children }: { canLeaveDemo: boolean; children: React.ReactNode }) => {
    state.shell = { canLeaveDemo };
    return children;
  },
}));
vi.mock("@tanstack/react-query", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@tanstack/react-query")>()),
  HydrationBoundary: ({ state: s, children }: { state: DehydratedState; children: React.ReactNode }) => {
    state.hydrated = s;
    return children;
  },
}));

const hydratedData = () => Object.fromEntries(state.hydrated!.queries.map((q) => [JSON.stringify(q.queryKey), q.state.data]));

beforeEach(() => {
  Object.assign(state, {
    mode: "github",
    demoOnly: false,
    calls: [],
    pullsError: null,
    notificationsError: null,
    hydrated: null,
    shell: null,
  });
});

describe("dashboard layout", () => {
  it("sends anonymous visitors to sign in without prefetching", async () => {
    state.mode = "anonymous";
    await expect(DashboardLayout({ children: "page" })).rejects.toMatchObject({ url: "/sign-in" });
    expect(state.calls).toEqual([]);
  });

  it.each(["github", "demo"] as const)("prefetches pulls then notifications in %s mode", async (mode) => {
    state.mode = mode;
    render(await DashboardLayout({ children: "page body" }));
    expect(screen.getByText("page body")).toBeInTheDocument();
    // Pulls first: loading them records the notifications the second query returns.
    expect(state.calls).toEqual(["pulls", `notifications:${mode}`]);
    expect(hydratedData()).toEqual({ '["pulls"]': { pulls: [{ id: "pr1" }] }, '["notifications"]': [{ id: "n1" }] });
  });

  it("still renders when the pulls prefetch fails, leaving both queries to the client", async () => {
    state.pullsError = new Error("GitHub down");
    render(await DashboardLayout({ children: "page body" }));
    expect(screen.getByText("page body")).toBeInTheDocument();
    expect(state.calls).toEqual(["pulls"]);
    expect(state.hydrated!.queries).toEqual([]);
  });

  it("keeps the pulls prefetch when only notifications fail", async () => {
    state.notificationsError = new Error("db down");
    render(await DashboardLayout({ children: "page body" }));
    expect(screen.getByText("page body")).toBeInTheDocument();
    expect(hydratedData()).toEqual({ '["pulls"]': { pulls: [{ id: "pr1" }] } });
  });

  it.each([
    [false, true],
    [true, false],
  ])("demo-only=%s lets the shell offer leaving demo: %s", async (demoOnly, canLeaveDemo) => {
    state.demoOnly = demoOnly;
    render(await DashboardLayout({ children: "page body" }));
    expect(state.shell).toEqual({ canLeaveDemo });
  });
});
