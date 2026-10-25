/**
 * Pure helpers shared by the affiliate pages (server and client): money in
 * integer cents, the code format, masking.
 */

const USD = new Intl.NumberFormat("en-US", {
  style: "currency",
  currency: "USD",
})

export function formatCents(cents: number): string {
  return USD.format(cents / 100)
}

/** "12.50" → 1250; null for anything that is not a positive amount with at most 2 decimals. */
export function parseUsdToCents(value: string): number | null {
  const text = value.trim().replace(/^\$/, "")
  if (!/^\d{1,7}(\.\d{1,2})?$/.test(text)) return null
  const cents = Math.round(Number(text) * 100)
  return cents > 0 ? cents : null
}

/** Upper-case, trimmed; the stored form of a code. */
export function normalizeCode(value: string): string {
  return value.trim().toUpperCase()
}

export const CODE_RULE = /^[A-Z0-9-]{4,24}$/

/** "alice@example.com" → "a•••e@example.com". */
export function maskEmail(email: string): string {
  const [name = "", domain = ""] = email.split("@")
  const head = name.slice(0, 1)
  const tail = name.length > 2 ? name.slice(-1) : ""
  return `${head}•••${tail}@${domain}`
}

/** A stable, anonymous label for a referred customer. */
export function customerAlias(userId: string): string {
  return `Customer ${userId.slice(-6).toUpperCase()}`
}
