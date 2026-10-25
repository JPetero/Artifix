/**
 * Mature content permission (owner decision, decisions.md 13.31). Pure, so
 * the server checks, the admin page and the tests share one definition.
 *
 * A user may turn mature content on when:
 * - they are an admin (always), or
 * - an admin granted it (`matureGrant: "granted"`), or
 * - both: they confirmed 18+ at sign-in (`termsAcceptedAt`), and they used
 *   the platform 6 months straight: at least one completed generation in
 *   each of the last six consecutive 30-day windows, with the account at
 *   least 180 days old (decision 13.38).
 * None of it applies while MATURE_CONTENT_ENABLED is off (lib/mature/status.ts).
 * An admin's block (`matureGrant: "blocked"`) turns it off for everyone but
 * admins. Eligibility alone changes nothing: the user must also opt in
 * (`matureOptIn`), and it then only relaxes the one documented provider
 * control (lib/mature/gate.ts). The provider's own moderation still applies.
 */

export const MATURE_POLICY = {
  /** Length of one usage window. */
  windowDays: 30,
  /** Consecutive windows, ending now, that each need a completed generation (6 months). */
  windows: 6,
  /** The account's minimum age. */
  minAccountAgeDays: 180,
} as const

export type MatureGrant = "auto" | "granted" | "blocked"

const DAY_MS = 24 * 60 * 60 * 1000

/** One usage window, [start, end). Index 0 is the most recent. */
export type MatureWindow = { start: Date; end: Date }

/** The last six 30-day windows, newest first: [now−30d, now), [now−60d, now−30d), … */
export function matureWindows(now: Date): MatureWindow[] {
  const span = MATURE_POLICY.windowDays * DAY_MS
  return Array.from({ length: MATURE_POLICY.windows }, (_, index) => ({
    start: new Date(now.getTime() - span * (index + 1)),
    end: new Date(now.getTime() - span * index),
  }))
}

export type MatureInput = {
  role: "user" | "admin"
  createdAt: Date
  termsAcceptedAt?: Date | null
  matureGrant?: MatureGrant | null
  matureOptIn?: boolean | null
  /** Completed generations per window of `matureWindows(now)`, newest first. */
  windowCounts: readonly number[]
  now: Date
}

export type MatureReason = {
  id: "adult" | "accountAge" | `window${number}`
  label: string
  met: boolean
}

export type MatureStatus = {
  /** May turn it on. */
  eligible: boolean
  /** Why: admin, an admin's grant, the usage rule, or not eligible. */
  via: "admin" | "granted" | "usage" | null
  grant: MatureGrant
  /** The user's switch. */
  optIn: boolean
  /** Eligible and opted in: the relaxed setting is allowed. */
  enabled: boolean
  /** The usage rule, condition by condition. */
  reasons: MatureReason[]
}

/** True when every condition of the usage rule holds. */
function usageMet(reasons: readonly MatureReason[]): boolean {
  return reasons.every((reason) => reason.met)
}

export function evaluateMature(input: MatureInput): MatureStatus {
  const grant = input.matureGrant ?? "auto"
  const ageDays = (input.now.getTime() - input.createdAt.getTime()) / DAY_MS
  const reasons: MatureReason[] = [
    {
      id: "adult",
      label: "Confirmed 18+ at sign-in",
      met: Boolean(input.termsAcceptedAt),
    },
    {
      id: "accountAge",
      label: `Account at least ${MATURE_POLICY.minAccountAgeDays} days old (${Math.max(0, Math.floor(ageDays))} days)`,
      met: ageDays >= MATURE_POLICY.minAccountAgeDays,
    },
    ...Array.from({ length: MATURE_POLICY.windows }, (_, index) => {
      const from = MATURE_POLICY.windowDays * (index + 1)
      const to = MATURE_POLICY.windowDays * index
      const count = input.windowCounts[index] ?? 0
      return {
        id: `window${index + 1}` as MatureReason["id"],
        label: `A completed generation ${to === 0 ? `in the last ${from} days` : `${from}–${to} days ago`} (${count > 0 ? "yes" : "none"})`,
        met: count > 0,
      }
    }),
  ]
  const via: MatureStatus["via"] =
    input.role === "admin"
      ? "admin"
      : grant === "blocked"
        ? null
        : grant === "granted"
          ? "granted"
          : usageMet(reasons)
            ? "usage"
            : null
  const eligible = via !== null
  const optIn = input.matureOptIn === true
  return {
    eligible,
    via,
    grant,
    optIn,
    enabled: eligible && optIn,
    reasons,
  }
}
