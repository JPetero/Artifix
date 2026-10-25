import { matchesPath } from "./nav"

/**
 * The optional promo bar above the header (ui-inventory §3.2, decision 6.13).
 * Off by default: `PROMO` is null, so the bar renders nothing. To run one, set
 * `PROMO` to a `Promo` (for example while a Paddle discount is running);
 * giving it a new `id` shows it again to people who closed an earlier one.
 */

export type Promo = {
  /** Stable id; dismissal is remembered per id and browser. */
  id: string
  /** One sentence, our own copy. */
  message: string
  /** Chip label at ≥768px (the whole bar is the control). */
  cta?: string
  /** Where the bar goes. Omitted: it opens the sign-up modal. */
  href?: string
  /** Decision 6.13: generator pages only by default. */
  pages: "generators" | "all"
  /** Decision 6.13: signed-out visitors only by default. */
  audience: "signed-out" | "everyone"
  /** ISO 8601 window; outside it the bar renders nothing. */
  startsAt?: string
  endsAt?: string
}

/** The active promotion, or null for none (the default). */
export const PROMO: Promo | null = null

export const GENERATOR_PATHS = ["/image", "/video", "/audio"] as const

export const PROMO_DISMISS_PREFIX = "artifix.promo.dismissed."

/** The localStorage key that remembers a dismissed promo. */
export function promoDismissKey(promoId: string): string {
  return `${PROMO_DISMISS_PREFIX}${promoId}`
}

/** True while `now` is inside the promo's optional start/end window. */
export function promoIsLive(promo: Promo, now: number): boolean {
  const start = promo.startsAt ? Date.parse(promo.startsAt) : NaN
  const end = promo.endsAt ? Date.parse(promo.endsAt) : NaN
  if (promo.startsAt && (Number.isNaN(start) || now < start)) return false
  if (promo.endsAt && (Number.isNaN(end) || now >= end)) return false
  return true
}

/** Whether this page and viewer are in the promo's audience. */
export function promoAppliesTo(
  promo: Promo,
  { pathname, signedIn }: { pathname: string; signedIn: boolean }
): boolean {
  if (promo.audience === "signed-out" && signedIn) return false
  if (promo.pages === "all") return true
  return GENERATOR_PATHS.some((prefix) => matchesPath(pathname, prefix))
}

export function shouldShowPromo(
  promo: Promo | null,
  context: {
    pathname: string
    signedIn: boolean
    now: number
    dismissed: boolean
  }
): promo is Promo {
  if (!promo || context.dismissed) return false
  return promoIsLive(promo, context.now) && promoAppliesTo(promo, context)
}

/** The part of `Storage` the dismissal needs (tests pass a Map-backed stub). */
export type KeyValueStorage = Pick<Storage, "getItem" | "setItem">

/** Reads a dismissal; a missing or throwing store counts as not dismissed. */
export function isPromoDismissed(
  storage: KeyValueStorage | null | undefined,
  promoId: string
): boolean {
  try {
    return storage?.getItem(promoDismissKey(promoId)) === "1"
  } catch {
    return false
  }
}

/** Remembers a dismissal; returns false when the store is missing or refuses. */
export function dismissPromo(
  storage: KeyValueStorage | null | undefined,
  promoId: string
): boolean {
  try {
    if (!storage) return false
    storage.setItem(promoDismissKey(promoId), "1")
    return true
  } catch {
    return false
  }
}

/** `window.localStorage`, or null where it is missing or blocked. */
export function browserLocalStorage(): KeyValueStorage | null {
  try {
    return typeof window === "undefined" ? null : window.localStorage
  } catch {
    return null
  }
}
