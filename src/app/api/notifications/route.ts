import { NextResponse } from "next/server";
import { getRequestContext, UnauthenticatedError } from "@/server/context";
import { errorResponse } from "@/server/services/api-errors";
import { listNotifications } from "@/server/services/notifications";

export const dynamic = "force-dynamic";

/** The caller's own notifications, newest first, plus the unread count. */
export async function GET() {
  try {
    const ctx = await getRequestContext();
    if (ctx.mode === "anonymous") throw new UnauthenticatedError();
    return NextResponse.json(await listNotifications(ctx), { headers: { "Cache-Control": "private, no-store" } });
  } catch (err) {
    return errorResponse(err, "Failed to load notifications");
  }
}
