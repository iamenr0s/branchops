import { Prisma } from "@/generated/prisma/client";

/**
 * A small in-memory Prisma stand-in for service tests that need the live (database) code paths without Postgres.
 *
 * Supported: findUnique/findFirst/findMany (orderBy one field, take), count, create, createMany (skipDuplicates),
 * update, updateMany, upsert, delete, deleteMany, findFirstOrThrow. Filters: equality (including null), `in`, `lt`,
 * `gt`, `not`, `equals` (with `mode: "insensitive"`), `OR`, and compound unique keys such as `userId_key: { userId, key }`. Unique constraints throw P2002 and missing rows for
 * update/delete throw P2025, as Prisma does. `select` returns whole rows and relations (`include`) are not modelled:
 * a query using `include` throws, so a test must stub that call explicitly instead of passing vacuously.
 */

type Row = Record<string, unknown>;
type Where = Record<string, unknown>;
type OrderBy = Record<string, "asc" | "desc">;

export interface ModelSpec {
  /** Field sets that must be unique; the first is the primary key. */
  unique: string[][];
  /** Column defaults applied on create (functions run per row). */
  defaults?: Record<string, unknown | (() => unknown)>;
}

const known = (code: string, message: string) => new Prisma.PrismaClientKnownRequestError(message, { code, clientVersion: "memory" });
const OPERATORS = ["in", "lt", "gt", "not", "equals"];
const isOperator = (cond: unknown) => !!cond && typeof cond === "object" && !(cond instanceof Date) && OPERATORS.some((op) => op in cond);

function matchValue(actual: unknown, cond: unknown): boolean {
  if (cond instanceof Date) return actual instanceof Date && actual.getTime() === cond.getTime();
  if (!isOperator(cond)) {
    if (cond !== null && typeof cond === "object") throw new Error(`memory-prisma: unsupported filter ${JSON.stringify(cond)}`);
    return actual === cond;
  }
  const c = cond as Record<string, unknown>;
  if ("equals" in c) {
    const fold = (v: unknown) => (c.mode === "insensitive" && typeof v === "string" ? v.toLocaleLowerCase() : v);
    return fold(actual) === fold(c.equals);
  }
  if ("in" in c) return (c.in as unknown[]).includes(actual);
  if ("lt" in c) return actual !== null && actual !== undefined && (actual as number | Date) < (c.lt as number | Date);
  if ("gt" in c) return actual !== null && actual !== undefined && (actual as number | Date) > (c.gt as number | Date);
  return !matchValue(actual, c.not);
}

function matches(row: Row, where: Where | undefined): boolean {
  if (!where) return true;
  return Object.entries(where).every(([field, cond]) => {
    if (field === "OR") return (cond as Where[]).some((w) => matches(row, w));
    // A compound unique key such as `userId_key: { userId, key }`.
    if (cond && typeof cond === "object" && !(cond instanceof Date) && !isOperator(cond)) return matches(row, cond as Where);
    return matchValue(row[field], cond);
  });
}

let seq = 0;

class Table {
  rows: Row[] = [];
  constructor(private readonly name: string, private readonly spec: ModelSpec) {}

  private noInclude(args: { include?: unknown } | undefined) {
    if (args?.include) throw new Error(`memory-prisma: ${this.name} with include is not modelled; stub this call in the test`);
  }

  private checkUnique(row: Row, except?: Row) {
    for (const fields of this.spec.unique) {
      if (fields.some((f) => row[f] === undefined || row[f] === null)) continue;
      if (this.rows.some((r) => r !== except && fields.every((f) => r[f] === row[f]))) throw known("P2002", `Unique constraint failed on ${this.name}(${fields})`);
    }
  }

  private build(data: Row): Row {
    const row: Row = {};
    for (const [k, v] of Object.entries(this.spec.defaults ?? {})) row[k] = typeof v === "function" ? (v as () => unknown)() : v;
    if (this.spec.unique[0]?.[0] === "id" && data.id === undefined) row.id = `${this.name}-${++seq}`;
    return { ...row, createdAt: new Date(), ...data };
  }

  private one(where: Where, op: string): Row {
    const row = this.rows.find((r) => matches(r, where));
    if (!row) throw known("P2025", `${this.name}.${op}: record not found`);
    return row;
  }

  findUnique = async (args: { where: Where; include?: unknown }) => {
    this.noInclude(args);
    return this.rows.find((r) => matches(r, args.where)) ?? null;
  };

  findFirst = async (args: { where?: Where; include?: unknown } = {}) => {
    this.noInclude(args);
    return this.rows.find((r) => matches(r, args.where)) ?? null;
  };

  findFirstOrThrow = async (args: { where?: Where } = {}) => this.one(args.where ?? {}, "findFirstOrThrow");

  findMany = async (args: { where?: Where; orderBy?: OrderBy | OrderBy[]; take?: number; include?: unknown } = {}) => {
    this.noInclude(args);
    const order = [args.orderBy ?? []].flat().flatMap((o) => Object.entries(o));
    const rows = this.rows
      .filter((r) => matches(r, args.where))
      .sort((a, b) => {
        for (const [field, dir] of order) {
          const [x, y] = [a[field] as number, b[field] as number];
          if (x !== y) return (x < y ? -1 : 1) * (dir === "desc" ? -1 : 1);
        }
        return 0;
      });
    return args.take === undefined ? rows : rows.slice(0, args.take);
  };

  count = async (args: { where?: Where } = {}) => this.rows.filter((r) => matches(r, args.where)).length;

  create = async (args: { data: Row }) => {
    const row = this.build(args.data);
    this.checkUnique(row);
    this.rows.push(row);
    return row;
  };

  createMany = async (args: { data: Row[]; skipDuplicates?: boolean }) => {
    let count = 0;
    for (const data of args.data) {
      try {
        await this.create({ data });
        count++;
      } catch (err) {
        if (!(args.skipDuplicates && err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002")) throw err;
      }
    }
    return { count };
  };

  update = async (args: { where: Where; data: Row }) => {
    const row = this.one(args.where, "update");
    this.checkUnique({ ...row, ...args.data }, row);
    return Object.assign(row, args.data);
  };

  updateMany = async (args: { where?: Where; data: Row }) => {
    const rows = this.rows.filter((r) => matches(r, args.where));
    for (const r of rows) Object.assign(r, args.data);
    return { count: rows.length };
  };

  upsert = async (args: { where: Where; create: Row; update: Row }) =>
    this.rows.some((r) => matches(r, args.where)) ? this.update({ where: args.where, data: args.update }) : this.create({ data: args.create });

  delete = async (args: { where: Where }) => {
    const row = this.one(args.where, "delete");
    this.rows = this.rows.filter((r) => r !== row);
    return row;
  };

  deleteMany = async (args: { where?: Where } = {}) => {
    const before = this.rows.length;
    this.rows = this.rows.filter((r) => !matches(r, args.where));
    return { count: before - this.rows.length };
  };
}

export type MemoryPrisma = Record<string, Table> & { reset(): void };

/** Builds a fake client with one table per model in `models`; `reset()` empties every table. */
export function createMemoryPrisma(models: Record<string, ModelSpec>): MemoryPrisma {
  const tables = Object.fromEntries(Object.entries(models).map(([name, spec]) => [name, new Table(name, spec)]));
  return Object.assign(tables, {
    reset() {
      for (const t of Object.values(tables)) t.rows = [];
    },
  }) as MemoryPrisma;
}

/** The models the notification, audit, idempotency and webhook services use, with their schema defaults. */
export const SERVICE_MODELS: Record<string, ModelSpec> = {
  auditLog: { unique: [["id"]], defaults: { userId: null, simulated: false, errorCode: null, metadata: null } },
  idempotencyKey: { unique: [["userId", "key"]], defaults: { status: "PENDING", result: null } },
  notificationPreference: { unique: [["id"], ["userId", "event"]], defaults: { inApp: true, slack: false, teams: false } },
  notification: { unique: [["id"], ["userId", "dedupeKey"]], defaults: { url: null, readAt: null } },
  webhookTarget: { unique: [["id"], ["userId", "kind"]], defaults: { enabled: true } },
  webhookDelivery: { unique: [["deliveryId"]], defaults: { installationId: null, processedAt: null, receivedAt: () => new Date() } },
  repository: { unique: [["id"], ["githubRepoId"]], defaults: { lastSyncedAt: null } },
  installation: { unique: [["id"], ["githubInstallationId"]], defaults: { suspendedAt: null } },
  gitHubAccount: { unique: [["id"], ["userId", "githubUserId"]], defaults: { discoveredAt: null } },
  savedView: { unique: [["id"], ["userId", "name"]], defaults: { position: 0 } },
  scoringConfig: { unique: [["id"], ["userId"]] },
};
