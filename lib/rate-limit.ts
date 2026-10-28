import "server-only"

import { createHash, createHmac } from "node:crypto"

import { getCollections } from "@/lib/db/collections"
import { getEnv } from "@/lib/env"

/**
 * Fixed-window rate limits on the `rate_limits` TTL collection (brief §5,
 * §10; no Redis). One document per key and window: the window start is part
 * of the key (decision 13.22), so a TTL monitor that lags `expiresAt` never
 * blocks the next window. Identifiers (emails, IPs) are hashed before they
 * become part of a key, so raw addresses are never stored.
 */

export type RateLimitRule = {
  /** Key prefix, e.g. "magic-link:email". */
  scope: string
  /** Requests allowed per window. */
  limit: number
  windowMs: number
}

export type RateLimitResult = {
  allowed: boolean
  /** Requests counted in this window, including this one. */
  count: number
  limit: number
  remaining: number
  /** When the window ends and the count starts again. */
  resetAt: Date
}

const MINUTE = 60 * 1000
const HOUR = 60 * MINUTE

/**
 * Magic-link requests (decision 8.6): 5 per mailbox (canonicalMailbox) and
 * 20 per IP per hour.
 */
export const MAGIC_LINK_RATE_LIMITS = {
  email: { scope: "magic-link:email", limit: 5, windowMs: HOUR },
  ip: { scope: "magic-link:ip", limit: 20, windowMs: HOUR },
} as const satisfies Record<string, RateLimitRule>

/**
 * Per-user limits on the shared platform key (brief §3, §10, decision 8.6),
 * keyed by user id:
 *
 * - submit: Higgsfield submits per minute;
 * - status: GET /api/generations/status polls per minute. It reads MongoDB
 *   only; the studio polls every 3–4 s (at most 20 a minute), so this leaves
 *   room for a few tabs, and over it the route answers 429 and the poller
 *   backs off;
 * - refresh: user-triggered re-checks that do ask Higgsfield;
 * - uploadMinute / uploadHour: upload tickets.
 */
export const USER_RATE_LIMITS = {
  submit: { scope: "generation:submit", limit: 10, windowMs: MINUTE },
  status: { scope: "generation:status", limit: 60, windowMs: MINUTE },
  refresh: { scope: "generation:refresh", limit: 10, windowMs: MINUTE },
  uploadMinute: { scope: "upload:minute", limit: 20, windowMs: MINUTE },
  uploadHour: { scope: "upload:hour", limit: 200, windowMs: HOUR },
  /** Lookup lists (decision 13.35): cached on the server, still bounded. */
  lookup: { scope: "lookup:user", limit: 60, windowMs: MINUTE },
} as const satisfies Record<string, RateLimitRule>

/**
 * Personal API keys and the MCP endpoint (decision 13.73):
 *
 * - mcpRequest: MCP requests per key and minute (every POST, keyed by the
 *   key id). A generate also counts against USER_RATE_LIMITS.submit, like
 *   the website's Generate;
 * - mcpAuthFailure: requests with a well-formed but unknown or revoked key,
 *   per client IP and minute;
 * - keyCreate / keyWrite: key creation per user and hour; revoke and cap
 *   changes per user and minute.
 */
export const API_KEY_RATE_LIMITS = {
  mcpRequest: { scope: "mcp:request", limit: 120, windowMs: MINUTE },
  mcpAuthFailure: { scope: "mcp:auth-failure", limit: 30, windowMs: MINUTE },
  keyCreate: { scope: "api-keys:create", limit: 10, windowMs: HOUR },
  keyWrite: { scope: "api-keys:write", limit: 30, windowMs: MINUTE },
} as const satisfies Record<string, RateLimitRule>

/** Mail providers that ignore dots in the local part. */
const DOTLESS_DOMAINS = new Set(["gmail.com", "googlemail.com"])

/**
 * The mailbox an address delivers to, for rate-limit keys only (we still send
 * to, and sign in, the exact address): lower-cased, without a `+tag`, and
 * for Gmail without dots and with googlemail.com folded into gmail.com. So
 * `V.ictim+1@Gmail.com` and `victim@googlemail.com` share one quota.
 */
export function canonicalMailbox(email: string): string {
  const value = email.trim().toLowerCase()
  const at = value.lastIndexOf("@")
  if (at <= 0) return value
  let local = value.slice(0, at)
  let domain = value.slice(at + 1)
  const plus = local.indexOf("+")
  if (plus > 0) local = local.slice(0, plus)
  if (DOTLESS_DOMAINS.has(domain)) {
    local = local.replaceAll(".", "")
    domain = "gmail.com"
  }
  return `${local}@${domain}`
}

const DUPLICATE_KEY = 11000

/**
 * A stable, non-reversible id for a key: HMAC-SHA256 keyed with AUTH_SECRET
 * when it is set (so a leaked collection cannot be dictionary-matched), else
 * plain SHA-256. Normalise (lower-case, trim) before hashing.
 */
export function hashIdentifier(value: string): string {
  const secret = getEnv().AUTH_SECRET
  const digest = secret
    ? createHmac("sha256", secret).update(value)
    : createHash("sha256").update(value)
  return digest.digest("hex").slice(0, 32)
}

/** The document key and window for `identifier` at `now`. */
export function rateLimitWindow(
  rule: RateLimitRule,
  identifier: string,
  now: Date = new Date()
): { key: string; windowStart: number; resetAt: Date } {
  const windowStart = Math.floor(now.getTime() / rule.windowMs) * rule.windowMs
  return {
    key: `${rule.scope}:${hashIdentifier(identifier)}:${windowStart}`,
    windowStart,
    resetAt: new Date(windowStart + rule.windowMs),
  }
}

/**
 * Counts one request against `rule` for `identifier` and says whether it is
 * within the limit. Atomic per key (an upserted `$inc`), so parallel requests
 * cannot all slip through.
 */
export async function consumeRateLimit(
  rule: RateLimitRule,
  identifier: string,
  options: { now?: Date } = {}
): Promise<RateLimitResult> {
  const { key, resetAt } = rateLimitWindow(rule, identifier, options.now)
  const { rateLimits } = await getCollections()
  const increment = () =>
    rateLimits.findOneAndUpdate(
      { key },
      { $inc: { count: 1 }, $setOnInsert: { expiresAt: resetAt } },
      { upsert: true, returnDocument: "after" }
    )
  let doc
  try {
    doc = await increment()
  } catch (error) {
    // Two first requests in a window can race on the unique key; the loser
    // retries as a plain increment.
    if ((error as { code?: unknown }).code !== DUPLICATE_KEY) throw error
    doc = await increment()
  }
  const count = doc?.count ?? 1
  return {
    allowed: count <= rule.limit,
    count,
    limit: rule.limit,
    remaining: Math.max(0, rule.limit - count),
    resetAt,
  }
}

/**
 * The client IP from proxy headers: the first `x-forwarded-for` hop, else
 * `x-real-ip`. Null when neither is present (then IP limits are skipped).
 * On Vercel both headers are set by the platform, not the client.
 */
export function clientIp(headers: Headers): string | null {
  const forwarded = headers.get("x-forwarded-for")?.split(",")[0]?.trim()
  const ip = forwarded || headers.get("x-real-ip")?.trim()
  if (!ip || ip.length > 64 || !/^[0-9a-fA-F:.[\]%a-zA-Z-]+$/.test(ip))
    return null
  return ip.toLowerCase()
}
