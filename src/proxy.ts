import { NextResponse, type NextRequest } from "next/server";
import { ADMIN_COOKIE } from "@/lib/auth/admin-cookie";

/**
 * Optimistic gate (ADR-031): without an admin session cookie, pages redirect to sign-in and APIs return 401 before any
 * page code runs. The cookie is only checked for presence here; getRequestContext validates it on every request.
 */
export function proxy(req: NextRequest) {
  if (req.cookies.has(ADMIN_COOKIE)) return NextResponse.next();
  if (req.nextUrl.pathname.startsWith("/api/")) return NextResponse.json({ error: "Admin login required" }, { status: 401 });
  return NextResponse.redirect(new URL("/sign-in", req.url));
}

export const config = {
  // Open: the sign-in page, the health check, GitHub webhooks (signature-verified) and static files.
  matcher: ["/((?!sign-in|api/health|api/webhooks|_next/static|_next/image|favicon\\.ico|.*\\.(?:png|svg|ico|webp|jpg|woff2?)$).*)"],
};
