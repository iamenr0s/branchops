import "server-only";
import { cookies } from "next/headers";
import { isDemoOnly } from "@/lib/env";
import { auth } from "@/server/auth";
import { getAdminSession } from "@/server/services/admin-auth";

export const DEMO_COOKIE = "prcc_demo";

export type RequestContext = { mode: "demo" } | { mode: "github"; userId: string } | { mode: "anonymous" };

/**
 * Who is asking. Anonymous without an admin login (ADR-031); then demo when the deployment is demo-only or the visitor
 * chose "Explore the demo", GitHub when signed in, anonymous otherwise (pages redirect to sign-in, APIs return 401).
 */
export async function getRequestContext(): Promise<RequestContext> {
  if (!(await getAdminSession())) return { mode: "anonymous" };
  if (isDemoOnly()) return { mode: "demo" };
  const session = await auth();
  if (session?.user?.id) return { mode: "github", userId: session.user.id };
  if ((await cookies()).get(DEMO_COOKIE)?.value === "1") return { mode: "demo" };
  return { mode: "anonymous" };
}

export class UnauthenticatedError extends Error {
  constructor() {
    super("Sign in required");
    this.name = "UnauthenticatedError";
  }
}
