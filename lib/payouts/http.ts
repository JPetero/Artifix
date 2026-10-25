import "server-only"

import { PayoutProviderError } from "./types"

/**
 * JSON over the global fetch (stubbed in tests), with a timeout. Errors
 * name the provider and the HTTP status only: provider bodies can echo
 * recipient details, so they are never logged.
 */
export async function requestJson<T>(
  provider: string,
  url: string,
  init: RequestInit & { timeoutMs?: number } = {}
): Promise<{ status: number; body: T }> {
  const { timeoutMs = 20_000, ...rest } = init
  const response = await globalThis.fetch(url, {
    ...rest,
    signal: AbortSignal.timeout(timeoutMs),
  })
  const text = await response.text()
  let body: unknown = null
  try {
    body = text ? JSON.parse(text) : null
  } catch {
    body = null
  }
  if (!response.ok) {
    const error = new PayoutProviderError(provider, response.status)
    ;(error as PayoutProviderError & { body?: unknown }).body = body
    throw error
  }
  return { status: response.status, body: body as T }
}

/** 4xx other than 408/409/429 will not change on a retry. */
export function isPermanent(caught: unknown): boolean {
  if (!(caught instanceof PayoutProviderError)) return false
  return (
    caught.status >= 400 &&
    caught.status < 500 &&
    ![408, 409, 429].includes(caught.status)
  )
}

/** "20.00" for 2000 cents. */
export function centsToDecimal(cents: number): string {
  return (cents / 100).toFixed(2)
}

/** A deterministic UUID (v4 layout) from a key, for APIs that want a UUID idempotency id. */
export async function uuidFromKey(key: string): Promise<string> {
  const { createHash } = await import("node:crypto")
  const hex = createHash("sha256").update(key).digest("hex")
  const variant = ((parseInt(hex[16] ?? "0", 16) & 0x3) | 0x8).toString(16)
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-4${hex.slice(13, 16)}-${variant}${hex.slice(17, 20)}-${hex.slice(20, 32)}`
}
