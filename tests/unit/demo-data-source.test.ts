import { beforeEach, describe, expect, it } from "vitest";
import { NotFoundError } from "@/lib/data-source/types";
import { DemoDataSource } from "@/lib/demo/data-source";
import { resetDemoStore } from "@/lib/demo/store";
import { repoSettingsInputSchema } from "@/lib/validation/settings";

const ds = new DemoDataSource();
beforeEach(() => {
  resetDemoStore();
});

describe("DemoDataSource repository settings", () => {
  it("excluding a repo hides its PRs but keeps the repo listed", async () => {
    const repo = (await ds.listRepositories())[0]!;
    expect((await ds.listPullRequests()).some((p) => p.repoFullName === repo.fullName)).toBe(true);
    await ds.updateRepositorySettings(repo.id, { included: false });
    expect((await ds.listPullRequests()).some((p) => p.repoFullName === repo.fullName)).toBe(false);
    expect((await ds.listRepositories()).find((r) => r.id === repo.id)?.included).toBe(false);
  });

  it("persists favourite, group and importance", async () => {
    const repo = (await ds.listRepositories())[0]!;
    await ds.updateRepositorySettings(repo.id, { favourite: true, group: "Core", importance: 3 });
    expect((await ds.listRepositories()).find((r) => r.id === repo.id)).toMatchObject({ favourite: true, group: "Core", importance: 3 });
  });

  it("clamps importance to 0..5", async () => {
    const repo = (await ds.listRepositories())[0]!;
    expect((await ds.updateRepositorySettings(repo.id, { importance: 9 })).importance).toBe(5);
    expect((await ds.updateRepositorySettings(repo.id, { importance: -2 })).importance).toBe(0);
  });

  it("throws NotFoundError for an unknown repo", async () => {
    await expect(ds.updateRepositorySettings("nobody/none", { favourite: true })).rejects.toBeInstanceOf(NotFoundError);
  });

  it("lists one connection with an installation per organisation", async () => {
    const conns = await ds.listConnections();
    const orgs = await ds.listOrganisations();
    expect(conns).toHaveLength(1);
    expect(conns[0]!.installations.map((i) => i.login).sort()).toEqual(orgs.map((o) => o.login).sort());
    expect(conns[0]!.installations.reduce((n, i) => n + i.repositoryCount, 0)).toBe((await ds.listRepositories()).length);
  });
});

describe("repoSettingsInputSchema", () => {
  const ok = (v: unknown) => repoSettingsInputSchema.safeParse(v).success;

  it("rejects empty patches, unknown keys, bad repo ids and importance 6", () => {
    expect(ok({ repoId: "acme/web", patch: {} })).toBe(false);
    expect(ok({ repoId: "acme/web", patch: { included: true, admin: true } })).toBe(false);
    expect(ok({ repoId: "acme", patch: { included: true } })).toBe(false);
    expect(ok({ repoId: "acme/web/../x", patch: { included: true } })).toBe(false);
    expect(ok({ repoId: "acme/web", patch: { importance: 6 } })).toBe(false);
    expect(ok({ repoId: "acme/web", patch: { importance: 5 } })).toBe(true);
  });

  it("turns an empty group into null", () => {
    expect(repoSettingsInputSchema.parse({ repoId: "acme/web", patch: { group: "  " } }).patch.group).toBeNull();
    expect(repoSettingsInputSchema.parse({ repoId: "acme/web", patch: { group: "" } }).patch.group).toBeNull();
  });
});
