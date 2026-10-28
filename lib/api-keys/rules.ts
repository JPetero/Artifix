/**
 * Personal API key rules (decision 13.73) that need no crypto: names, the
 * monthly credit cap and its arithmetic. Safe for client components (the
 * API keys page validates as you type) and tests.
 */

/** Active (unrevoked) keys one account may hold. */
export const MAX_ACTIVE_KEYS = 10
/** Key names: 1–40 characters after trimming. */
export const KEY_NAME_MAX = 40
/** The largest monthly credit cap a key accepts. */
export const MAX_MONTHLY_CAP = 1_000_000

export type Check<T> = { ok: true; value: T } | { ok: false; error: string }

/** A key name: trimmed, 1–40 characters, no control characters. */
export function validateKeyName(raw: unknown): Check<string> {
  if (typeof raw !== "string") return { ok: false, error: "Name the key." }
  const name = raw.trim().replace(/\s+/g, " ")
  if (!name) return { ok: false, error: "Name the key." }
  if (name.length > KEY_NAME_MAX)
    return {
      ok: false,
      error: `Keep the name to ${KEY_NAME_MAX} characters or fewer.`,
    }
  if (/[\u0000-\u001f\u007f]/.test(name))
    return { ok: false, error: "The name contains characters we can't show." }
  return { ok: true, value: name }
}

/**
 * A monthly credit cap: null (or "" / undefined) for no cap, else a whole
 * number of credits from 1 to MAX_MONTHLY_CAP.
 */
export function validateMonthlyCap(raw: unknown): Check<number | null> {
  if (raw === null || raw === undefined || raw === "")
    return { ok: true, value: null }
  const value =
    typeof raw === "number"
      ? raw
      : typeof raw === "string" && /^\s*\d+\s*$/.test(raw)
        ? Number(raw)
        : NaN
  if (!Number.isSafeInteger(value) || value < 1 || value > MAX_MONTHLY_CAP)
    return {
      ok: false,
      error: `Set a cap from 1 to ${MAX_MONTHLY_CAP.toLocaleString("en-US")} credits, or leave it empty for no cap.`,
    }
  return { ok: true, value }
}

/** The start of the calendar month (UTC) that `now` falls in. */
export function monthStart(now: Date): Date {
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1))
}

export type CapCheck =
  { ok: true; remaining: number | null } | { ok: false; remaining: number }

/**
 * Whether a run of `cost` credits fits a key's monthly cap, given what the
 * key already spent this month. No cap (null): always fits. A free run
 * (cost 0) always fits.
 */
export function checkMonthlyCap(
  cap: number | null,
  spent: number,
  cost: number
): CapCheck {
  if (cap === null) return { ok: true, remaining: null }
  const remaining = Math.max(0, cap - Math.max(0, spent))
  if (cost <= 0 || cost <= remaining) return { ok: true, remaining }
  return { ok: false, remaining }
}

/** The refusal a capped key gets (a UserError message). */
export function capReachedMessage(cap: number, remaining: number): string {
  return remaining > 0
    ? `This API key's monthly cap is ${cap} credits and only ${remaining} remain this month. Raise the cap on the API keys page, or wait for next month.`
    : `This API key has reached its monthly cap of ${cap} credits. Raise the cap on the API keys page, or wait for next month.`
}

/** The UserError code a cap refusal carries. */
export const API_KEY_CAP_CODE = "API_KEY_CAP_REACHED"
