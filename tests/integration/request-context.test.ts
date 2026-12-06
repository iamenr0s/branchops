import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { GET as healthRoute } from "@/app/api/health/route";
import { GET as notificationsRoute } from "@/app/api/notifications/route";
import { GET as detailRoute } from "@/app/api/pulls/detail/route";
import { GET as filesRoute } from "@/app/api/pulls/files/route";
import { GET as pullsRoute } from "@/app/api/pulls/route";
import { NotFoundError } from "@/lib/data-source/types";
import { GitHubError } from "@/lib/github/errors";
import { connectGitHubAccount, exitDemo, signInWithGitHub, signOutAction, startDemo } from "@/server/actions/session";
import { DEMO_COOKIE, getRequestContext } from "@/server/context";

// Everything below getRequestContext is real: these mocks are the inputs it reads (admin login, deployment mode,
// GitHub session, demo cookie) and the GitHub data source it hands out.
const s = vi.hoisted(() => ({
  admin: true,
  demoOnly: false,
  githubUser: null as string | null,
  cookies: new Map<string, string>(),
  setCookie: vi.fn(),
  https: true,
  redirect: vi.fn((url: string) => {
    throw Object.assign(new Error("NEXT_REDIRECT"), { url });
  }),
  signIn: vi.fn(),
  signOut: vi.fn(),
  record: vi.fn(),
  github: { detail: vi.fn(), files: vi.fn() },
}));
vi.mock("@/server/services/admin-auth", () => ({ getAdminSession: async () => (s.admin ? { id: "admin" } : null), isHttps: async () => s.https }));
vi.mock("@/lib/env", async (orig) => ({ ...(await orig<typeof import("@/lib/env")>()), isDemoOnly: () => s.demoOnly }));
vi.mock("@/server/auth", () => ({ auth: async () => (s.githubUser ? { user: { id: s.githubUser } } : null), signIn: s.signIn, signOut: s.signOut }));
vi.mock("next/headers", () => ({
  cookies: async () => ({
    get: (name: string) => (s.cookies.has(name) ? { name, value: s.cookies.get(name) } : undefined),
    set: (name: string, value: string, opts: unknown) => {
      s.cookies.set(name, value);
      s.setCookie(name, value, opts);
    },
    delete: (name: string) => s.cookies.delete(name),
  }),
}));
vi.mock("next/navigation", () => ({ redirect: s.redirect }));
vi.mock("@/server/services/notifications", async (orig) => ({ ...(await orig<typeof import("@/server/services/notifications")>()), recordObservation: s.record, listNotifications: async () => ({ items: [], unread: 2 }) }));
vi.mock("@/server/services/user-settings", async (orig) => ({ ...(await orig<typeof import("@/server/services/user-settings")>()), listSavedViews: async () => [], getScoringRules: async () => ({ staleDays: 14 }) }));
vi.mock("@/lib/github/data-source", () => ({
  GitHubDataSource: class {
    readonly mode = "github";
    constructor(readonly userId: string) {}
    getPullRequestDetail = s.github.detail;
    listPullRequestFiles = s.github.files;
  },
}));

beforeEach(() => {
  vi.clearAllMocks();
  s.admin = true;
  s.demoOnly = false;
  s.githubUser = null;
  s.https = true;
  s.cookies.clear();
});

describe("getRequestContext", () => {
  it("is anonymous without an admin login, whatever else is present", async () => {
    s.admin = false;
    s.githubUser = "u1";
    s.cookies.set(DEMO_COOKIE, "1");
    expect(await getRequestContext()).toEqual({ mode: "anonymous" });
  });

  it("is demo in a demo-only deployment, even with a GitHub session", async () => {
    s.demoOnly = true;
    s.githubUser = "u1";
    expect(await getRequestContext()).toEqual({ mode: "demo" });
  });

  it("prefers the GitHub session over the demo cookie", async () => {
    s.githubUser = "u1";
    s.cookies.set(DEMO_COOKIE, "1");
    expect(await getRequestContext()).toEqual({ mode: "github", userId: "u1" });
  });

  it("is demo only when the demo cookie is exactly 1, otherwise anonymous", async () => {
    s.cookies.set(DEMO_COOKIE, "1");
    expect(await getRequestContext()).toEqual({ mode: "demo" });
    s.cookies.set(DEMO_COOKIE, "true");
    expect(await getRequestContext()).toEqual({ mode: "anonymous" });
    s.cookies.clear();
    expect(await getRequestContext()).toEqual({ mode: "anonymous" });
  });
});

describe("session actions", () => {
  const redirectedTo = async (run: () => Promise<unknown>) => ((await run().catch((e: unknown) => e)) as { url?: string }).url;

  it("starts the demo with a week-long, http-only, same-site cookie, secure over https", async () => {
    expect(await redirectedTo(startDemo)).toBe("/");
    expect(s.setCookie).toHaveBeenCalledWith(DEMO_COOKIE, "1", { httpOnly: true, sameSite: "lax", secure: true, path: "/", maxAge: 604_800 });
    s.https = false;
    await redirectedTo(startDemo);
    expect(s.setCookie.mock.lastCall![2]).toMatchObject({ secure: false });
  });

  it("leaves the demo to sign-in, or back to the demo when the deployment is demo-only", async () => {
    s.cookies.set(DEMO_COOKIE, "1");
    expect(await redirectedTo(exitDemo)).toBe("/sign-in");
    expect(s.cookies.has(DEMO_COOKIE)).toBe(false);
    s.demoOnly = true;
    expect(await redirectedTo(exitDemo)).toBe("/");
  });

  it("drops the demo cookie before signing in with GitHub, so the session is not shadowed", async () => {
    s.cookies.set(DEMO_COOKIE, "1");
    await signInWithGitHub();
    expect(s.cookies.has(DEMO_COOKIE)).toBe(false);
    expect(s.signIn).toHaveBeenCalledWith("github", { redirectTo: "/" });
    await connectGitHubAccount();
    expect(s.signIn).toHaveBeenLastCalledWith("github", { redirectTo: "/settings/accounts" });
    await signOutAction();
    expect(s.signOut).toHaveBeenCalledWith({ redirectTo: "/sign-in" });
  });
});

describe("read API routes", () => {
  const get = (path: string) => new NextRequest(`http://localhost${path}`);
  const body = async (res: Response) => [res.status, await res.json()];

  it("answers the health check", async () => {
    expect(await body(healthRoute())).toEqual([200, { status: "ok" }]);
  });

  it("requires sign-in for pull requests, details, files and notifications", async () => {
    s.admin = false;
    for (const res of [await pullsRoute(), await detailRoute(get("/api/pulls/detail?id=acme/web%231")), await filesRoute(get("/api/pulls/files?id=acme/web%231")), await notificationsRoute()])
      expect(await body(res)).toEqual([401, { error: "Sign in required" }]);
  });

  it("serves the demo dashboard privately, and survives a notification failure", async () => {
    s.cookies.set(DEMO_COOKIE, "1");
    s.record.mockRejectedValue(new Error("db down"));
    const res = await pullsRoute();
    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toBe("private, no-store");
    const payload = await res.json();
    expect(payload.mode).toBe("demo");
    expect(payload.pullRequests.length).toBeGreaterThanOrEqual(50);
    expect(s.record).toHaveBeenCalledWith({ mode: "demo" }, payload.viewer.login, expect.any(Array), 14);
  });

  // Regression: "." and ".." passed as owner or repository, and would rewrite REST paths such as /repos/{owner}/{repo}/pulls.
  it.each(["", "acme/web", "acme/web#x", "../etc#1", "acme/..#1", "./web#1", "acme/.#1", `a/b#${"9".repeat(10)}`])("refuses the pull request id %j before loading anything", async (id) => {
    s.githubUser = "u1";
    for (const route of [detailRoute, filesRoute])
      expect(await body(await route(get(`/api/pulls/detail?id=${encodeURIComponent(id)}`)))).toEqual([400, { error: "Invalid pull request id" }]);
    expect(s.github.detail).not.toHaveBeenCalled();
    expect(s.github.files).not.toHaveBeenCalled();
  });

  it("loads details and files for the signed-in user", async () => {
    s.githubUser = "u1";
    s.github.detail.mockResolvedValue({ pr: { id: "acme/web#7" } });
    s.github.files.mockResolvedValue({ files: [], truncated: false });
    const res = await detailRoute(get("/api/pulls/detail?id=acme/web%237"));
    expect(await body(res)).toEqual([200, { pr: { id: "acme/web#7" } }]);
    expect(res.headers.get("cache-control")).toBe("private, no-store");
    expect(s.github.detail).toHaveBeenCalledWith("acme/web#7");
    expect(await body(await filesRoute(get("/api/pulls/files?id=acme/web%237")))).toEqual([200, { files: [], truncated: false }]);
    // Real names may start with dots; only "." and ".." themselves are refused.
    expect((await detailRoute(get("/api/pulls/detail?id=acme/.github%237"))).status).toBe(200);
    expect(s.github.detail).toHaveBeenLastCalledWith("acme/.github#7");
  });

  it("maps errors to safe messages: not found, GitHub problems, and anything else", async () => {
    s.githubUser = "u1";
    const detail = () => detailRoute(get("/api/pulls/detail?id=acme/web%237"));

    s.github.detail.mockRejectedValue(new NotFoundError("Pull request"));
    expect(await body(await detail())).toEqual([404, { error: "Pull request was not found or is not accessible" }]);

    const gh = new GitHubError("RATE_LIMITED", 403, "secondary limit for token ghu_secret");
    s.github.detail.mockRejectedValue(gh);
    const [status, json] = await body(await detail());
    expect([status, json]).toEqual([502, { error: gh.userMessage, code: "RATE_LIMITED" }]);
    expect(JSON.stringify(json)).not.toContain("ghu_secret");

    s.github.detail.mockRejectedValue(new Error("connect ECONNREFUSED 10.0.0.5:5432"));
    expect(await body(await detail())).toEqual([502, { error: "Pull request details could not be loaded" }]);
  });

  it("lists the caller's notifications", async () => {
    s.githubUser = "u1";
    expect(await body(await notificationsRoute())).toEqual([200, { items: [], unread: 2 }]);
  });
});
