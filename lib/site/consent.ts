/**
 * Cookie consent (brief §9, decision 6.13): one first-party cookie,
 * `artifix_consent`, records the visitor's choice for 12 months. Necessary
 * cookies (the session, this cookie) need no consent; analytics and
 * marketing stay off until the visitor turns them on. Nothing optional loads
 * today: later analytics code must check `hasConsent("analytics")` first.
 *
 * Pure functions plus two browser helpers that take an injectable cookie
 * source, so tests run without a DOM.
 */

export const CONSENT_COOKIE = "artifix_consent"

/** 12 months, in seconds. */
export const CONSENT_MAX_AGE = 365 * 24 * 60 * 60

/**
 * Bump when the categories change: a cookie from another version counts as
 * no choice, so the card asks again.
 */
export const CONSENT_VERSION = 1

export const CONSENT_CATEGORIES = [
  "necessary",
  "analytics",
  "marketing",
] as const
export type ConsentCategory = (typeof CONSENT_CATEGORIES)[number]
export type OptionalConsentCategory = Exclude<ConsentCategory, "necessary">

export type ConsentPreferences = Record<OptionalConsentCategory, boolean>

export type ConsentChoice = ConsentPreferences & {
  /** When the choice was made, in Unix seconds. */
  decidedAt: number
}

/** Copy for the preferences dialog, one entry per category. */
export const CONSENT_CATEGORY_INFO: readonly {
  id: ConsentCategory
  title: string
  description: string
  locked?: true
}[] = [
  {
    id: "necessary",
    title: "Necessary",
    description:
      "Keep you signed in, protect your account and remember this choice. Always on.",
    locked: true,
  },
  {
    id: "analytics",
    title: "Analytics",
    description:
      "Help us understand which pages and tools people use, so we can improve them. Off unless you turn it on.",
  },
  {
    id: "marketing",
    title: "Marketing",
    description:
      "Let us measure our campaigns and show you relevant offers on other sites. Off unless you turn it on.",
  },
]

export const ACCEPT_ALL: ConsentPreferences = {
  analytics: true,
  marketing: true,
}
export const REJECT_NON_ESSENTIAL: ConsentPreferences = {
  analytics: false,
  marketing: false,
}

/** Cookie value: `v1.a1.m0.<decidedAt>`. Only cookie-safe characters. */
export function serializeConsent(choice: ConsentChoice): string {
  const at = Math.max(0, Math.floor(choice.decidedAt))
  return `v${CONSENT_VERSION}.a${choice.analytics ? 1 : 0}.m${choice.marketing ? 1 : 0}.${at}`
}

/** The stored choice, or null for a missing, malformed or outdated value. */
export function parseConsent(
  value: string | null | undefined
): ConsentChoice | null {
  if (!value) return null
  let raw = value.trim()
  try {
    raw = decodeURIComponent(raw)
  } catch {
    return null
  }
  const match = /^v(\d+)\.a([01])\.m([01])\.(\d{1,12})$/.exec(raw)
  if (!match || Number(match[1]) !== CONSENT_VERSION) return null
  return {
    analytics: match[2] === "1",
    marketing: match[3] === "1",
    decidedAt: Number(match[4]),
  }
}

/** The raw `artifix_consent` value from a `Cookie` header or `document.cookie`. */
export function readConsentCookie(
  cookieHeader: string | null | undefined
): string | null {
  if (!cookieHeader) return null
  for (const part of cookieHeader.split(";")) {
    const index = part.indexOf("=")
    if (index === -1) continue
    if (part.slice(0, index).trim() === CONSENT_COOKIE)
      return part.slice(index + 1).trim()
  }
  return null
}

/** The `document.cookie` assignment that stores `choice`. */
export function consentCookieString(
  choice: ConsentChoice,
  { secure = false }: { secure?: boolean } = {}
): string {
  return [
    `${CONSENT_COOKIE}=${serializeConsent(choice)}`,
    "Path=/",
    `Max-Age=${CONSENT_MAX_AGE}`,
    "SameSite=Lax",
    ...(secure ? ["Secure"] : []),
  ].join("; ")
}

/** A new choice, stamped now. */
export function makeConsentChoice(
  preferences: ConsentPreferences,
  now: number = Date.now()
): ConsentChoice {
  return {
    analytics: preferences.analytics === true,
    marketing: preferences.marketing === true,
    decidedAt: Math.floor(now / 1000),
  }
}

/** Whether `choice` allows `category`. Necessary is always allowed. */
export function choiceAllows(
  choice: ConsentChoice | null,
  category: ConsentCategory
): boolean {
  if (category === "necessary") return true
  return choice?.[category] === true
}

function documentCookie(): string {
  try {
    return typeof document === "undefined" ? "" : document.cookie
  } catch {
    return ""
  }
}

/**
 * Whether the visitor allowed `category`. In the browser it reads
 * `document.cookie`; pass a cookie string to check a request instead. Gate
 * every optional script on this, e.g. `if (hasConsent("analytics")) load()`.
 */
export function hasConsent(
  category: ConsentCategory,
  cookieSource: string = documentCookie()
): boolean {
  return choiceAllows(parseConsent(readConsentCookie(cookieSource)), category)
}

/** Browser only: stores the choice (Secure on https) and returns it. */
export function writeConsent(preferences: ConsentPreferences): ConsentChoice {
  const choice = makeConsentChoice(preferences)
  if (typeof document !== "undefined") {
    document.cookie = consentCookieString(choice, {
      secure: window.location.protocol === "https:",
    })
  }
  return choice
}
