import { NextResponse, type NextRequest } from "next/server"

import {
  hasSessionCookie,
  isProtectedPath,
  loginRedirectUrl,
} from "@/lib/auth/protected-paths"
import { createNonce, cspFromEnv } from "@/lib/security/csp"

/**
 * Next 16 proxy (formerly middleware). Two jobs:
 *
 * 1. The Content-Security-Policy (brief §10, decision 13.35): a fresh nonce
 *    per request, put on the request (Next.js reads it from there and adds
 *    it to its own scripts) and on the response.
 * 2. Sending signed-out visitors of /assets, /account and /admin to /login
 *    with a callbackUrl, judging by the presence of a session cookie. Pages,
 *    server actions and route handlers call auth() and check ownership
 *    themselves (brief §5): never rely on this for security.
 */
export function proxy(request: NextRequest): NextResponse {
  const csp = cspFromEnv(createNonce())
  if (
    isProtectedPath(request.nextUrl.pathname) &&
    !hasSessionCookie(request.cookies)
  ) {
    const redirect = NextResponse.redirect(loginRedirectUrl(request.nextUrl))
    redirect.headers.set("Content-Security-Policy", csp)
    return redirect
  }
  const headers = new Headers(request.headers)
  headers.set("Content-Security-Policy", csp)
  const response = NextResponse.next({ request: { headers } })
  response.headers.set("Content-Security-Policy", csp)
  return response
}

export const config = {
  matcher: [
    {
      // Every page and route except static build output and the icon.
      source: "/((?!_next/static|_next/image|favicon.ico|icon.svg).*)",
      // Prefetches render no HTML of their own.
      missing: [
        { type: "header", key: "next-router-prefetch" },
        { type: "header", key: "purpose", value: "prefetch" },
      ],
    },
  ],
}
