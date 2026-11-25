import { describe, expect, it } from "vitest";
import { verifyWebhookSignature, webhookPayloadSchema } from "@/lib/github/webhooks";

// Test vector from GitHub's "Validating webhook deliveries" docs.
const secret = "It's a Secret to Everybody";
const body = "Hello, World!";
const sig = "sha256=757107ea0eb2509fc211221cce984b8a37570b6d7586c22c46f4379c8b043e17";

describe("verifyWebhookSignature", () => {
  it("accepts GitHub's documented vector", () => {
    expect(verifyWebhookSignature(body, sig, secret)).toBe(true);
  });

  it("rejects a wrong secret, tampered body or missing header", () => {
    expect(verifyWebhookSignature(body, sig, "wrong")).toBe(false);
    expect(verifyWebhookSignature("Hello, World?", sig, secret)).toBe(false);
    expect(verifyWebhookSignature(body, null, secret)).toBe(false);
    expect(verifyWebhookSignature(body, "", secret)).toBe(false);
  });

  it("rejects a sha1= prefix and a different-length signature", () => {
    expect(verifyWebhookSignature(body, sig.replace("sha256=", "sha1="), secret)).toBe(false);
    expect(verifyWebhookSignature(body, sig.slice(0, -2), secret)).toBe(false);
    expect(verifyWebhookSignature(body, `${sig}00`, secret)).toBe(false);
  });
});

describe("webhookPayloadSchema", () => {
  it("accepts extra fields and keeps only the known ones", () => {
    const r = webhookPayloadSchema.safeParse({ action: "opened", installation: { id: 7 }, repository: { full_name: "acme/web", private: true }, sender: { login: "x" } });
    expect(r.success).toBe(true);
    expect(r.data).toEqual({ action: "opened", installation: { id: 7 }, repository: { full_name: "acme/web" } });
  });

  it("rejects a non-numeric installation id", () => {
    expect(webhookPayloadSchema.safeParse({ installation: { id: "7" } }).success).toBe(false);
  });
});

describe("webhookPayloadSchema sender", () => {
  it("keeps a numeric sender id for authorization revocation", () => {
    const r = webhookPayloadSchema.parse({ action: "revoked", sender: { id: 42, login: "octo" } });
    expect(r.sender).toEqual({ id: 42 });
  });
});
