"use server"

import { cookies, headers } from "next/headers"
import { z } from "zod"

import { signIn, signOut } from "@/auth"
import { isGoogleSignInConfigured } from "@/lib/env"

import {
  GOOGLE_CONSENT_COOKIE,
  GOOGLE_CONSENT_MAX_AGE_SECONDS,
  safeCallbackPath,
  SIGN_IN_ERROR_MESSAGES,
  type SignInErrorCode,
} from "./constants"
import { isAuthAvailable } from "./current-user"
import {
  enforceMagicLinkPolicy,
  MagicLinkRefusal,
  withCheckedPolicy,
} from "./magic-link"

/**
 * Sign-in server actions for the auth modal and `/login` (brief §5). The
 * abuse checks (lib/auth/magic-link.ts) run here first so a refusal becomes
 * a plain message; a direct POST to /api/auth/signin/resend gets the same
 * checks inside sendVerificationRequest. Results are values, never thrown.
 */

export type RequestMagicLinkInput = {
  email: string
  /** The 18+ / Terms / Privacy consent (decision 13.18). */
  consent: boolean
  /** Same-origin path to return to after sign-in. */
  callbackUrl?: string
}

export type RequestMagicLinkResult =
  | { ok: true; email: string }
  | { ok: false; code: SignInErrorCode; error: string }

const emailSchema = z
  .string()
  .trim()
  .max(254)
  .transform((value) => value.normalize("NFKC").toLowerCase())
  .pipe(z.email())

function failure(code: SignInErrorCode): RequestMagicLinkResult {
  return { ok: false, code, error: SIGN_IN_ERROR_MESSAGES[code] }
}

/** True when Auth.js answered with its error page instead of verify-request. */
function isErrorRedirect(location: string): boolean {
  try {
    const url = new URL(location, "http://localhost")
    return (
      url.pathname.startsWith("/login/error") || url.searchParams.has("error")
    )
  } catch {
    return true
  }
}

/** Sends a magic link to `email`; the result says what to show. */
export async function requestMagicLink(
  input: RequestMagicLinkInput
): Promise<RequestMagicLinkResult> {
  const parsed = emailSchema.safeParse(input?.email)
  if (!parsed.success) return failure("invalid_email")
  if (input.consent !== true) return failure("consent_required")
  if (!isAuthAvailable()) return failure("unavailable")
  const email = parsed.data

  try {
    await enforceMagicLinkPolicy({
      email,
      headers: await headers(),
      consent: "1",
    })
    const location = await withCheckedPolicy(email, () =>
      signIn("resend", {
        email,
        consent: "1",
        redirectTo: safeCallbackPath(input.callbackUrl),
        redirect: false,
      })
    )
    if (typeof location !== "string" || isErrorRedirect(location))
      return failure("unavailable")
    return { ok: true, email }
  } catch (error) {
    if (error instanceof MagicLinkRefusal) return failure(error.code)
    // Never log the address or the link; the name says what failed.
    console.error(
      `[auth] magic link request failed: ${error instanceof Error ? error.name : typeof error}`
    )
    return failure("unavailable")
  }
}

/**
 * "Continue with Google" (decision 13.48): needs the same 18+ / Terms /
 * Privacy consent as a magic link. The consent is kept in a short-lived
 * cookie that `callbacks.signIn` requires for Google, so the provider's
 * route cannot be used to skip the checkbox. Redirects to Google on success.
 */
export async function signInWithGoogle(input: {
  consent: boolean
  callbackUrl?: string
}): Promise<RequestMagicLinkResult> {
  if (input?.consent !== true) return failure("consent_required")
  if (!isAuthAvailable() || !isGoogleSignInConfigured())
    return failure("unavailable")
  ;(await cookies()).set(GOOGLE_CONSENT_COOKIE, "1", {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: GOOGLE_CONSENT_MAX_AGE_SECONDS,
  })
  // Throws the redirect to Google (a NEXT_REDIRECT), as intended.
  await signIn("google", { redirectTo: safeCallbackPath(input.callbackUrl) })
  return failure("unavailable")
}

/**
 * Signs out (deletes the database session and the cookie). It does not
 * redirect: the caller does a full page load (`useAuthGate().signOut`), so
 * the client stores of the previous account are gone, not kept by a soft
 * navigation.
 */
export async function signOutAction(): Promise<void> {
  await signOut({ redirect: false })
}
