import { SESSION_COOKIE_NAMES } from "./constants"

/**
 * proxy.ts rules (brief §5): which paths need a session, and a cheap check
 * that a session cookie is present. Not a security boundary: pages, server
 * actions and route handlers call auth() themselves.
 */

/** The account areas a signed-out visitor is redirected away from. */
export const PROTECTED_PREFIXES = [
  "/assets",
  "/account",
  "/admin",
  "/link-pages",
  "/cast",
  "/films",
  "/workflows",
] as const

export function isProtectedPath(pathname: string): boolean {
  return PROTECTED_PREFIXES.some(
    (prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`)
  )
}

type CookieReader = { get(name: string): { value: string } | undefined }

export function hasSessionCookie(cookies: CookieReader): boolean {
  return SESSION_COOKIE_NAMES.some((name) => Boolean(cookies.get(name)?.value))
}

/** `/login?callbackUrl=<path+search>` on the request's origin. */
export function loginRedirectUrl(url: URL): URL {
  const login = new URL("/login", url)
  login.search = new URLSearchParams({
    callbackUrl: `${url.pathname}${url.search}`,
  }).toString()
  return login
}
