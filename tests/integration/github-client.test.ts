import { http, HttpResponse } from "msw";
import { setupServer } from "msw/node";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { createGitHubClient } from "@/lib/github/client";
import { GitHubError } from "@/lib/github/errors";
import { getRateLimit } from "@/lib/github/rate-limit";

const API = "https://api.github.com";
const TOKEN = "ghu_testTokenValueABCDEFGHIJKLMNOP";
const server = setupServer();
beforeAll(() => server.listen({ onUnhandledFrame: "error" }));
afterEach(() => server.resetHandlers());
afterAll(() => server.close());

let n = 0;
function client() {
  const delays: number[] = [];
  const gh = createGitHubClient({
    token: TOKEN,
    owner: `account:test-${++n}`, // unique per test: rate-limit and in-flight maps are module state
    sleep: async (ms) => {
      delays.push(ms);
    },
    random: () => 0.5,
  });
  return { gh, delays, owner: `account:test-${n}` };
}

/** Responds with each response in turn (the last repeats), counting hits. */
function sequence(method: "get" | "post", path: string, responses: Array<() => Response>) {
  const hits = { count: 0 };
  server.use(http[method](`${API}${path}`, () => responses[Math.min(hits.count++, responses.length - 1)]!()));
  return hits;
}

async function caught(p: Promise<unknown>): Promise<GitHubError> {
  try {
    await p;
  } catch (e) {
    return e as GitHubError;
  }
  throw new Error("expected rejection");
}

describe("createGitHubClient", () => {
  it("retries a 502 once and then succeeds", async () => {
    const { gh, delays } = client();
    const hits = sequence("get", "/repos/acme/web", [() => new HttpResponse(null, { status: 502 }), () => HttpResponse.json({ id: 1 })]);
    const res = await gh.request("GET /repos/{owner}/{repo}", { owner: "acme", repo: "web" });
    expect(res.data).toEqual({ id: 1 });
    expect(hits.count).toBe(2);
    expect(delays).toEqual([750]);
  });

  it("honours retry-after on 429", async () => {
    const { gh, delays } = client();
    const hits = sequence("get", "/repos/acme/web", [() => HttpResponse.json({ message: "slow down" }, { status: 429, headers: { "retry-after": "2" } }), () => HttpResponse.json({ id: 1 })]);
    await gh.request("GET /repos/{owner}/{repo}", { owner: "acme", repo: "web" });
    expect(hits.count).toBe(2);
    expect(delays).toEqual([2000]);
  });

  it("throws NOT_FOUND on 404 without retrying", async () => {
    const { gh, delays } = client();
    const hits = sequence("get", "/repos/acme/web", [() => HttpResponse.json({ message: "Not Found" }, { status: 404 })]);
    const e = await caught(gh.request("GET /repos/{owner}/{repo}", { owner: "acme", repo: "web" }));
    expect(e).toBeInstanceOf(GitHubError);
    expect(e.code).toBe("NOT_FOUND");
    expect(e.status).toBe(404);
    expect(hits.count).toBe(1);
    expect(delays).toEqual([]);
  });

  it("surfaces RATE_LIMITED with retryAfterMs when the reset is too far away", async () => {
    const { gh, delays } = client();
    const reset = String(Math.floor(Date.now() / 1000) + 3600);
    const hits = sequence("get", "/user", [
      () => HttpResponse.json({ message: "API rate limit exceeded" }, { status: 403, headers: { "x-ratelimit-remaining": "0", "x-ratelimit-reset": reset, "x-ratelimit-limit": "5000" } }),
    ]);
    const e = await caught(gh.request("GET /user"));
    expect(e.code).toBe("RATE_LIMITED");
    expect(e.retryAfterMs).toBeGreaterThan(3_500_000);
    expect(hits.count).toBe(1);
    expect(delays).toEqual([]);
  });

  it("never puts the token in the thrown error, even if GitHub echoes it", async () => {
    const { gh } = client();
    server.use(http.get(`${API}/user`, ({ request }) => HttpResponse.json({ message: `Bad credentials: ${request.headers.get("authorization")}` }, { status: 401 })));
    const e = await caught(gh.request("GET /user"));
    expect(e.code).toBe("UNAUTHORIZED");
    expect(e.message).not.toContain(TOKEN);
    expect(e.userMessage).not.toContain(TOKEN);
    expect(JSON.stringify(e)).not.toContain(TOKEN);
    expect(String(e.stack)).not.toContain(TOKEN);
  });

  it("records rate-limit headers for the owner", async () => {
    const { gh, owner } = client();
    server.use(
      http.get(`${API}/user`, () =>
        HttpResponse.json({ login: "me" }, { headers: { "x-ratelimit-limit": "5000", "x-ratelimit-remaining": "4999", "x-ratelimit-reset": "1800000000", "x-ratelimit-resource": "core" } }),
      ),
    );
    expect(getRateLimit(owner)).toBeNull();
    await gh.request("GET /user");
    expect(getRateLimit(owner)).toMatchObject({ resource: "core", limit: 5000, remaining: 4999, resetAt: new Date(1_800_000_000_000).toISOString() });
  });

  it("de-duplicates concurrent identical GETs but not POSTs", async () => {
    const { gh } = client();
    const gets = { count: 0 };
    const posts = { count: 0 };
    server.use(
      http.get(`${API}/user`, async () => {
        gets.count++;
        await new Promise((r) => setTimeout(r, 20));
        return HttpResponse.json({ login: "me" });
      }),
      http.post(`${API}/repos/acme/web/issues/1/comments`, () => {
        posts.count++;
        return HttpResponse.json({ id: posts.count }, { status: 201 });
      }),
    );
    const [a, b] = await Promise.all([gh.request("GET /user"), gh.request("GET /user")]);
    expect(gets.count).toBe(1);
    expect(a.data).toEqual(b.data);
    const params = { owner: "acme", repo: "web", issue_number: 1, body: "hi" };
    await Promise.all([gh.request("POST /repos/{owner}/{repo}/issues/{issue_number}/comments", params), gh.request("POST /repos/{owner}/{repo}/issues/{issue_number}/comments", params)]);
    expect(posts.count).toBe(2);
  });
});

describe("writes are never resent after an ambiguous failure (security review)", () => {
  it("does not retry a POST that failed with 502 (it may have been applied)", async () => {
    const { gh, delays } = client();
    const hits = sequence("post", "/repos/o/r/issues/1/comments", [() => new HttpResponse(null, { status: 502 })]);
    const err = await caught(gh.request("POST /repos/{owner}/{repo}/issues/{issue_number}/comments", { owner: "o", repo: "r", issue_number: 1, body: "x" }));
    expect(err.code).toBe("UNAVAILABLE");
    expect(hits.count).toBe(1);
    expect(delays).toEqual([]);
  });

  it("does retry a POST rejected by rate limiting (GitHub did not process it)", async () => {
    const { gh } = client();
    const hits = sequence("post", "/repos/o/r/issues/1/comments", [
      () => new HttpResponse(null, { status: 429, headers: { "retry-after": "1" } }),
      () => HttpResponse.json({ id: 1 }, { status: 201 }),
    ]);
    await gh.request("POST /repos/{owner}/{repo}/issues/{issue_number}/comments", { owner: "o", repo: "r", issue_number: 1, body: "x" });
    expect(hits.count).toBe(2);
  });
});

describe("network failures and custom hosts", () => {
  it("retries a read that never reached GitHub, then reports it unavailable", async () => {
    const { gh, delays } = client();
    const hits = sequence("get", "/repos/acme/web", [() => HttpResponse.error()]);
    const err = await caught(gh.request("GET /repos/{owner}/{repo}", { owner: "acme", repo: "web" }));
    expect(err).toBeInstanceOf(GitHubError);
    expect(err.code).toBe("UNAVAILABLE"); // Octokit reports a network failure as status 500
    expect(hits.count).toBe(4);
    expect(delays).toEqual([750, 1000, 1500]);
  });

  it("sends requests to a GitHub Enterprise base URL", async () => {
    const gh = createGitHubClient({ token: TOKEN, owner: `account:test-${++n}`, baseUrl: "https://ghe.example.com/api/v3" });
    server.use(http.get("https://ghe.example.com/api/v3/repos/acme/web", () => HttpResponse.json({ id: 7 })));
    const res = await gh.request("GET /repos/{owner}/{repo}", { owner: "acme", repo: "web" });
    expect(res.data).toEqual({ id: 7 });
  });
});
