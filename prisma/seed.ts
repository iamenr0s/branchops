// `pnpm db:seed`: idempotent. Every row in this schema belongs to a signed-in GitHub user and is created on first
// sign-in or discovery, and demo mode keeps its data in memory (ADR-008), so there is nothing to insert. Instead the
// seed checks that migrations are applied and removes expired rows (ADR-029).
import "dotenv/config";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "../src/generated/prisma/client";

// GitHub redelivers for at most 3 days, so older delivery ids are no longer needed for de-duplication.
const DELIVERY_RETENTION_DAYS = 30;

async function main() {
  if (!process.env.DATABASE_URL) throw new Error("DATABASE_URL is not set");
  const prisma = new PrismaClient({ adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL }) });
  try {
    // Fails with a clear Prisma error when migrations have not been applied.
    const [users, repositories, auditEntries] = await Promise.all([prisma.user.count(), prisma.repository.count(), prisma.auditLog.count()]);
    const now = new Date();
    const keys = await prisma.idempotencyKey.deleteMany({ where: { expiresAt: { lt: now } } });
    const deliveries = await prisma.webhookDelivery.deleteMany({
      where: { receivedAt: { lt: new Date(now.getTime() - DELIVERY_RETENTION_DAYS * 86_400_000) } },
    });
    console.log(`Database ready: ${users} users, ${repositories} repositories, ${auditEntries} audit entries.`);
    console.log(`Removed ${keys.count} expired idempotency keys and ${deliveries.count} webhook deliveries older than ${DELIVERY_RETENTION_DAYS} days.`);
    console.log("No seed data is required: live data comes from GitHub on sign-in; demo data is generated in memory.");
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((err: unknown) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
