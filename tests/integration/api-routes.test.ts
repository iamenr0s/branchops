import { createHmac } from "node:crypto";
import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { POST as sync } from "@/app/api/sync/route";
import { POST as webhook } from "@/app/api/webhooks/github/route";

const state = vi.hoisted(() => ({
  env: { GITHUB_WEBHOOK_SECRET: "s3cret" as string | undefined },
  ctx: { mode: "github", userId: "u1" } as { mode: string; userId?: string },
  handleWebhook: vi.fn(),
  invalidateUser: vi.fn(),
}));
vi.mock("@/lib/env", () => ({ getEnv: () => state.env }));
vi.mock("@/server/services/webhooks", () => ({ handleWebhook: state.handleWebhook }));
vi.mock("@/server/context", () => ({ getRequestContext: async () => state.ctx }));
vi.mock("@/server/cache", () => ({ invalidateUser: state.invalidateUser }));

beforeEach(() => {
  vi.clearAllMocks();
  state.env.GITHUB_WEBHOOK_SECRET = "s3cret";
  state.ctx = { mode: "github", userId: "u1" };
  state.handleWebhook.mockResolvedValue("refreshed");
});

const DELIVERY = "72d3162e-cc78-11e3-81ab-4c9367dc0958";
const sign = (body: string | Buffer, secret = "s3cret") => `sha256=${createHmac("sha256", secret).update(body).digest("hex")}`;
function delivery(body: string, headers: Record<string, string> = {}) {
  return new NextRequest("http://localhost/api/webhooks/github", {
    method: "POST",
    body,
    headers: { "x-hub-signature-256": sign(body), "x-github-delivery": DELIVERY, "x-github-event": "pull_request", ...headers },
  });
}
const PAYLOAD = JSON.stringify({ action: "opened", installation: { id: 9 }, repository: { full_name: "acme/web" }, sender: { id: 1 } });
const status = async (res: Response) => [res.status, ((await res.json()) as { error?: string }).error ?? "ok"];

describe("POST /api/webhooks/github", () => {
  it("passes a signed delivery to the webhook service", async () => {
    const res = await webhook(delivery(PAYLOAD));
    expect(res.status).toBe(202);
    expect(await res.json()).toEqual({ ok: true, outcome: "refreshed" });
    expect(state.handleWebhook).toHaveBeenCalledWith(DELIVERY, "pull_request", JSON.parse(PAYLOAD));
  });

  it("is disabled until a webhook secret is configured", async () => {
    state.env.GITHUB_WEBHOOK_SECRET = undefined;
    expect(await status(await webhook(delivery(PAYLOAD)))).toEqual([503, "Webhooks are not configured"]);
  });

  it.each([
    ["no signature", { "x-hub-signature-256": "" }],
    ["a signature made with another secret", { "x-hub-signature-256": sign(PAYLOAD, "other") }],
    ["a signature of different bytes", { "x-hub-signature-256": sign(`${PAYLOAD} `) }],
    ["a sha1 signature", { "x-hub-signature-256": `sha1=${createHmac("sha1", "s3cret").update(PAYLOAD).digest("hex")}` }],
  ])("refuses a delivery with %s", async (_what, headers) => {
    expect(await status(await webhook(delivery(PAYLOAD, headers)))).toEqual([401, "Invalid signature"]);
    expect(state.handleWebhook).not.toHaveBeenCalled();
  });

  it("refuses bodies over 5 MB, even without a Content-Length", async () => {
    const big = "x".repeat(5 * 1024 * 1024 + 1);
    expect(await status(await webhook(delivery(big, { "content-length": String(big.length) })))).toEqual([413, "Payload too large"]);
    // A declared length over the limit is refused before any of the body is read.
    expect(await status(await webhook(delivery(PAYLOAD, { "content-length": String(6 * 1024 * 1024) })))).toEqual([413, "Payload too large"]);

    const chunk = new Uint8Array(1024 * 1024);
    let sent = 0;
    const stream = new ReadableStream<Uint8Array>({
      pull(c) {
        if (sent++ < 8) c.enqueue(chunk);
        else c.close();
      },
    });
    const chunked = new NextRequest("http://localhost/api/webhooks/github", { method: "POST", body: stream, duplex: "half" } as ConstructorParameters<typeof NextRequest>[1]); // duplex is required for stream bodies but missing from the types
    expect(await status(await webhook(chunked))).toEqual([413, "Payload too large"]);
    expect(sent).toBeLessThan(9); // stopped reading once over the limit
  });

  it.each([
    ["a missing delivery id", { "x-github-delivery": "" }],
    ["a malformed delivery id", { "x-github-delivery": "../../etc" }],
    ["a malformed event name", { "x-github-event": "Pull-Request" }],
  ])("refuses %s", async (_what, headers) => {
    expect(await status(await webhook(delivery(PAYLOAD, headers)))).toEqual([400, "Missing delivery headers"]);
  });

  it("refuses a signed delivery that leaves out the delivery and event headers entirely", async () => {
    const bare = new NextRequest("http://localhost/api/webhooks/github", { method: "POST", body: PAYLOAD, headers: { "x-hub-signature-256": sign(PAYLOAD) } });
    expect(await status(await webhook(bare))).toEqual([400, "Missing delivery headers"]);
  });

  it("treats a request without a body as empty, so it fails as invalid JSON", async () => {
    const empty = new NextRequest("http://localhost/api/webhooks/github", {
      method: "POST",
      headers: { "x-hub-signature-256": sign(""), "x-github-delivery": DELIVERY, "x-github-event": "pull_request" },
    });
    expect(await status(await webhook(empty))).toEqual([400, "Invalid JSON"]);
    expect(state.handleWebhook).not.toHaveBeenCalled();
  });

  it("answers GitHub's ping without processing it", async () => {
    expect(await status(await webhook(delivery("{}", { "x-github-event": "ping" })))).toEqual([200, "ok"]);
    expect(state.handleWebhook).not.toHaveBeenCalled();
  });

  it("refuses signed bodies that are not the expected JSON", async () => {
    expect(await status(await webhook(delivery("{not json")))).toEqual([400, "Invalid JSON"]);
    expect(await status(await webhook(delivery(JSON.stringify({ repository: { full_name: 7 } }))))).toEqual([400, "Unexpected payload"]);
  });

  it("asks for redelivery when processing fails, without leaking the error", async () => {
    state.handleWebhook.mockRejectedValue(new Error("db password=hunter2"));
    const res = await webhook(delivery(PAYLOAD));
    expect(res.status).toBe(500);
    expect(await res.text()).not.toContain("hunter2");
  });
});

describe("POST /api/sync", () => {
  const refresh = (headers: Record<string, string>) => sync(new NextRequest("http://app.example/api/sync", { method: "POST", headers }));

  it("drops the signed-in user's cached data", async () => {
    expect(await status(await refresh({ origin: "https://app.example", host: "app.example" }))).toEqual([200, "ok"]);
    expect(state.invalidateUser).toHaveBeenCalledWith("u1");
  });

  it("matches the origin against the forwarded host behind a proxy", async () => {
    expect((await refresh({ origin: "https://dash.example", host: "app:3000", "x-forwarded-host": "dash.example" })).status).toBe(200);
  });

  it.each([
    ["no Origin", { host: "app.example" }],
    ["another site's Origin", { origin: "https://evil.example", host: "app.example" }],
    ["a sandboxed frame's null Origin", { origin: "null", host: "app.example" }],
  ])("refuses cross-site requests: %s", async (_what, headers) => {
    expect(await status(await refresh(headers))).toEqual([403, "Forbidden"]);
    expect(state.invalidateUser).not.toHaveBeenCalled();
  });

  it("requires sign-in, and has nothing to drop in demo mode", async () => {
    const same = { origin: "https://app.example", host: "app.example" };
    state.ctx = { mode: "anonymous" };
    expect(await status(await refresh(same))).toEqual([401, "Sign in required"]);
    state.ctx = { mode: "demo" };
    expect(await status(await refresh(same))).toEqual([200, "ok"]);
    expect(state.invalidateUser).not.toHaveBeenCalled();
  });
});
