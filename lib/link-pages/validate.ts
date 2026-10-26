/**
 * Link pages (decision 13.64): the pure rules for a link-in-bio page. Slugs,
 * button URLs, field lengths and the domain a button shows. No I/O, so the
 * server actions, the editor and the tests share one definition. Safe to
 * import from client and server code.
 */

export const SLUG_MIN = 3
export const SLUG_MAX = 30
export const DISPLAY_NAME_MAX = 40
export const BIO_MAX = 300
export const BUTTON_LABEL_MAX = 40
export const BUTTON_URL_MAX = 500
export const MAX_BUTTONS = 8
/** How many pages one account may keep. */
export const MAX_PAGES_PER_USER = 20

/** Lower-case letters, digits and inner hyphens. */
const SLUG_PATTERN = /^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?$/

/**
 * Slugs nobody may claim: our own route names (so a link never reads like
 * one of our pages), and names that would pass for staff or the brand.
 */
export const RESERVED_SLUGS: ReadonlySet<string> = new Set([
  "about",
  "abuse",
  "account",
  "accounts",
  "admin",
  "administrator",
  "api",
  "app",
  "artifix",
  "assets",
  "audio",
  "auth",
  "billing",
  "blog",
  "community",
  "contact",
  "dashboard",
  "edit",
  "effects",
  "explore",
  "help",
  "home",
  "image",
  "images",
  "info",
  "legal",
  "link",
  "link-pages",
  "links",
  "login",
  "logout",
  "media",
  "moderator",
  "new",
  "null",
  "official",
  "privacy",
  "pricing",
  "projects",
  "root",
  "security",
  "settings",
  "signin",
  "signout",
  "signup",
  "staff",
  "static",
  "studio",
  "studios",
  "support",
  "system",
  "terms",
  "undefined",
  "video",
  "videos",
  "www",
])

/** The slug as it is stored: trimmed and lower-case. */
export function normalizeSlug(value: string): string {
  return value.trim().toLowerCase()
}

/** Why `slug` (already normalized) cannot be used, or null when it can. */
export function slugError(slug: string): string | null {
  if (slug.length < SLUG_MIN || slug.length > SLUG_MAX)
    return `The address must be ${SLUG_MIN}–${SLUG_MAX} characters.`
  if (!SLUG_PATTERN.test(slug))
    return "Use lower-case letters, digits and hyphens (not at the start or end)."
  if (RESERVED_SLUGS.has(slug)) return "That address is reserved. Pick another."
  return null
}

export function isValidSlug(slug: string): boolean {
  return slugError(slug) === null
}

function hasSpaceOrControl(text: string): boolean {
  for (let index = 0; index < text.length; index += 1) {
    const code = text.charCodeAt(index)
    if (code <= 0x20 || code === 0x7f) return true
  }
  return /\s/.test(text)
}

export type UrlCheck = { ok: true; url: string } | { ok: false; error: string }

/**
 * A button's destination: an absolute https:// URL of at most 500
 * characters, with a real host name and no user name or password in it
 * (`https://fanvue.com@evil.example` reads like one site and opens
 * another). Answers the URL in the WHATWG serialization, so the stored
 * href, the shown domain and the link the browser follows all agree.
 */
export function checkButtonUrl(value: string): UrlCheck {
  const text = value.trim()
  if (text.length === 0) return { ok: false, error: "Add a link." }
  if (text.length > BUTTON_URL_MAX)
    return {
      ok: false,
      error: `Links can be at most ${BUTTON_URL_MAX} characters.`,
    }
  // Whitespace or control characters inside a URL hide what it points to
  // (the URL parser silently drops tabs and line breaks).
  if (hasSpaceOrControl(text))
    return { ok: false, error: "Links cannot contain spaces." }
  let url: URL
  try {
    url = new URL(text)
  } catch {
    return { ok: false, error: "Enter a full link starting with https://." }
  }
  if (url.protocol !== "https:")
    return { ok: false, error: "Only https:// links are allowed." }
  if (url.username || url.password)
    return {
      ok: false,
      error: "Links cannot contain a user name or password.",
    }
  const host = url.hostname
  // A public name with a dot: no "localhost", no bare IP addresses.
  if (
    !host.includes(".") ||
    host.endsWith(".") ||
    /^[\d.]+$/.test(host) ||
    host.startsWith("[")
  )
    return { ok: false, error: "Use a link to a public website." }
  const href = url.href
  if (href.length > BUTTON_URL_MAX)
    return {
      ok: false,
      error: `Links can be at most ${BUTTON_URL_MAX} characters.`,
    }
  return { ok: true, url: href }
}

/**
 * The domain a button shows under its label: the host without `www.`,
 * e.g. "fanvue.com" for https://www.fanvue.com/maya. International names
 * stay in their xn-- form, so look-alike letters cannot pose as another
 * site. Null when the URL is not an acceptable button URL.
 */
export function displayDomain(value: string): string | null {
  const check = checkButtonUrl(value)
  if (!check.ok) return null
  const host = new URL(check.url).hostname.toLowerCase()
  return host.startsWith("www.") ? host.slice(4) : host
}

export type LinkPageButton = { label: string; url: string }

/** What the editor sends (the server checks it again with validateLinkPage). */
export type LinkPageInput = {
  slug: string
  displayName: string
  bio: string
  avatarUrl: string | null
  buttons: LinkPageButton[]
  adult: boolean
  aiCharacter: boolean
}

export type LinkPageFieldError = { field: string; error: string }

export type LinkPageCheck =
  { ok: true; value: LinkPageInput } | ({ ok: false } & LinkPageFieldError)

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value)
}

/** Collapses runs of spaces in one-line text; keeps the bio's line breaks. */
function oneLine(value: string): string {
  return value.replace(/\s+/g, " ").trim()
}

function cleanBio(value: string): string {
  return value
    .replace(/\r\n?/g, "\n")
    .replace(/[^\S\n]+/g, " ")
    .replace(/\n{3,}/g, "\n\n")
    .trim()
}

/** Checks the slug alone (the create form). */
export function validateSlugInput(
  value: unknown
): { ok: true; slug: string } | ({ ok: false } & LinkPageFieldError) {
  if (typeof value !== "string")
    return { ok: false, field: "slug", error: "Enter an address." }
  const slug = normalizeSlug(value)
  const error = slugError(slug)
  return error ? { ok: false, field: "slug", error } : { ok: true, slug }
}

/** Checks a display name alone (the create form). */
export function validateDisplayName(
  value: unknown
): { ok: true; displayName: string } | ({ ok: false } & LinkPageFieldError) {
  const text = typeof value === "string" ? oneLine(value) : ""
  if (text.length === 0)
    return { ok: false, field: "displayName", error: "Enter a name." }
  if (text.length > DISPLAY_NAME_MAX)
    return {
      ok: false,
      field: "displayName",
      error: `The name can be at most ${DISPLAY_NAME_MAX} characters.`,
    }
  return { ok: true, displayName: text }
}

/**
 * Validates and normalizes a whole page. Answers the first problem with
 * the field it belongs to (`buttons.2.url`), so the editor can point at it.
 * The avatar URL is only checked for shape here; that it is the user's own
 * media is the server action's job.
 */
export function validateLinkPage(data: unknown): LinkPageCheck {
  if (!isRecord(data))
    return { ok: false, field: "page", error: "Invalid request." }
  const slug = validateSlugInput(data.slug)
  if (!slug.ok) return slug
  const name = validateDisplayName(data.displayName)
  if (!name.ok) return name

  if (data.bio !== undefined && typeof data.bio !== "string")
    return { ok: false, field: "bio", error: "Invalid bio." }
  const bio = cleanBio(typeof data.bio === "string" ? data.bio : "")
  if (bio.length > BIO_MAX)
    return {
      ok: false,
      field: "bio",
      error: `The bio can be at most ${BIO_MAX} characters.`,
    }

  let avatarUrl: string | null = null
  if (data.avatarUrl !== null && data.avatarUrl !== undefined) {
    if (
      typeof data.avatarUrl !== "string" ||
      data.avatarUrl.length === 0 ||
      data.avatarUrl.length > 2048
    )
      return { ok: false, field: "avatarUrl", error: "Choose a picture again." }
    avatarUrl = data.avatarUrl
  }

  const rawButtons = data.buttons ?? []
  if (!Array.isArray(rawButtons))
    return { ok: false, field: "buttons", error: "Invalid buttons." }
  if (rawButtons.length > MAX_BUTTONS)
    return {
      ok: false,
      field: "buttons",
      error: `A page can have at most ${MAX_BUTTONS} buttons.`,
    }
  const buttons: LinkPageButton[] = []
  for (const [index, raw] of rawButtons.entries()) {
    if (!isRecord(raw))
      return {
        ok: false,
        field: `buttons.${index}`,
        error: "Invalid button.",
      }
    const label = typeof raw.label === "string" ? oneLine(raw.label) : ""
    if (label.length === 0)
      return {
        ok: false,
        field: `buttons.${index}.label`,
        error: `Button ${index + 1} needs a label.`,
      }
    if (label.length > BUTTON_LABEL_MAX)
      return {
        ok: false,
        field: `buttons.${index}.label`,
        error: `Button labels can be at most ${BUTTON_LABEL_MAX} characters.`,
      }
    const url = checkButtonUrl(typeof raw.url === "string" ? raw.url : "")
    if (!url.ok)
      return {
        ok: false,
        field: `buttons.${index}.url`,
        error: `Button ${index + 1}: ${url.error}`,
      }
    buttons.push({ label, url: url.url })
  }

  if (typeof data.adult !== "boolean" || typeof data.aiCharacter !== "boolean")
    return { ok: false, field: "page", error: "Invalid request." }

  return {
    ok: true,
    value: {
      slug: slug.slug,
      displayName: name.displayName,
      bio,
      avatarUrl,
      buttons,
      adult: data.adult,
      aiCharacter: data.aiCharacter,
    },
  }
}

/** The public page's path for a slug. */
export function linkPagePath(slug: string): string {
  return `/l/${slug}`
}
