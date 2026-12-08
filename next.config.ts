import type { NextConfig } from "next";

const isDev = process.env.NODE_ENV !== "production";

// ADR-029. Inline scripts are Next's bootstrap and next-themes' no-flash script; React needs eval only in dev.
// Images: GitHub avatars only (the Markdown renderer drops images from untrusted PR content).
// No upgrade-insecure-requests: self-hosted instances may be served over plain HTTP on a private network.
const csp = [
  "default-src 'self'",
  `script-src 'self' 'unsafe-inline'${isDev ? " 'unsafe-eval'" : ""}`,
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: https://avatars.githubusercontent.com",
  "font-src 'self'",
  `connect-src 'self'${isDev ? " ws:" : ""}`,
  "object-src 'none'",
  "base-uri 'self'",
  "frame-ancestors 'none'",
  // Sign-in posts to /api/auth, which redirects to GitHub's OAuth page.
  "form-action 'self' https://github.com",
].join("; ");

const securityHeaders = [
  { key: "Content-Security-Policy", value: csp },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "X-Frame-Options", value: "DENY" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=(), payment=()" },
  { key: "Cross-Origin-Opener-Policy", value: "same-origin" },
  // Nothing cross-origin loads our resources (OAuth callbacks are navigations, webhooks are server-to-server).
  { key: "Cross-Origin-Resource-Policy", value: "same-origin" },
  // Browsers ignore HSTS on plain HTTP, so this only takes effect behind TLS. No includeSubDomains: self-hosters may
  // share a parent domain with unrelated HTTP services.
  ...(isDev ? [] : [{ key: "Strict-Transport-Security", value: "max-age=63072000" }]),
];

const nextConfig: NextConfig = {
  output: "standalone",
  poweredByHeader: false,
  async headers() {
    return [{ source: "/:path*", headers: securityHeaders }];
  },
};

export default nextConfig;
