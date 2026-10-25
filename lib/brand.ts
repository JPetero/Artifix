/**
 * Product identity, in one place. Safe to import from client components: only
 * public values live here (NEXT_PUBLIC_BRAND_NAME is inlined at build time).
 * Server-only settings stay in lib/env.ts.
 */

/** The short brand, shown in titles, the nav wordmark and emails. */
export const BRAND_NAME = process.env.NEXT_PUBLIC_BRAND_NAME || "Artifix"

/** The full product name, for app metadata and legal copy. */
export const PRODUCT_NAME = "Artifix Studio"

export const SUPPORT_EMAIL = "support@artifixstudio.com"

/** Canonical origin; the fallback when APP_URL is unset (decision 13.46). */
export const PRODUCTION_URL = "https://artifixstudio.com"

/**
 * Community support on Discord (decision 13.46): a server invite such as
 * https://discord.gg/abc123 in NEXT_PUBLIC_SUPPORT_DISCORD, inlined at build
 * time. Unset or malformed means email support only. Email always stays as
 * the fallback (Paddle's website review and privacy requests expect one).
 */
const DISCORD_INVITE =
  /^https:\/\/(discord\.gg|discord\.com\/invite)\/[A-Za-z0-9-]{2,32}$/

export const SUPPORT_DISCORD = DISCORD_INVITE.test(
  (process.env.NEXT_PUBLIC_SUPPORT_DISCORD ?? "").trim()
)
  ? (process.env.NEXT_PUBLIC_SUPPORT_DISCORD ?? "").trim()
  : ""

/**
 * The cerulean accent (decisions 13.20). Mirrors --hf-color-cerulean-500 for
 * places CSS variables cannot reach (emails, icons, theme colours). Pair it with
 * dark text: white on it fails contrast.
 */
export const BRAND_ACCENT = "#1DACD6"
