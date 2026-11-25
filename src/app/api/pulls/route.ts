import { NextResponse } from "next/server";
import { GitHubError } from "@/lib/github/errors";
import { UnauthenticatedError } from "@/server/context";
import { getPullsPayload } from "@/server/services/pulls";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    return NextResponse.json(await getPullsPayload(), { headers: { "Cache-Control": "private, no-store" } });
  } catch (err) {
    if (err instanceof UnauthenticatedError) return NextResponse.json({ error: "Sign in required" }, { status: 401 });
    // GitHubError messages are fixed, redacted text the user can act on (reconnect, wait for rate limit).
    if (err instanceof GitHubError) return NextResponse.json({ error: err.userMessage, code: err.code }, { status: 502 });
    return NextResponse.json({ error: "Failed to load pull requests" }, { status: 502 });
  }
}
