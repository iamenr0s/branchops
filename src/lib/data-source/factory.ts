import "server-only";
import type { PRDataSource } from "@/lib/data-source/types";
import { DemoDataSource } from "@/lib/demo/data-source";

export function isDemoMode(): boolean {
  return process.env.DEMO_MODE !== "false";
}

/** Picks the data source for the current request. GitHubDataSource is wired in Phase 2. */
export async function getDataSource(): Promise<PRDataSource> {
  return new DemoDataSource();
}
