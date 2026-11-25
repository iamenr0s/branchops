import "server-only";
import { isAllowedWebhookUrl } from "@/lib/validation/user-settings";
import type { WebhookKind } from "@/types/settings";

// Slack and Microsoft Teams incoming-webhook delivery. The URL is a secret (anyone holding it can post):
// it is stored encrypted, never logged, and never sent to the browser.

export interface WebhookMessage {
  title: string;
  url: string | null;
}

/** Slack mrkdwn: `&`, `<`, `>` are control characters and must be escaped in untrusted text. */
const slackEscape = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

export function slackPayload(m: WebhookMessage): Record<string, unknown> {
  const text = slackEscape(m.title);
  // `|` and `>` would end the link early; URLs are GitHub-issued, escaped anyway.
  return { text: m.url ? `${text} <${slackEscape(m.url).replace(/\|/g, "%7C")}|Open on GitHub>` : text };
}

/** Teams Workflows ("Post to a channel when a webhook request is received") take an Adaptive Card message. */
export function teamsPayload(m: WebhookMessage): Record<string, unknown> {
  // Brackets would let an untrusted PR title render as a Markdown link.
  const text = m.title.replace(/[[\]]/g, "");
  return {
    type: "message",
    attachments: [
      {
        contentType: "application/vnd.microsoft.card.adaptive",
        contentUrl: null,
        content: {
          $schema: "http://adaptivecards.io/schemas/adaptive-card.json",
          type: "AdaptiveCard",
          version: "1.4",
          body: [{ type: "TextBlock", text, wrap: true }],
          actions: m.url ? [{ type: "Action.OpenUrl", title: "Open on GitHub", url: m.url }] : [],
        },
      },
    ],
  };
}

export class WebhookDeliveryError extends Error {
  constructor(readonly code: string) {
    super(`Webhook delivery failed (${code})`);
    this.name = "WebhookDeliveryError";
  }
}

/** POSTs one message. Re-checks the host allowlist, refuses redirects and gives up after 5 s. */
export async function postWebhook(kind: WebhookKind, url: string, message: WebhookMessage): Promise<void> {
  if (!isAllowedWebhookUrl(kind, url)) throw new WebhookDeliveryError("URL_NOT_ALLOWED");
  let res: Response;
  try {
    res = await fetch(url, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(kind === "SLACK" ? slackPayload(message) : teamsPayload(message)),
      redirect: "error",
      signal: AbortSignal.timeout(5_000),
      cache: "no-store",
    });
  } catch {
    throw new WebhookDeliveryError("NETWORK");
  }
  if (!res.ok) throw new WebhookDeliveryError(`HTTP_${res.status}`);
}
