import "server-only";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "@/generated/prisma/client";

const globalForPrisma = globalThis as unknown as { __prisma?: PrismaClient };

// One client per process (survives dev hot reload). Connects lazily on first query.
export const prisma: PrismaClient =
  globalForPrisma.__prisma ?? new PrismaClient({ adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL }) });
globalForPrisma.__prisma = prisma;
