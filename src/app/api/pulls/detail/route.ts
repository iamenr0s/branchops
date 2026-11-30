import { NextResponse, type NextRequest } from "next/server";
import { getDataSource } from "@/lib/data-source/factory";
import { prIdSchema } from "@/lib/validation/pr-actions";
import { errorResponse } from "@/server/services/api-errors";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const id = prIdSchema.safeParse(req.nextUrl.searchParams.get("id"));
  if (!id.success) return NextResponse.json({ error: "Invalid pull request id" }, { status: 400 });
  try {
    const source = await getDataSource();
    return NextResponse.json(await source.getPullRequestDetail(id.data), { headers: { "Cache-Control": "private, no-store" } });
  } catch (err) {
    return errorResponse(err, "Pull request details could not be loaded");
  }
}
