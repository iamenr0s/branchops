import "server-only";
import { NextResponse } from "next/server";
import { NotFoundError } from "@/lib/data-source/types";
import { GitHubError } from "@/lib/github/errors";
import { UnauthenticatedError } from "@/server/context";

/** Maps domain errors to JSON responses with fixed, user-safe messages. */
export function errorResponse(err: unknown, fallback: string) {
  if (err instanceof UnauthenticatedError) return NextResponse.json({ error: "Sign in required" }, { status: 401 });
  if (err instanceof NotFoundError) return NextResponse.json({ error: err.message }, { status: 404 });
  if (err instanceof GitHubError) return NextResponse.json({ error: err.userMessage, code: err.code }, { status: 502 });
  return NextResponse.json({ error: fallback }, { status: 502 });
}
