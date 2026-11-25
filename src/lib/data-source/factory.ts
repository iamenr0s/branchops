import "server-only";
import type { PRDataSource } from "@/lib/data-source/types";
import { DemoDataSource } from "@/lib/demo/data-source";
import { GitHubDataSource } from "@/lib/github/data-source";
import { getRequestContext, UnauthenticatedError, type RequestContext } from "@/server/context";

/** Picks the data source for the current request (ADR-001). Components never see which one it is. */
export async function getDataSource(ctx?: RequestContext): Promise<PRDataSource> {
  const context = ctx ?? (await getRequestContext());
  if (context.mode === "demo") return new DemoDataSource();
  if (context.mode === "github") return new GitHubDataSource(context.userId);
  throw new UnauthenticatedError();
}
