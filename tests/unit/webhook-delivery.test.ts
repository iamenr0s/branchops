import { afterEach, describe, expect, it, vi } from "vitest";
import { postWebhook, slackPayload, teamsPayload, WebhookDeliveryError } from "@/lib/notifications/deliver";
import { isAllowedWebhookUrl, webhookInputSchema } from "@/lib/validation/user-settings";

const SLACK = "https://hooks.slack.com/services/T/B/x";

describe("isAllowedWebhookUrl", () => {
  it.each([
    ["SLACK", SLACK],
    ["SLACK", "https://hooks.slack.com:443/services/T/B/x"],
    ["TEAMS", "https://x.webhook.office.com/webhookb2/abc"],
    ["TEAMS", "https://prod-1.westus.logic.azure.com:443/workflows/abc/triggers/manual/paths/invoke"],
    ["TEAMS", "https://foo.environment.api.powerplatform.com/powerautomate/abc"],
  ] as const)("accepts %s %s", (kind, url) => {
    expect(isAllowedWebhookUrl(kind, url)).toBe(true);
    expect(webhookInputSchema.safeParse({ kind, url }).success).toBe(true);
  });

  it.each([
    ["SLACK", "http://hooks.slack.com/services/T/B/x"],
    ["SLACK", "https://hooks.slack.com.evil.com/services/T/B/x"],
    ["SLACK", "https://evil.com/hooks.slack.com"],
    ["SLACK", "https://169.254.169.254/latest/meta-data"],
    ["SLACK", "https://localhost/services"],
    ["SLACK", "https://user:pass@hooks.slack.com/services/T/B/x"],
    ["SLACK", "https://hooks.slack.com@evil.com/services"],
    ["SLACK", "https://hooks.slack.com:8443/services/T/B/x"],
    ["TEAMS", SLACK],
    ["SLACK", "https://x.webhook.office.com/webhookb2/abc"],
    ["TEAMS", "https://webhook.office.com.evil.com/x"],
    ["SLACK", "not a url"],
    ["SLACK", ""],
    ["SLACK", "javascript:alert(1)"],
  ] as const)("rejects %s %s", (kind, url) => {
    expect(isAllowedWebhookUrl(kind, url)).toBe(false);
    expect(webhookInputSchema.safeParse({ kind, url }).success).toBe(false);
  });

  it("schema rejects unknown kinds", () => {
    expect(webhookInputSchema.safeParse({ kind: "DISCORD", url: SLACK }).success).toBe(false);
  });
});

describe("payloads", () => {
  it("slack escapes & < > in titles", () => {
    expect(slackPayload({ title: "a & <b> c", url: null })).toEqual({ text: "a &amp; &lt;b&gt; c" });
    expect(slackPayload({ title: "<https://evil|x>", url: "https://github.com/a/b/pull/1" })).toEqual({
      text: "&lt;https://evil|x&gt; <https://github.com/a/b/pull/1|Open on GitHub>",
    });
  });

  it("teams strips brackets and only adds Action.OpenUrl with a url", () => {
    const card = (p: Record<string, unknown>) => (p.attachments as Array<{ content: { body: Array<{ text: string }>; actions: unknown[] } }>)[0]!.content;
    const withUrl = card(teamsPayload({ title: "[click](https://evil)", url: "https://github.com/a/b/pull/1" }));
    expect(withUrl.body[0]!.text).toBe("click(https://evil)");
    expect(withUrl.actions).toEqual([{ type: "Action.OpenUrl", title: "Open on GitHub", url: "https://github.com/a/b/pull/1" }]);
    expect(card(teamsPayload({ title: "t", url: null })).actions).toEqual([]);
  });
});

describe("postWebhook", () => {
  afterEach(() => vi.unstubAllGlobals());
  const msg = { title: "t", url: null };

  it("refuses a disallowed URL without calling fetch", async () => {
    const fetch = vi.fn();
    vi.stubGlobal("fetch", fetch);
    await expect(postWebhook("SLACK", "https://169.254.169.254/", msg)).rejects.toMatchObject({ code: "URL_NOT_ALLOWED" });
    expect(fetch).not.toHaveBeenCalled();
  });

  it("POSTs JSON with redirect: error", async () => {
    const fetch = vi.fn(async () => new Response("ok", { status: 200 }));
    vi.stubGlobal("fetch", fetch);
    await postWebhook("SLACK", SLACK, msg);
    expect(fetch).toHaveBeenCalledWith(SLACK, expect.objectContaining({ method: "POST", redirect: "error", body: JSON.stringify({ text: "t" }) }));
  });

  it("POSTs a Teams card to a Teams webhook", async () => {
    const TEAMS = "https://x.webhook.office.com/webhookb2/abc";
    const fetch = vi.fn(async () => new Response("1", { status: 200 }));
    vi.stubGlobal("fetch", fetch);
    await postWebhook("TEAMS", TEAMS, msg);
    expect(fetch).toHaveBeenCalledWith(TEAMS, expect.objectContaining({ method: "POST", redirect: "error", body: JSON.stringify(teamsPayload(msg)) }));
  });

  it("maps non-2xx to HTTP_<status> and network errors to NETWORK", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response("no", { status: 404 })));
    const err = await postWebhook("SLACK", SLACK, msg).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(WebhookDeliveryError);
    expect(err).toMatchObject({ code: "HTTP_404" });
    vi.stubGlobal("fetch", vi.fn(async () => Promise.reject(new TypeError("redirect"))));
    await expect(postWebhook("SLACK", SLACK, msg)).rejects.toMatchObject({ code: "NETWORK" });
  });
});
