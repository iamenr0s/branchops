import { NextResponse, type NextRequest } from "next/server";
import { getEnv } from "@/lib/env";
import { verifyWebhookSignature, webhookPayloadSchema } from "@/lib/github/webhooks";
import { handleWebhook } from "@/server/services/webhooks";

export const dynamic = "force-dynamic";

const MAX_BODY_BYTES = 5 * 1024 * 1024;
const DELIVERY_ID = /^[0-9a-f-]{8,64}$/i;

/** Reads the body with a hard cap: Content-Length is absent for chunked uploads, so it cannot be trusted. */
async function readCapped(req: NextRequest, max: number): Promise<Buffer | null> {
  if (Number(req.headers.get("content-length") ?? 0) > max) return null;
  if (!req.body) return Buffer.alloc(0);
  const chunks: Uint8Array[] = [];
  let size = 0;
  const reader = req.body.getReader();
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > max) {
      await reader.cancel();
      return null;
    }
    chunks.push(value);
  }
  return Buffer.concat(chunks);
}

export async function POST(req: NextRequest) {
  const secret = getEnv().GITHUB_WEBHOOK_SECRET;
  if (!secret) return NextResponse.json({ error: "Webhooks are not configured" }, { status: 503 });

  const raw = await readCapped(req, MAX_BODY_BYTES); // the signature covers the exact raw bytes
  if (!raw) return NextResponse.json({ error: "Payload too large" }, { status: 413 });
  if (!verifyWebhookSignature(raw, req.headers.get("x-hub-signature-256"), secret))
    return NextResponse.json({ error: "Invalid signature" }, { status: 401 });

  const deliveryId = req.headers.get("x-github-delivery") ?? "";
  const event = req.headers.get("x-github-event") ?? "";
  if (!DELIVERY_ID.test(deliveryId) || !/^[a-z_]{1,64}$/.test(event)) return NextResponse.json({ error: "Missing delivery headers" }, { status: 400 });
  if (event === "ping") return NextResponse.json({ ok: true });

  let json: unknown;
  try {
    json = JSON.parse(raw.toString("utf8"));
  } catch {
    return NextResponse.json({ error: "Invalid JSON" }, { status: 400 });
  }
  const payload = webhookPayloadSchema.safeParse(json);
  if (!payload.success) return NextResponse.json({ error: "Unexpected payload" }, { status: 400 });

  try {
    const outcome = await handleWebhook(deliveryId, event, payload.data);
    return NextResponse.json({ ok: true, outcome }, { status: 202 });
  } catch {
    // Non-2xx lets the delivery be redelivered (GitHub does not retry automatically; polling covers gaps).
    return NextResponse.json({ error: "Delivery could not be processed" }, { status: 500 });
  }
}
