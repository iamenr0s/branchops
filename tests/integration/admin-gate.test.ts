import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { ADMIN_COOKIE } from "@/lib/auth/admin-cookie";
import { config, proxy } from "@/proxy";

const m = vi.hoisted(() => ({ session: null as object | null, get: vi.fn(), post: vi.fn() }));
vi.mock("@/server/auth", () => ({ handlers: { GET: m.get, POST: m.post } }));
vi.mock("@/server/services/admin-auth", () => ({ getAdminSession: async () => m.session }));

const req = (path: string, cookie = false, method = "GET") =>
  new NextRequest(`https://prs.example.com${path}`, { method, headers: cookie ? { cookie: `${ADMIN_COOKIE}=x` } : {} });

// Next compiles the matcher with path-to-regexp; this pattern is a plain regex group, so anchoring it is equivalent.
const gated = (path: string) => config.matcher.some((p) => new RegExp(`^${p}$`).test(path));

describe("proxy admin gate", () => {
  it("lets requests with an admin session cookie through", () => {
    const res = proxy(req("/pulls", true));
    expect(res.headers.get("x-middleware-next")).toBe("1");
  });

  it("redirects pages to sign-in without the cookie", () => {
    const res = proxy(req("/settings/accounts?x=1"));
    expect(res.status).toBe(307);
    expect(res.headers.get("location")).toBe("https://prs.example.com/sign-in");
  });

  it("answers APIs with 401 instead of a redirect", async () => {
    const res = proxy(req("/api/pulls"));
    expect(res.status).toBe(401);
    expect(await res.json()).toEqual({ error: "Admin login required" });
  });

  it.each(["/", "/pulls", "/settings/admin", "/api/pulls", "/api/sync", "/api/notifications", "/api/auth/signin/github", "/analytics"])("gates %s", (path) => {
    expect(gated(path)).toBe(true);
  });

  it.each(["/sign-in", "/api/health", "/api/webhooks/github", "/_next/static/chunks/a.js", "/_next/image", "/favicon.ico", "/logo.svg", "/fonts/inter.woff2"])(
    "leaves %s open",
    (path) => {
      expect(gated(path)).toBe(false);
    },
  );
});

describe("Auth.js route", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    m.session = null;
  });

  it("refuses GitHub sign-in and its callback without an admin login", async () => {
    const { GET, POST } = await import("@/app/api/auth/[...nextauth]/route");
    for (const res of [await GET(req("/api/auth/callback/github")), await POST(req("/api/auth/signin/github", false, "POST"))]) {
      expect(res.status).toBe(401);
      expect(await res.json()).toEqual({ error: "Admin login required" });
    }
    expect(m.get).not.toHaveBeenCalled();
    expect(m.post).not.toHaveBeenCalled();
  });

  it("hands the request to Auth.js once an admin is logged in", async () => {
    m.session = { username: "admin" };
    m.get.mockResolvedValue(new Response("get"));
    m.post.mockResolvedValue(new Response("post"));
    const { GET, POST } = await import("@/app/api/auth/[...nextauth]/route");
    const g = req("/api/auth/session");
    const p = req("/api/auth/signin/github", false, "POST");
    expect(await (await GET(g)).text()).toBe("get");
    expect(await (await POST(p)).text()).toBe("post");
    expect(m.get).toHaveBeenCalledWith(g);
    expect(m.post).toHaveBeenCalledWith(p);
  });
});
