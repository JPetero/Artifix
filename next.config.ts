import type { NextConfig } from "next"

import { syncModels, watchModels } from "./scripts/sync-models.mjs"

// Keep the model barrel + registry items in sync with generation/catalog/models/*.
syncModels()
if (process.env.NODE_ENV === "development") watchModels()

// Brief §10 headers for every response. The Content-Security-Policy itself
// needs a per-request nonce, so proxy.ts sets it (lib/security/csp.ts);
// X-Frame-Options repeats its frame-ancestors for old browsers.
const SECURITY_HEADERS = [
  { key: "X-Frame-Options", value: "DENY" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "X-Content-Type-Options", value: "nosniff" },
  {
    key: "Permissions-Policy",
    value: "camera=(), microphone=(), geolocation=(), payment=(), usb=()",
  },
  ...(process.env.NODE_ENV === "production"
    ? [
        {
          key: "Strict-Transport-Security",
          value: "max-age=63072000; includeSubDomains",
        },
      ]
    : []),
]

const nextConfig: NextConfig = {
  agentRules: false,
  // Local tooling only: lets parallel dev servers (one per agent or port) use
  // separate build folders such as .next-3130. Unset everywhere else.
  distDir: process.env.NEXT_DIST_DIR || ".next",
  // Local dev data (MongoDB files, dev mail, local GPU outputs) never ships
  // and must not be traced; a running dev mongod keeps its files locked.
  outputFileTracingExcludes: { "*": [".data/**", "_reference/**", "docs/**"] },
  // Decision 8.4: no prompts, media URLs or tokens in logs. The dev server
  // otherwise prints server-action arguments (prompts) and request URLs
  // (the webhook URL's token, signed media upload URLs).
  logging: {
    serverFunctions: false,
    incomingRequests: {
      ignore: [/^\/api\/webhooks\//, /^\/media\//, /^\/api\/upload/],
    },
  },
  async headers() {
    return [{ source: "/:path*", headers: SECURITY_HEADERS }]
  },
  // Decision 6.16: the old library names land on the asset library.
  async redirects() {
    return [
      { source: "/library", destination: "/assets", permanent: true },
      { source: "/history", destination: "/assets", permanent: true },
    ]
  },
  // Browsers ask for /favicon.ico on their own; the app's icon is app/icon.svg.
  async rewrites() {
    return [{ source: "/favicon.ico", destination: "/icon.svg" }]
  },
}

export default nextConfig
