import "server-only";
import { INSTALLATION_EVENTS, REPOSITORY_EVENTS, REVOCATION_EVENT, type WebhookPayload } from "@/lib/github/webhooks";
import { forgetUser, invalidateRepository, invalidateUser } from "@/server/cache";
import { prisma } from "@/server/db/prisma";

export type DeliveryOutcome = "processed" | "duplicate" | "ignored";

/** Records the delivery once (redeliveries reuse X-GitHub-Delivery) and applies its effect. */
export async function handleWebhook(deliveryId: string, event: string, payload: WebhookPayload): Promise<DeliveryOutcome> {
  const installationId = payload.installation?.id ?? null;
  const created = await prisma.webhookDelivery.createMany({ data: [{ deliveryId, event, installationId }], skipDuplicates: true });
  if (created.count === 0) return "duplicate";

  try {
    const outcome = await applyDelivery(event, payload, installationId);
    await prisma.webhookDelivery.update({ where: { deliveryId }, data: { processedAt: new Date() } });
    return outcome;
  } catch (err) {
    // Forget the delivery so a redelivery of the same ID is processed instead of skipped as a duplicate.
    await prisma.webhookDelivery.delete({ where: { deliveryId } }).catch(() => undefined);
    throw err;
  }
}

async function applyDelivery(event: string, payload: WebhookPayload, installationId: number | null): Promise<DeliveryOutcome> {
  let outcome: DeliveryOutcome = "ignored";
  if (REPOSITORY_EVENTS.has(event) && payload.repository) {
    invalidateRepository(payload.repository.full_name);
    await prisma.repository.updateMany({ where: { fullName: payload.repository.full_name }, data: { lastSyncedAt: null } });
    outcome = "processed";
  } else if (event === REVOCATION_EVENT && payload.action === "revoked" && payload.sender) {
    await revokeUserTokens(payload.sender.id);
    outcome = "processed";
  } else if (INSTALLATION_EVENTS.has(event) && installationId !== null) {
    await applyInstallationEvent(installationId, payload.action);
    outcome = "processed";
  }
  return outcome;
}

async function applyInstallationEvent(githubInstallationId: number, action: string | undefined) {
  const installation = await prisma.installation.findUnique({
    where: { githubInstallationId },
    include: { accounts: { include: { githubAccount: { select: { id: true, userId: true } } } } },
  });
  if (!installation) return; // Unknown yet: discovery picks it up when a user signs in.
  if (action === "suspend") await prisma.installation.update({ where: { id: installation.id }, data: { suspendedAt: new Date() } });
  if (action === "unsuspend") await prisma.installation.update({ where: { id: installation.id }, data: { suspendedAt: null } });
  // Repositories or access changed: force rediscovery for every account linked to this installation.
  const accountIds = installation.accounts.map((a) => a.githubAccount.id);
  await prisma.gitHubAccount.updateMany({ where: { id: { in: accountIds } }, data: { discoveredAt: null } });
  if (action === "deleted") await prisma.installation.delete({ where: { id: installation.id } });
  for (const a of installation.accounts) invalidateUser(a.githubAccount.userId);
}

/** Removes every connection for this GitHub user (tokens plus discovered links, which are useless without them); signing in again recreates and rediscovers. */
async function revokeUserTokens(githubUserId: number) {
  const accounts = await prisma.gitHubAccount.findMany({ where: { githubUserId }, select: { userId: true } });
  await prisma.gitHubAccount.deleteMany({ where: { githubUserId } });
  for (const a of accounts) forgetUser(a.userId);
}
