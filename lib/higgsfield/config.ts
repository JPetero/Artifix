import "server-only"

import { getEnv, requireEnv } from "@/lib/env"

/**
 * The one platform key (decision 13.3): `HF_CREDENTIALS=key_id:key_secret`
 * from the server env, sent as `Authorization: Key key_id:key_secret`
 * (decision 3.2). Nothing here logs the header or puts the key in a message.
 */

export type HiggsfieldConfig = {
  baseUrl: string
  authorization: string
}

/** `key_id:key_secret`: the id has no colon, the secret may. Visible ASCII only. */
const CREDENTIALS = /^[\x21-\x39\x3b-\x7e]+:[\x21-\x7e]+$/
const LOOPBACK_HOSTS = new Set(["localhost", "127.0.0.1", "[::1]"])

export class HiggsfieldCredentialsError extends Error {
  constructor() {
    super("HF_CREDENTIALS must look like key_id:key_secret.")
    this.name = "HiggsfieldCredentialsError"
  }
}

/** Builds the header value. Throws without echoing the value. */
export function toAuthorizationHeader(credentials: string): string {
  const value = credentials.trim()
  // The header-injection guard from the template: no spaces or control characters.
  if (!value || /[^\x21-\x7E]/.test(value) || !CREDENTIALS.test(value))
    throw new HiggsfieldCredentialsError()
  return `Key ${value}`
}

/** Base URL and Authorization header for every Higgsfield call. Throws a ConfigError when unset. */
export function getHiggsfieldConfig(): HiggsfieldConfig {
  const { HF_CREDENTIALS, HF_API_BASE_URL } = requireEnv(
    "HF_CREDENTIALS",
    "HF_API_BASE_URL"
  )
  return {
    baseUrl: HF_API_BASE_URL,
    authorization: toAuthorizationHeader(HF_CREDENTIALS),
  }
}

/** True for a plain-http URL on localhost, 127.0.0.1 or [::1]. */
export function isLoopbackHttpUrl(value: string): boolean {
  try {
    const url = new URL(value)
    return url.protocol === "http:" && LOOPBACK_HOSTS.has(url.hostname)
  } catch {
    return false
  }
}

/**
 * True when HF_API_BASE_URL is a loopback mock (`pnpm hf:mock`). The env
 * schema allows plain http only for loopback hosts and only outside
 * production, so this is never true in production.
 */
export function isMockPlatform(): boolean {
  return isLoopbackHttpUrl(getEnv().HF_API_BASE_URL)
}
