import path from "node:path";
import type { NextConfig } from "next";
import { serverEnv } from "./src/lib/env.ts";

const production = process.env.NODE_ENV === "production";

/**
 * Sent with every page. The CSP allows inline scripts and styles because Next's App Router
 * injects them without nonces here; everything else (scripts, data, frames) is same-origin only,
 * and no other site may frame the app. Dev mode also needs eval for fast refresh.
 */
const securityHeaders = [
  {
    key: "Content-Security-Policy",
    value: [
      "default-src 'self'",
      `script-src 'self' 'unsafe-inline'${production ? "" : " 'unsafe-eval'"}`,
      "style-src 'self' 'unsafe-inline'",
      "img-src 'self' data: blob:",
      "font-src 'self' data:",
      "connect-src 'self'",
      "object-src 'none'",
      "base-uri 'self'",
      "form-action 'self'",
      "frame-ancestors 'none'",
    ].join("; "),
  },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "X-Frame-Options", value: "DENY" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=()" },
  ...(production
    ? [{ key: "Strict-Transport-Security", value: "max-age=31536000; includeSubDomains" }]
    : []),
];

const config: NextConfig = {
  reactStrictMode: true,
  poweredByHeader: false,
  headers: () => Promise.resolve([{ source: "/:path*", headers: securityHeaders }]),
  // Self-hosted: `next build` emits a minimal server (.next/standalone), run by systemd on the VPS.
  // Tracing starts at the workspace root so @docchat/shared is included. Builds run from web/.
  output: "standalone",
  outputFileTracingRoot: path.resolve(process.cwd(), ".."),
  // Don't let Next write agent instruction files into the repo.
  agentRules: false,
  // @docchat/shared ships raw TypeScript (the API runs it directly), so Next compiles it.
  transpilePackages: ["@docchat/shared"],
  // The browser only talks to this origin. `/api/*` is forwarded to the API, which makes the
  // session cookie first-party. The API sends `no-transform` on its SSE stream, so Next's
  // gzip layer leaves it alone.
  rewrites: () =>
    Promise.resolve([{ source: "/api/:path*", destination: `${serverEnv.API_URL}/api/:path*` }]),
  experimental: {
    agentUpgrade: false,
    // Questions can take a while on a cold model; the default proxy timeout is 30 s.
    proxyTimeout: 120_000,
  },
};

export default config;
