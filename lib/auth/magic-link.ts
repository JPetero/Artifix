import "server-only"

import { AsyncLocalStorage } from "node:async_hooks"

import { getEnv } from "@/lib/env"
import { sendMagicLink } from "@/lib/email"
import {
  canonicalMailbox,
  clientIp,
  consumeRateLimit,
  MAGIC_LINK_RATE_LIMITS,
} from "@/lib/rate-limit"

import type { SignInErrorCode } from "./constants"
import { isDisposableEmail } from "./disposable-domains"

/**
 * Magic-link sending with the brief §5 abuse controls:
 *
 * 1. disposable domains are refused (optional list, disposable-domains.ts);
 * 2. the 18+ / Terms / Privacy consent must be in the request (decision 13.18);
 * 3. 20 requests per IP and 5 per mailbox per hour (decision 8.6). The IP is
 *    counted first, so a source over its limit cannot use up anyone else's
 *    mailbox quota; the mailbox key ignores `+tags` and Gmail dots.
 *
 * Our sign-in action runs the checks first, so it can answer with a plain
 * message, then calls Auth.js inside `withCheckedPolicy`. Any other request
 * (a direct `POST /api/auth/signin/resend`) is checked in Auth.js's
 * `callbacks.signIn` (`authorizeVerificationRequest`), before Auth.js creates
 * or stores a verification token. A refused one gets the same redirect as a
 * sent link, so the response reveals nothing about the address, and nothing
 * is sent or written.
 */

export type MagicLinkRefusalCode = Exclude<
  SignInErrorCode,
  "invalid_email" | "unavailable"
>

/** A refused magic-link request; `code` picks the message to show. */
export class MagicLinkRefusal extends Error {
  readonly code: MagicLinkRefusalCode
  constructor(code: MagicLinkRefusalCode) {
    super(`Magic link refused: ${code}`)
    this.name = "MagicLinkRefusal"
    this.code = code
  }
}

/** Values the sign-in form posts as the consent field. */
const CONSENT_VALUES = new Set(["1", "true", "on", "yes"])

export function hasConsent(value: unknown): boolean {
  return typeof value === "string" && CONSENT_VALUES.has(value.toLowerCase())
}

/** The posted form fields of a route request (form-encoded or JSON). */
async function requestFields(
  request: Request | undefined
): Promise<Record<string, unknown>> {
  if (!request) return {}
  try {
    const type = request.headers.get("content-type") ?? ""
    if (type.includes("application/json")) {
      const body: unknown = await request.clone().json()
      return body && typeof body === "object"
        ? (body as Record<string, unknown>)
        : {}
    }
    const form = await request.clone().formData()
    const fields: Record<string, unknown> = {}
    form.forEach((value, key) => {
      if (typeof value === "string") fields[key] = value
    })
    return fields
  } catch {
    return {}
  }
}

/**
 * Runs the abuse checks for `email` (already normalised) and throws
 * `MagicLinkRefusal` on the first failure. Rate limits count only requests
 * that pass the cheaper checks, and the mailbox only when the IP passed.
 */
export async function enforceMagicLinkPolicy(input: {
  email: string
  headers: Headers
  consent: unknown
  now?: Date
}): Promise<void> {
  if (isDisposableEmail(input.email))
    throw new MagicLinkRefusal("disposable_email")
  if (!hasConsent(input.consent)) throw new MagicLinkRefusal("consent_required")

  const ip = clientIp(input.headers)
  if (ip) {
    const byIp = await consumeRateLimit(MAGIC_LINK_RATE_LIMITS.ip, ip, {
      now: input.now,
    })
    if (!byIp.allowed) throw new MagicLinkRefusal("rate_limited")
  }
  const byEmail = await consumeRateLimit(
    MAGIC_LINK_RATE_LIMITS.email,
    canonicalMailbox(input.email),
    { now: input.now }
  )
  if (!byEmail.allowed) throw new MagicLinkRefusal("rate_limited")
}

/**
 * The link with its origin (and its callbackUrl's origin) pinned to AUTH_URL,
 * so a forged Host header can never point a sign-in link at another site.
 */
export function pinLinkOrigin(link: string, authUrl: string): string {
  const base = new URL(authUrl)
  const url = new URL(link)
  url.protocol = base.protocol
  url.host = base.host
  const callback = url.searchParams.get("callbackUrl")
  if (callback) {
    try {
      const target = new URL(callback, base)
      url.searchParams.set(
        "callbackUrl",
        `${base.origin}${target.pathname}${target.search}${target.hash}`
      )
    } catch {
      url.searchParams.set("callbackUrl", base.origin)
    }
  }
  return url.toString()
}

/** Marks an Auth.js sign-in whose policy checks already ran (our action). */
const checkedRequests = new AsyncLocalStorage<{ email: string }>()

/** Runs `fn` (the Auth.js signIn call) after `email` passed the checks. */
export function withCheckedPolicy<T>(email: string, fn: () => Promise<T>) {
  return checkedRequests.run({ email }, fn)
}

/** The incoming route request, for the checks in `callbacks.signIn`. */
const routeRequests = new AsyncLocalStorage<Request>()

/**
 * Runs the Auth.js route handler with `request` (an unread clone) available
 * to `authorizeVerificationRequest` (auth.ts wraps `handlers.POST`).
 */
export function withRouteRequest<T>(request: Request, fn: () => Promise<T>) {
  return routeRequests.run(request, fn)
}

/**
 * Where a refused request is sent: Auth.js's own verify-request redirect
 * (`${basePath}/verify-request?provider=resend&type=email`), so a refusal
 * answers exactly like a sent link.
 */
export const REFUSED_SIGN_IN_REDIRECT =
  "/api/auth/verify-request?provider=resend&type=email"

/**
 * `callbacks.signIn` for an email verification request: true when the
 * request may get a link, else the verify-request redirect (Auth.js then
 * returns before it generates, stores or sends a token). A request our
 * action already checked passes; anything else is checked here, with the
 * route request's headers and consent field. Without a route request (and
 * not checked by our action) the consent is missing, so it is refused.
 */
export async function authorizeVerificationRequest(
  email: string
): Promise<true | string> {
  if (checkedRequests.getStore()?.email === email) return true
  const request = routeRequests.getStore()
  const fields = await requestFields(request)
  try {
    await enforceMagicLinkPolicy({
      email,
      headers: request?.headers ?? new Headers(),
      consent: fields.consent,
    })
    return true
  } catch (error) {
    if (error instanceof MagicLinkRefusal) return REFUSED_SIGN_IN_REDIRECT
    throw error
  }
}

type VerificationParams = {
  identifier: string
  url: string
  expires: Date
}

/**
 * The Resend provider's `sendVerificationRequest` (auth.ts). The policy has
 * already passed in `callbacks.signIn` when Auth.js gets here.
 */
export async function sendVerificationRequest(
  params: VerificationParams
): Promise<void> {
  const url = pinLinkOrigin(params.url, getEnv().AUTH_URL)
  await sendMagicLink({
    to: params.identifier,
    url,
    host: new URL(url).host,
    expires: params.expires,
  })
}
