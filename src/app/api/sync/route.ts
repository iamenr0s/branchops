import { NextResponse, type NextRequest } from "next/server";
import { invalidateUser } from "@/server/cache";
import { getRequestContext } from "@/server/context";

export const dynamic = "force-dynamic";

/** CSRF: browsers always send Origin on POST; require it and match the host we are served on. */
function isSameOrigin(req: NextRequest): boolean {
  const origin = req.headers.get("origin");
  if (!origin) return false;
  try {
    return new URL(origin).host === (req.headers.get("x-forwarded-host") ?? req.headers.get("host"));
  } catch {
    return false; // e.g. "null" from sandboxed frames
  }
}

/** Manual refresh: drops this user's cached PR data so the next read goes to GitHub. */
export async function POST(req: NextRequest) {
  if (!isSameOrigin(req)) return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  const ctx = await getRequestContext();
  if (ctx.mode === "anonymous") return NextResponse.json({ error: "Sign in required" }, { status: 401 });
  if (ctx.mode === "github") invalidateUser(ctx.userId);
  return NextResponse.json({ ok: true });
}
