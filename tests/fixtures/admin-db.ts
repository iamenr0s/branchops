import { Prisma } from "@/generated/prisma/client";

/**
 * In-memory stand-ins for the admin tables (AdminUser, AdminSession, LoginThrottle, AuditLog) and for the request
 * cookies and headers, so the admin login services run end to end without Postgres. Only the query shapes those
 * services use are supported; anything else throws, so a new query shape fails loudly instead of passing vacuously.
 */

export interface AdminRow {
  id: string;
  username: string;
  passwordHash: string;
  totpSecretEnc: string | null;
  totpEnabled: boolean;
  totpLastStep: number | null;
  recoveryCodes: string[];
}
interface SessionRow { tokenHash: string; adminId: string; mfaPending: boolean; expiresAt: Date }
interface ThrottleRow { key: string; failures: number; windowStart: Date; lockLevel: number; lockedUntil: Date | null }
export interface AuditRow { actor: string; action: string; target: string; result: string }

export const db = {
  admins: [] as AdminRow[],
  sessions: [] as SessionRow[],
  throttles: new Map<string, ThrottleRow>(),
  audit: [] as AuditRow[],
};

export const jar = new Map<string, string>();
export const request = { headers: new Headers() };

export function resetAdminDb(): void {
  db.admins = [];
  db.sessions = [];
  db.throttles.clear();
  db.audit = [];
  jar.clear();
  request.headers = new Headers();
}

const unsupported = (what: string): never => {
  throw new Error(`admin-db fixture: unsupported query ${what}`);
};

const adminById = (id: string) => db.admins.find((a) => a.id === id) ?? null;
type Select = Record<string, boolean | { select: Record<string, boolean> }>;
const pick = <T extends object>(row: T, fields: Record<string, unknown>) =>
  Object.fromEntries(Object.entries(row).filter(([k]) => fields[k])) as Partial<T>;

/** A session with its admin, narrowed to `select` the way Prisma does (so a test sees no field Prisma would omit). */
function withAdmin(s: SessionRow | undefined, select?: Select) {
  if (!s) return null;
  const admin = adminById(s.adminId)!;
  if (!select) return { ...s, admin };
  const adminSelect = select.admin;
  return { ...pick(s, select), admin: typeof adminSelect === "object" ? pick(admin, adminSelect.select) : admin };
}

export const fakePrisma = {
  adminUser: {
    count: async () => db.admins.length,
    findFirst: async () => db.admins[0] ?? null,
    findUniqueOrThrow: async ({ where }: { where: { id: string } }) => {
      const admin = adminById(where.id);
      if (!admin) throw new Error("AdminUser not found");
      return { ...admin, recoveryCodes: [...admin.recoveryCodes] };
    },
    create: async ({ data }: { data: { username: string; passwordHash: string } }) => {
      // The `singleton` unique column: a second admin violates it, as in Postgres.
      if (db.admins.length > 0) throw new Prisma.PrismaClientKnownRequestError("Unique constraint", { code: "P2002", clientVersion: "test" });
      const admin: AdminRow = { id: `admin-${db.admins.length + 1}`, totpSecretEnc: null, totpEnabled: false, totpLastStep: null, recoveryCodes: [], ...data };
      db.admins.push(admin);
      return admin;
    },
    update: async ({ where, data }: { where: { id: string }; data: Partial<AdminRow> }) => Object.assign(adminById(where.id)!, data),
    updateMany: async ({ where, data }: { where: { id: string; OR: Array<{ totpLastStep: null | { lt: number } }> }; data: Partial<AdminRow> }) => {
      const admin = adminById(where.id);
      const matches = where.OR.some((c) => (c.totpLastStep === null ? admin?.totpLastStep === null : (admin?.totpLastStep ?? Infinity) < c.totpLastStep.lt));
      if (!admin || !matches) return { count: 0 };
      Object.assign(admin, data);
      return { count: 1 };
    },
  },
  // Only the recovery-code removal in consumeSecondFactor uses raw SQL: values are [hash, adminId, hash].
  $executeRaw: async (_sql: TemplateStringsArray, hash: string, adminId: string) => {
    const admin = adminById(adminId);
    if (!admin?.recoveryCodes.includes(hash)) return 0;
    admin.recoveryCodes = admin.recoveryCodes.filter((c) => c !== hash);
    return 1;
  },
  adminSession: {
    findUnique: async ({ where, select }: { where: { tokenHash: string }; select?: Select }) =>
      withAdmin(db.sessions.find((s) => s.tokenHash === where.tokenHash), select),
    create: async ({ data }: { data: SessionRow }) => {
      db.sessions.push({ ...data });
      return data;
    },
    delete: async ({ where }: { where: { tokenHash: string } }) => {
      db.sessions = db.sessions.filter((s) => s.tokenHash !== where.tokenHash);
    },
    deleteMany: async ({ where }: { where: { adminId?: string; tokenHash?: string; expiresAt?: { lt: Date } } }) => {
      const before = db.sessions.length;
      if (where.adminId) db.sessions = db.sessions.filter((s) => s.adminId !== where.adminId);
      else if (where.tokenHash) db.sessions = db.sessions.filter((s) => s.tokenHash !== where.tokenHash);
      else if (where.expiresAt) db.sessions = db.sessions.filter((s) => s.expiresAt >= where.expiresAt!.lt);
      else unsupported("adminSession.deleteMany");
      return { count: before - db.sessions.length };
    },
  },
  loginThrottle: {
    findMany: async ({ where }: { where: { key: { in: string[] } } }) => where.key.in.flatMap((k) => db.throttles.get(k) ?? []),
    findUnique: async ({ where }: { where: { key: string } }) => db.throttles.get(where.key) ?? null,
    upsert: async ({ where, create, update }: { where: { key: string }; create: ThrottleRow; update: Partial<ThrottleRow> }) => {
      const row = db.throttles.get(where.key);
      db.throttles.set(where.key, row ? { ...row, ...update } : { ...create });
    },
    deleteMany: async ({ where }: { where: { key: { in: string[] } } }) => {
      for (const k of where.key.in) db.throttles.delete(k);
    },
  },
  auditLog: {
    create: async ({ data }: { data: AuditRow }) => {
      db.audit.push(data);
    },
  },
};

export const fakeCookies = async () => ({
  get: (name: string) => (jar.has(name) ? { name, value: jar.get(name)! } : undefined),
  set: (name: string, value: string) => void jar.set(name, value),
  delete: (name: string) => void jar.delete(name),
});

export const fakeHeaders = async () => request.headers;
