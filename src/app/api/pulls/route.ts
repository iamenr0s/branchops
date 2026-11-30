import { NextResponse } from "next/server";
import { errorResponse } from "@/server/services/api-errors";
import { getPullsPayload } from "@/server/services/pulls";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    return NextResponse.json(await getPullsPayload(), { headers: { "Cache-Control": "private, no-store" } });
  } catch (err) {
    return errorResponse(err, "Failed to load pull requests");
  }
}
