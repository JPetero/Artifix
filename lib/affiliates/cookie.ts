import "server-only"

import { isProduction } from "@/lib/env"

import { REF_COOKIE, REF_COOKIE_MAX_AGE_SECONDS } from "./config"
import { parseCode } from "./codes"

/**
 * The applied code lives in a first-party, httpOnly cookie for 30 days, so
 * it survives sign-up. Outside a request (scripts, tests) it reads as unset.
 */

export async function readAppliedCode(): Promise<string | null> {
  try {
    const { cookies } = await import("next/headers")
    const value = (await cookies()).get(REF_COOKIE)?.value
    return value ? parseCode(value) : null
  } catch {
    return null
  }
}

export async function writeAppliedCode(code: string | null): Promise<void> {
  const { cookies } = await import("next/headers")
  const store = await cookies()
  if (!code) {
    store.delete(REF_COOKIE)
    return
  }
  store.set(REF_COOKIE, code, {
    httpOnly: true,
    sameSite: "lax",
    secure: isProduction(),
    path: "/",
    maxAge: REF_COOKIE_MAX_AGE_SECONDS,
  })
}
