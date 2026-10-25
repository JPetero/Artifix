/**
 * Product identity, in one place. Safe to import from client components: only
 * public values live here (NEXT_PUBLIC_BRAND_NAME is inlined at build time).
 * Server-only settings stay in lib/env.ts.
 */

/** The short brand, shown in titles, the nav wordmark and emails. */
export const BRAND_NAME = process.env.NEXT_PUBLIC_BRAND_NAME || "Artifix"

/** The full product name, for app metadata and legal copy. */
export const PRODUCT_NAME = "Artifix Studio"

export const SUPPORT_EMAIL = "support@artifix.ai"

/** Canonical origin; the fallback when APP_URL is unset. */
export const PRODUCTION_URL = "https://artifix.ai"

/**
 * The cerulean accent (decisions 13.20). Mirrors --hf-color-cerulean-500 for
 * places CSS variables cannot reach (emails, icons, theme colours). Pair it with
 * dark text: white on it fails contrast.
 */
export const BRAND_ACCENT = "#1DACD6"
