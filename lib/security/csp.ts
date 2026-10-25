/**
 * The Content-Security-Policy (brief §10, decision 13.35). Pure and free of
 * `server-only`, so proxy.ts and the tests can both import it; the inputs
 * are read from process.env by `cspFromEnv`, which boot validation already
 * checked (lib/env-schema.ts).
 *
 * - Scripts: a per-request nonce plus 'strict-dynamic'. Next.js puts the
 *   nonce on its own scripts when it finds it in the request's CSP header
 *   (proxy.ts sets it). The app has no inline scripts of its own. The one
 *   third-party script is Paddle.js (decision 13.39), injected by our own
 *   nonce'd code on checkout, so 'strict-dynamic' trusts it.
 * - Paddle (when NEXT_PUBLIC_PADDLE_CLIENT_TOKEN is set): its CDN for the
 *   script, styles and images, the checkout frame (buy.paddle.com) and the
 *   hosts Paddle.js calls (create-checkout, api, and Retain's
 *   public.profitwell.com on production); the sandbox-* hosts in sandbox.
 *   Paddle documents only the CDN; the rest are the hosts Paddle.js v2
 *   names in its source.
 * - Styles: 'unsafe-inline', because server-rendered `style` attributes
 *   (React style props) need it. Fonts are self-hosted by next/font.
 * - Media (img, media, and connect for downloads): our own origin, the R2
 *   public origin, and CSP_MEDIA_HOSTS. Higgsfield's CDN hosts are not
 *   documented, yet the browser shows them in two places (an output whose
 *   copy to R2 is still pending, and the lookup previews of style lists),
 *   so while CSP_MEDIA_HOSTS is unset, any https host may serve media
 *   (never scripts). Set CSP_MEDIA_HOSTS once a real key shows the hosts.
 * - Uploads: the browser PUTs to the R2 S3 endpoint
 *   (https://{R2_ACCOUNT_ID}.r2.cloudflarestorage.com).
 * - frame-ancestors 'none', object-src 'none', base-uri 'self', and
 *   form-action limited to us.
 * - Development adds 'unsafe-eval' (React's dev tooling), the HMR socket
 *   and loopback http (the local mocks' media).
 */

export type CspOptions = {
  nonce: string
  development: boolean
  /** R2_PUBLIC_BASE_URL. */
  r2PublicBaseUrl?: string
  /** R2_ACCOUNT_ID: the upload endpoint's host. */
  r2AccountId?: string
  /** R2_ENDPOINT: an S3-compatible upload endpoint (Backblaze B2, …). */
  r2Endpoint?: string
  /** CSP_MEDIA_HOSTS: extra media origins; empty = any https host. */
  mediaHosts?: readonly string[]
  /** PADDLE_ENV when Paddle checkout is on (a client token is set). */
  paddle?: "sandbox" | "production"
}

/** The Paddle.js v2 hosts per environment. */
export const PADDLE_CSP_HOSTS = {
  production: {
    assets: ["https://cdn.paddle.com"],
    frames: ["https://buy.paddle.com"],
    connect: [
      "https://create-checkout.paddle.com",
      "https://api.paddle.com",
      "https://public.profitwell.com",
    ],
    scripts: ["https://public.profitwell.com"],
  },
  sandbox: {
    assets: ["https://cdn.paddle.com", "https://sandbox-cdn.paddle.com"],
    frames: ["https://sandbox-buy.paddle.com"],
    connect: [
      "https://sandbox-create-checkout.paddle.com",
      "https://sandbox-api.paddle.com",
    ],
    scripts: [],
  },
} as const

/** The scheme and host of `value`, or null when it is not an http(s) URL. */
export function originOf(value: string | undefined): string | null {
  if (!value) return null
  try {
    const url = new URL(value)
    return url.protocol === "https:" || url.protocol === "http:"
      ? url.origin
      : null
  } catch {
    return null
  }
}

/** Comma-separated origins (CSP_MEDIA_HOSTS); anything else is dropped. */
export function parseMediaHosts(value: string | undefined): string[] {
  if (!value) return []
  return [
    ...new Set(
      value
        .split(",")
        .map((part) => originOf(part.trim()))
        .filter((origin): origin is string => Boolean(origin))
    ),
  ]
}

const R2_ACCOUNT = /^[0-9a-z]{1,64}$/i

export function buildCsp(options: CspOptions): string {
  const dev = options.development
  const r2Public = originOf(options.r2PublicBaseUrl)
  // R2_ENDPOINT (any S3-compatible store, decision 13.48) wins over the R2 host.
  const r2Upload =
    originOf(options.r2Endpoint) ??
    (options.r2AccountId && R2_ACCOUNT.test(options.r2AccountId)
      ? `https://${options.r2AccountId.toLowerCase()}.r2.cloudflarestorage.com`
      : null)
  const extra = options.mediaHosts ?? []
  const paddle = options.paddle ? PADDLE_CSP_HOSTS[options.paddle] : null
  const paddleAssets = paddle ? paddle.assets : []
  const media = [
    "'self'",
    ...(r2Public ? [r2Public] : []),
    ...(extra.length > 0 ? extra : ["https:"]),
    ...(dev ? ["http://localhost:*", "http://127.0.0.1:*"] : []),
  ]
  const directives: [string, string[]][] = [
    ["default-src", ["'self'"]],
    [
      "script-src",
      [
        "'self'",
        `'nonce-${options.nonce}'`,
        "'strict-dynamic'",
        ...(dev ? ["'unsafe-eval'"] : []),
        // Ignored where 'strict-dynamic' is supported; older browsers need them.
        ...paddleAssets,
        ...(paddle ? paddle.scripts : []),
      ],
    ],
    ["style-src", ["'self'", "'unsafe-inline'", ...paddleAssets]],
    ["img-src", [...media, ...paddleAssets, "data:", "blob:"]],
    ["media-src", [...media, "blob:"]],
    ["font-src", ["'self'", "data:"]],
    [
      "connect-src",
      [
        "'self'",
        ...(r2Upload ? [r2Upload] : []),
        ...(r2Public ? [r2Public] : []),
        ...extra,
        ...paddleAssets,
        ...(paddle ? paddle.connect : []),
        ...(dev ? ["ws:", "http://localhost:*", "http://127.0.0.1:*"] : []),
      ],
    ],
    ["worker-src", ["'self'", "blob:"]],
    ["frame-src", paddle ? [...paddle.frames] : ["'none'"]],
    ["object-src", ["'none'"]],
    ["base-uri", ["'self'"]],
    ["form-action", ["'self'"]],
    ["frame-ancestors", ["'none'"]],
    ["manifest-src", ["'self'"]],
  ]
  const policy = directives.map(([name, values]) =>
    [name, ...new Set(values)].join(" ")
  )
  if (!dev) policy.push("upgrade-insecure-requests")
  return policy.join("; ")
}

/** buildCsp with the deployment's env (process.env, validated at boot). */
export function cspFromEnv(nonce: string): string {
  return buildCsp({
    nonce,
    development: process.env.NODE_ENV !== "production",
    r2PublicBaseUrl: process.env.R2_PUBLIC_BASE_URL?.trim() || undefined,
    r2AccountId: process.env.R2_ACCOUNT_ID?.trim() || undefined,
    r2Endpoint: process.env.R2_ENDPOINT?.trim() || undefined,
    mediaHosts: parseMediaHosts(process.env.CSP_MEDIA_HOSTS),
    paddle: process.env.NEXT_PUBLIC_PADDLE_CLIENT_TOKEN?.trim()
      ? process.env.PADDLE_ENV?.trim() === "production"
        ? "production"
        : "sandbox"
      : undefined,
  })
}

/** A fresh base64 nonce (128 bits), from Web Crypto (works in every runtime). */
export function createNonce(): string {
  const bytes = new Uint8Array(16)
  crypto.getRandomValues(bytes)
  let binary = ""
  for (const byte of bytes) binary += String.fromCharCode(byte)
  return btoa(binary)
}
