import { http, HttpResponse } from "msw";
import { setupServer } from "msw/node";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { createGitHubClient } from "@/lib/github/client";
import { listUserInstallationRepos, listUserInstallations } from "@/lib/github/discovery";
import { buildBatchQuery } from "@/lib/github/queries";

const API = "https://api.github.com";
const server = setupServer();
beforeAll(() => server.listen({ onUnhandledFrame: "error" }));
afterEach(() => server.resetHandlers());
afterAll(() => server.close());

const gh = () => createGitHubClient({ token: "ghu_test", owner: "account:discovery", sleep: async () => {}, random: () => 0.5 });
const range = (from: number, count: number) => Array.from({ length: count }, (_, i) => from + i);

describe("listUserInstallations", () => {
  it("paginates and maps installations", async () => {
    const pages: string[] = [];
    server.use(
      http.get(`${API}/user/installations`, ({ request }) => {
        const url = new URL(request.url);
        pages.push(`${url.searchParams.get("page")}/${url.searchParams.get("per_page")}`);
        const ids = url.searchParams.get("page") === "1" ? range(1, 100) : range(101, 2);
        return HttpResponse.json({
          total_count: 102,
          installations: ids.map((id) => ({
            id,
            account: id === 101 ? { slug: "enterprise-x" } : { login: `acct${id}` },
            target_type: id % 2 ? "Organization" : "User",
            suspended_at: id === 102 ? "2026-11-01T00:00:00Z" : null,
          })),
        });
      }),
    );
    const out = await listUserInstallations(gh());
    expect(pages).toEqual(["1/100", "2/100"]);
    expect(out).toHaveLength(102);
    expect(out[0]!).toEqual({ id: 1, accountLogin: "acct1", accountType: "ORGANIZATION", suspended: false });
    expect(out[1]!.accountType).toBe("USER");
    expect(out[100]!.accountLogin).toBe("enterprise-x");
    expect(out[101]!.suspended).toBe(true);
  });
});

describe("listUserInstallationRepos", () => {
  it("paginates and maps repositories", async () => {
    let requests = 0;
    server.use(
      http.get(`${API}/user/installations/77/repositories`, ({ request }) => {
        requests++;
        const ids = new URL(request.url).searchParams.get("page") === "1" ? range(1, 100) : range(101, 1);
        return HttpResponse.json({
          total_count: 101,
          repositories: ids.map((id) => ({
            id,
            name: `repo${id}`,
            full_name: `acme/repo${id}`,
            owner: { login: "acme" },
            private: id === 1,
            archived: id === 2,
            ...(id === 101 ? {} : { default_branch: "trunk" }),
          })),
        });
      }),
    );
    const out = await listUserInstallationRepos(gh(), 77);
    expect(requests).toBe(2);
    expect(out).toHaveLength(101);
    expect(out[0]!).toEqual({ id: 1, owner: "acme", name: "repo1", fullName: "acme/repo1", isPrivate: true, archived: false, defaultBranch: "trunk" });
    expect(out[1]!.archived).toBe(true);
    expect(out[100]!.defaultBranch).toBe("main");
  });
});

describe("buildBatchQuery", () => {
  it("aliases repositories and passes owner/name only as variables", () => {
    const evil = 'x") { __typename } #';
    const { query, variables } = buildBatchQuery([
      { owner: "acme", name: "web" },
      { owner: "acme", name: evil },
      { owner: "other", name: "api" },
    ]);
    expect(query).toMatch(/\br0: repository\(owner: \$o0, name: \$n0\)/);
    expect(query).toMatch(/\br1: repository\(owner: \$o1, name: \$n1\)/);
    expect(query).toMatch(/\br2: repository\(owner: \$o2, name: \$n2\)/);
    expect(query).not.toMatch(/\br3:/);
    expect(query).not.toContain(evil);
    expect(query).not.toContain("acme");
    expect(variables).toEqual({ o0: "acme", n0: "web", o1: "acme", n1: evil, o2: "other", n2: "api" });
  });
});
