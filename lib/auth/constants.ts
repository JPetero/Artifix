/**
 * Auth constants shared by the server (auth.ts, lib/email) and client
 * components. Nothing secret lives here.
 */

/** How long a magic link stays valid (the Resend provider's `maxAge`). */
export const MAGIC_LINK_MAX_AGE_SECONDS = 24 * 60 * 60

/** "24 hours", for the email and the check-email screen. */
export function magicLinkLifetimeLabel(
  seconds: number = MAGIC_LINK_MAX_AGE_SECONDS
): string {
  const hours = Math.round(seconds / 3600)
  if (hours >= 1) return `${hours} hour${hours === 1 ? "" : "s"}`
  const minutes = Math.max(1, Math.round(seconds / 60))
  return `${minutes} minute${minutes === 1 ? "" : "s"}`
}

/** Database sessions last 30 days and refresh once a day (Auth.js defaults, kept explicit). */
export const SESSION_MAX_AGE_SECONDS = 30 * 24 * 60 * 60
export const SESSION_UPDATE_AGE_SECONDS = 24 * 60 * 60

/** Auth.js session cookie names (http and https), for proxy.ts's presence check. */
export const SESSION_COOKIE_NAMES = [
  "authjs.session-token",
  "__Secure-authjs.session-token",
] as const

/** Codes the sign-in form can show (lib/auth/actions.ts → components/auth). */
export const SIGN_IN_ERROR_CODES = [
  "invalid_email",
  "consent_required",
  "disposable_email",
  "rate_limited",
  "unavailable",
] as const

export type SignInErrorCode = (typeof SIGN_IN_ERROR_CODES)[number]

/** "Continue with Google" carries the sign-in consent in this cookie (13.48). */
export const GOOGLE_CONSENT_COOKIE = "artifix-signin-consent"
export const GOOGLE_CONSENT_MAX_AGE_SECONDS = 10 * 60

/**
 * Which sign-in methods the forms show (decision 13.48), public build-time
 * flags: NEXT_PUBLIC_AUTH_GOOGLE=1 adds "Continue with Google";
 * NEXT_PUBLIC_AUTH_EMAIL=0 hides the magic-link form (no email domain yet).
 */
export const GOOGLE_SIGN_IN_ENABLED =
  process.env.NEXT_PUBLIC_AUTH_GOOGLE === "1"
export const EMAIL_SIGN_IN_ENABLED = process.env.NEXT_PUBLIC_AUTH_EMAIL !== "0"

export const SIGN_IN_ERROR_MESSAGES: Record<SignInErrorCode, string> = {
  invalid_email: "Enter a valid email address.",
  consent_required:
    "Confirm that you are 18 or older and accept the Terms and Privacy Policy.",
  disposable_email:
    "Disposable email addresses can't be used. Use your regular email.",
  rate_limited:
    "Too many sign-in links were requested. Wait a while, then try again.",
  unavailable: "We couldn't send the sign-in link. Try again in a minute.",
}

/** Where a signed-in user lands when no callbackUrl is given. */
export const DEFAULT_CALLBACK_PATH = "/"

/**
 * A same-origin path for `callbackUrl`, or the default. Absolute URLs,
 * protocol-relative `//host` and backslash tricks are refused, so the login
 * page can never redirect off-site.
 */
export function safeCallbackPath(value: unknown): string {
  if (typeof value !== "string") return DEFAULT_CALLBACK_PATH
  const trimmed = value.trim()
  if (
    !trimmed.startsWith("/") ||
    trimmed.startsWith("//") ||
    trimmed.includes("\\") ||
    /[\u0000-\u001f]/.test(trimmed) ||
    trimmed.length > 2048
  )
    return DEFAULT_CALLBACK_PATH
  // The login screens are never a destination.
  if (/^\/login(?:[/?#]|$)/.test(trimmed)) return DEFAULT_CALLBACK_PATH
  return trimmed
}

/** Request header proxy.ts sets to the path and query (decision 13.37). */
export const PATH_HEADER = "x-artifix-path"

/** Where a session waiting for its authenticator code is kept (decision 13.37). */
export const TWO_FACTOR_PATH = "/login/2fa"
