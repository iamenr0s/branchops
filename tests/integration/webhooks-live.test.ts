import { beforeEach, describe, expect, it, vi } from "vitest";
import { handleWebhook } from "@/server/services/webhooks";
import type { createMemoryPrisma } from "../fixtures/memory-prisma";

const db = vi.hoisted(() => ({ client: null as unknown as ReturnType<typeof createMemoryPrisma> }));
const cache = vi.hoisted(() => ({ invalidateRepository: vi.fn(), invalidateUser: vi.fn(), forgetUser: vi.fn() }));
vi.mock("@/server/db/prisma", async () => {
  const { createMemoryPrisma: create, SERVICE_MODELS } = await import("../fixtures/memory-prisma");
  db.client = create(SERVICE_MODELS);
  return { prisma: db.client };
});
vi.mock("@/server/cache", () => cache);

const t = () => db.client;

beforeEach(() => {
  db.client.reset();
  vi.clearAllMocks();
  vi.restoreAllMocks();
});

/** Stubs the installation lookup (it loads linked accounts through relations, which the fake does not model). */
function linkInstallation(githubInstallationId: number, accounts: Array<{ id: string; userId: string }>) {
  const installation = { id: "inst-1", githubInstallationId, suspendedAt: null as Date | null };
  t().installation!.rows.push(installation);
  vi.spyOn(t().installation!, "findUnique").mockImplementation(async ({ where }) =>
    where.githubInstallationId === githubInstallationId && t().installation!.rows.includes(installation)
      ? Object.assign(installation, { accounts: accounts.map((githubAccount) => ({ githubAccount })) })
      : null,
  );
  for (const a of accounts) t().gitHubAccount!.rows.push({ ...a, githubUserId: 1, discoveredAt: new Date() });
  return installation;
}

describe("handleWebhook", () => {
  it("processes a delivery once; a redelivery with the same ID is a duplicate", async () => {
    t().repository!.rows.push({ id: "r1", githubRepoId: 1, fullName: "acme/web", lastSyncedAt: new Date() });
    const payload = { action: "opened", repository: { full_name: "acme/web" }, installation: { id: 42 } };
    expect(await handleWebhook("d1", "pull_request", payload)).toBe("processed");
    expect(cache.invalidateRepository).toHaveBeenCalledWith("acme/web");
    expect(t().repository!.rows[0]!.lastSyncedAt).toBeNull();
    expect(t().webhookDelivery!.rows[0]).toMatchObject({ deliveryId: "d1", event: "pull_request", installationId: 42, processedAt: expect.any(Date) });

    expect(await handleWebhook("d1", "pull_request", payload)).toBe("duplicate");
    expect(cache.invalidateRepository).toHaveBeenCalledTimes(1);
  });

  it("ignores events it does not act on, but still records them", async () => {
    expect(await handleWebhook("d2", "star", { action: "created", repository: { full_name: "acme/web" } })).toBe("ignored");
    expect(await handleWebhook("d3", "pull_request", { action: "opened" })).toBe("ignored"); // no repository
    expect(await handleWebhook("d4", "installation", { action: "created" })).toBe("ignored"); // no installation id
    expect(t().webhookDelivery!.rows).toHaveLength(3);
  });

  it("deletes every connection of a user who revoked the app, and only theirs", async () => {
    t().gitHubAccount!.rows.push(
      { id: "a1", userId: "alice", githubUserId: 7 },
      { id: "a2", userId: "carol", githubUserId: 7 },
      { id: "a3", userId: "bob", githubUserId: 8 },
    );
    expect(await handleWebhook("d5", "github_app_authorization", { action: "revoked", sender: { id: 7 } })).toBe("processed");
    expect(t().gitHubAccount!.rows.map((r) => r.id)).toEqual(["a3"]);
    expect(cache.forgetUser.mock.calls.map(([u]) => u).sort()).toEqual(["alice", "carol"]);
  });

  it("does nothing for an authorization event without a sender", async () => {
    expect(await handleWebhook("d6", "github_app_authorization", { action: "revoked" })).toBe("ignored");
  });

  it.each([
    ["suspend", expect.any(Date)],
    ["unsuspend", null],
    ["added", null],
  ])("applies installation %s and forces rediscovery for every linked account", async (action, suspendedAt) => {
    const installation = linkInstallation(42, [{ id: "a1", userId: "alice" }, { id: "a2", userId: "bob" }]);
    t().gitHubAccount!.rows.push({ id: "other", userId: "zoe", githubUserId: 9, discoveredAt: new Date() });
    expect(await handleWebhook(`d-${action}`, "installation", { action, installation: { id: 42 } })).toBe("processed");
    expect(installation.suspendedAt).toEqual(suspendedAt);
    expect(t().gitHubAccount!.rows.filter((r) => r.discoveredAt === null).map((r) => r.id)).toEqual(["a1", "a2"]);
    expect(cache.invalidateUser.mock.calls.map(([u]) => u)).toEqual(["alice", "bob"]);
  });

  it("removes a deleted installation", async () => {
    linkInstallation(42, [{ id: "a1", userId: "alice" }]);
    expect(await handleWebhook("d7", "installation", { action: "deleted", installation: { id: 42 } })).toBe("processed");
    expect(t().installation!.rows).toHaveLength(0);
  });

  it("leaves an installation it does not know yet to discovery", async () => {
    linkInstallation(42, []);
    expect(await handleWebhook("d8", "installation_repositories", { action: "added", installation: { id: 99 } })).toBe("processed");
    expect(cache.invalidateUser).not.toHaveBeenCalled();
  });

  it("still reports the processing error when forgetting the delivery fails too", async () => {
    vi.spyOn(t().repository!, "updateMany").mockRejectedValueOnce(new Error("db down"));
    vi.spyOn(t().webhookDelivery!, "delete").mockRejectedValueOnce(new Error("delete failed"));
    await expect(handleWebhook("d10", "push", { repository: { full_name: "acme/web" } })).rejects.toThrow("db down");
  });

  it("forgets a delivery that failed, so GitHub's redelivery is processed instead of skipped", async () => {
    vi.spyOn(t().repository!, "updateMany").mockRejectedValueOnce(new Error("db down"));
    const payload = { repository: { full_name: "acme/web" } };
    await expect(handleWebhook("d9", "push", payload)).rejects.toThrow("db down");
    expect(t().webhookDelivery!.rows).toHaveLength(0);
    expect(await handleWebhook("d9", "push", payload)).toBe("processed");
  });
});
