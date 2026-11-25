import { NextResponse } from "next/server";
import { getPullsPayload } from "@/server/services/pulls";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    return NextResponse.json(await getPullsPayload(), { headers: { "Cache-Control": "private, no-store" } });
  } catch {
    return NextResponse.json({ error: "Failed to load pull requests" }, { status: 502 });
  }
}
