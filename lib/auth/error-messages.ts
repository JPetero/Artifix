/**
 * Plain-language messages for Auth.js error codes (the `?error=` parameter on
 * /login and /login/error). Unknown codes get the generic message; the code
 * itself is never echoed.
 */
const MESSAGES: Record<string, string> = {
  Verification:
    "This sign-in link has expired or was already used. Request a new one.",
  AccessDenied: "This account can't sign in. Contact support if that's wrong.",
  Configuration:
    "Sign-in is temporarily unavailable. Try again in a few minutes.",
  MissingCSRF: "Your sign-in form expired. Reload the page and try again.",
  EmailSignin: "We couldn't send the sign-in email. Try again in a minute.",
  EmailSignInError:
    "We couldn't send the sign-in email. Try again in a minute.",
}

const DEFAULT_MESSAGE = "Something went wrong while signing in. Try again."

export function authErrorMessage(code: string | null | undefined): string {
  if (!code || !Object.hasOwn(MESSAGES, code)) return DEFAULT_MESSAGE
  return MESSAGES[code] ?? DEFAULT_MESSAGE
}

/** True for codes where requesting a new link is the fix. */
export function isExpiredLinkError(code: string | null | undefined): boolean {
  return code === "Verification"
}
