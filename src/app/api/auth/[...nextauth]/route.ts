import { NextResponse, type NextRequest } from "next/server";
import { handlers } from "@/server/auth";
import { getAdminSession } from "@/server/services/admin-auth";

// GitHub sign-in, including its OAuth callback, only works after the admin login (ADR-031).
const adminRequired = () => NextResponse.json({ error: "Admin login required" }, { status: 401 });

export async function GET(req: NextRequest) {
  return (await getAdminSession()) ? handlers.GET(req) : adminRequired();
}

export async function POST(req: NextRequest) {
  return (await getAdminSession()) ? handlers.POST(req) : adminRequired();
}
