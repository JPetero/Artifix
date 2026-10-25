import "server-only"

import { getEnv } from "@/lib/env"

/**
 * The affiliate program's terms (owner requirement, decision 13.30). A code
 * gives its buyer `discountPercent` off and its affiliate `commissionPercent`
 * of the net amount paid, on every payment for `windowMonths` after the
 * buyer's first payment. Stored per code, so a later change applies to new
 * codes only.
 */
export const AFFILIATE_DEFAULTS = {
  discountPercent: 10,
  commissionPercent: 10,
  windowMonths: 12,
} as const

/** The `?ref=` cookie lasts this long (first-party, httpOnly). */
export const REF_COOKIE = "artifix_ref"
export const REF_COOKIE_MAX_AGE_SECONDS = 30 * 24 * 60 * 60

/** Days a commission waits for refunds before it can be withdrawn. */
export function holdDays(): number {
  return getEnv().AFFILIATE_HOLD_DAYS
}

/** The smallest withdrawal, in cents. */
export function minWithdrawalCents(): number {
  return Math.round(getEnv().AFFILIATE_MIN_WITHDRAWAL_USD * 100)
}

/** `date` plus `months` calendar months (UTC), clamped to the month's last day. */
export function addMonths(date: Date, months: number): Date {
  const out = new Date(date.getTime())
  const day = out.getUTCDate()
  out.setUTCDate(1)
  out.setUTCMonth(out.getUTCMonth() + months)
  const last = new Date(
    Date.UTC(out.getUTCFullYear(), out.getUTCMonth() + 1, 0)
  ).getUTCDate()
  out.setUTCDate(Math.min(day, last))
  return out
}

export function addDays(date: Date, days: number): Date {
  return new Date(date.getTime() + days * 24 * 60 * 60 * 1000)
}

/** Whole months left before `end` (rounded up), at least 1 while open. */
export function monthsLeft(now: Date, end: Date): number {
  if (end <= now) return 0
  let months = 0
  while (addMonths(now, months) < end && months < 120) months += 1
  return Math.max(1, months)
}
