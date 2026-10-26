import { z } from "zod"

import { PRODUCTION_URL } from "./brand"

/**
 * Environment contract (build brief §11 plus decision 13.3). Pure and free of
 * `server-only` so tests can import it; the server reads it through
 * `lib/env.ts`. Messages name variables and never echo their values.
 */

const PROTOCOL_HTTP = /^https?:$/
const VISIBLE_ASCII = /^[\x21-\x7e]+$/
const LOOPBACK_HOSTS = new Set(["localhost", "127.0.0.1", "[::1]"])
const DEV_APP_URL = "http://localhost:3000"

/**
 * `httpsOnly` refuses plain http; `localHttp` still allows it for loopback
 * hosts, so tests and local mocks work while every real host stays https.
 */
function httpUrl(options: { httpsOnly?: boolean; localHttp?: boolean } = {}) {
  const expected = options.localHttp
    ? "an https:// URL (http:// only for localhost)"
    : options.httpsOnly
      ? "an https:// URL"
      : "an http(s):// URL"
  return z
    .string()
    .refine((value) => {
      try {
        const url = new URL(value)
        if (url.protocol === "https:") return true
        if (options.localHttp)
          return url.protocol === "http:" && LOOPBACK_HOSTS.has(url.hostname)
        return !options.httpsOnly && PROTOCOL_HTTP.test(url.protocol)
      } catch {
        return false
      }
    }, `must be ${expected}`)
    .transform((value) => value.replace(/\/+$/, ""))
}

function prefixed(prefix: string, label: string) {
  return z
    .string()
    .regex(VISIBLE_ASCII, `must be ${label} with no spaces`)
    .refine(
      (value) => value.startsWith(prefix) && value.length > prefix.length,
      {
        message: `must be ${label} starting with "${prefix}"`,
      }
    )
}

function token(label: string) {
  return z.string().regex(VISIBLE_ASCII, `must be ${label} with no spaces`)
}

function longSecret(minLength: number) {
  return z
    .string()
    .regex(VISIBLE_ASCII, "must contain no spaces")
    .min(minLength, `must be at least ${minLength} characters`)
}

function integer(options: { min: number; label: string }) {
  return z
    .string()
    .regex(/^\d+$/, `must be ${options.label}`)
    .transform(Number)
    .refine((value) => Number.isSafeInteger(value) && value >= options.min, {
      message: `must be ${options.label}`,
    })
}

const positiveNumber = z
  .string()
  .regex(/^\d+(\.\d+)?$/, "must be a positive number")
  .transform(Number)
  .refine((value) => value > 0, "must be a positive number")

const paddlePrice = z
  .string()
  .regex(/^pri_[a-z0-9]{26}$/, "must be a Paddle price id (pri_…)")

const flag = z
  .string()
  .regex(/^(1|0|true|false)$/i, 'must be "1" or "0"')
  .transform((value) => value === "1" || value.toLowerCase() === "true")

/** A payout provider's environment: sandbox unless set to live. */
const providerEnv = z
  .enum(["sandbox", "live"], { error: 'must be "sandbox" or "live"' })
  .default("sandbox")

const SIMPLE_EMAIL = /^[^\s@<>,]+@[^\s@<>,]+\.[^\s@<>,]+$/

/** Comma-separated addresses, lower-cased and de-duplicated. */
const emailList = z
  .string()
  .transform((value) =>
    value
      .split(",")
      .map((part) => part.trim().toLowerCase())
      .filter(Boolean)
  )
  .refine(
    (list) => list.every((email) => SIMPLE_EMAIL.test(email)),
    "must be comma-separated email addresses"
  )
  .transform((list) => [...new Set(list)])

/** `Name <addr@domain>` or a bare address. */
const EMAIL_FROM_PATTERN =
  /^(?:[^<>\r\n]+\s<[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+>|[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+)$/

/** Per-variable schemas, in brief §11 order. Each receives a trimmed, non-empty string. */
const FIELDS = {
  // App
  // Unset: http://localhost:3000 in development, PRODUCTION_URL in production.
  APP_URL: httpUrl().optional(),
  NEXT_PUBLIC_BRAND_NAME: z
    .string()
    .max(60, "must be at most 60 characters")
    .default("Artifix"),
  // Auth.js
  AUTH_SECRET: longSecret(32).optional(),
  AUTH_URL: httpUrl().optional(),
  AUTH_RESEND_KEY: token("a Resend API key").optional(),
  // "Continue with Google" (decision 13.48): an OAuth client from Google Cloud
  // (free). With both set, sign-in works without an email domain.
  AUTH_GOOGLE_ID: token("a Google OAuth client id").optional(),
  AUTH_GOOGLE_SECRET: token("a Google OAuth client secret").optional(),
  EMAIL_FROM: z
    .string()
    .regex(EMAIL_FROM_PATTERN, 'must look like "Name <login@domain>"')
    .default("Artifix <login@artifixstudio.com>"),
  SIGNUP_BONUS_CREDITS: integer({
    min: 0,
    label: "a whole number >= 0",
  }).default(0),
  // Accounts whose email is listed get role "admin" at sign-in, and lose it
  // at their next sign-in once removed (decision 13.28). Admins generate
  // without spending credits.
  ADMIN_EMAILS: emailList.optional(),
  // The support mailbox shown to people who need help (decision 13.37).
  SUPPORT_EMAIL: z
    .string()
    .regex(SIMPLE_EMAIL, "must be an email address")
    .optional(),
  // Admin lockout recovery by SMS (decision 13.37): E.164 numbers, comma-separated.
  ADMIN_RECOVERY_PHONES: z
    .string()
    .transform((value) =>
      value
        .split(",")
        .map((part) => part.trim())
        .filter(Boolean)
    )
    .refine(
      (list) => list.every((phone) => /^\+[1-9]\d{7,14}$/.test(phone)),
      "must be comma-separated E.164 numbers (+639…)"
    )
    .optional(),
  // Twilio Verify (SMS codes) and Messaging (notices), all optional.
  TWILIO_ACCOUNT_SID: prefixed("AC", "a Twilio account SID").optional(),
  TWILIO_AUTH_TOKEN: token("a Twilio auth token").optional(),
  TWILIO_VERIFY_SERVICE_SID: prefixed(
    "VA",
    "a Twilio Verify service SID"
  ).optional(),
  TWILIO_MESSAGING_SERVICE_SID: prefixed(
    "MG",
    "a Twilio Messaging service SID"
  ).optional(),
  // Support accounts (role "support", decision 13.37), synced at sign-in like ADMIN_EMAILS.
  SUPPORT_EMAILS: emailList.optional(),
  // Gets a copy of every admin/support lockout and recovery event.
  OWNER_RECOVERY_EMAIL: z
    .string()
    .regex(SIMPLE_EMAIL, "must be an email address")
    .optional(),
  // The mature content permission exists only when "1" (decision 13.38); unset = off.
  MATURE_CONTENT_ENABLED: flag.optional(),
  // Hours a two-factor verification lasts on one session (decision 13.37).
  ADMIN_2FA_SESSION_HOURS: integer({
    min: 1,
    label: "a whole number of hours >= 1",
  }).default(12),
  // MongoDB
  MONGODB_URI: z
    .string()
    .regex(
      // Optional userinfo, then a non-empty host: the driver echoes a hostless
      // URI, password included, in its parse error.
      /^mongodb(\+srv)?:\/\/(?:[^\s/@]+@)?[^\s/@?#,:][^\s@]*$/,
      'must be "mongodb://" or "mongodb+srv://" followed by a host'
    )
    .optional(),
  MONGODB_DB: z
    .string()
    .regex(/^[^/\\. "$*<>:|?]{1,63}$/, "must be a valid MongoDB database name")
    .default("artifix-studio"),
  // Higgsfield
  // Carries the key in its Authorization header: https only, bar loopback
  // mocks outside production (PRODUCTION_HTTPS_ONLY).
  HF_API_BASE_URL: httpUrl({ localHttp: true }).default(
    "https://api.higgsfield.ai"
  ),
  HF_CREDENTIALS: z
    .string()
    .regex(
      /^[\x21-\x39\x3b-\x7e]+:[\x21-\x7e]+$/,
      "must look like key_id:key_secret"
    )
    .optional(),
  HF_WEBHOOK_SECRET: longSecret(32).optional(),
  // Higgsfield only delivers to public https URLs; a loopback http origin is
  // for the local mock outside production (PRODUCTION_HTTPS_ONLY).
  HF_WEBHOOK_BASE_URL: httpUrl({ localHttp: true }).optional(),
  HF_WEBHOOK_SIGNING_SECRET: prefixed(
    "whsec_",
    "a Standard Webhooks secret"
  ).optional(),
  HF_MAX_CONCURRENCY: integer({ min: 1, label: "a whole number >= 1" }).default(
    4
  ),
  HF_EXPIRES_AFTER_SECONDS: integer({
    min: 3600,
    label: "a whole number of seconds >= 3600",
  }).optional(),
  // Direct providers beside Higgsfield (decision 13.33). Each is optional:
  // its API key turns its models on, and an unset key hides them. The base
  // URLs carry the key, so they are https only, bar loopback mocks outside
  // production (scripts/mock-providers, PRODUCTION_HTTPS_ONLY).
  GOOGLE_API_KEY: token("a Gemini API key").optional(),
  GOOGLE_API_BASE_URL: httpUrl({ localHttp: true }).default(
    "https://generativelanguage.googleapis.com"
  ),
  OPENAI_API_KEY: token("an OpenAI API key").optional(),
  OPENAI_API_BASE_URL: httpUrl({ localHttp: true }).default(
    "https://api.openai.com/v1"
  ),
  ELEVENLABS_API_KEY: token("an ElevenLabs API key").optional(),
  ELEVENLABS_API_BASE_URL: httpUrl({ localHttp: true }).default(
    "https://api.elevenlabs.io"
  ),
  // BytePlus ModelArk (Seedream), the ap-southeast-1 endpoint by default.
  BYTEPLUS_API_KEY: token("a BytePlus ModelArk API key").optional(),
  BYTEPLUS_API_BASE_URL: httpUrl({ localHttp: true }).default(
    "https://ark.ap-southeast.bytepluses.com/api/v3"
  ),
  // Credits
  CREDIT_USD_VALUE: positiveNumber.default(0.01),
  CREDIT_MARKUP: positiveNumber.default(1.5),
  // Paddle Billing (decision 13.39), the merchant of record. PADDLE_ENV
  // picks the API host and the Paddle.js mode; the keys must belong to it.
  PADDLE_ENV: z
    .enum(["sandbox", "production"], {
      error: 'must be "sandbox" or "production"',
    })
    .default("sandbox"),
  PADDLE_API_KEY: z
    .string()
    .regex(
      /^pdl_(live|sdbx)_apikey_[A-Za-z0-9_]+$/,
      "must be a Paddle API key (pdl_live_apikey_… or pdl_sdbx_apikey_…)"
    )
    .optional(),
  PADDLE_WEBHOOK_SECRET: prefixed(
    "pdl_ntfset_",
    "a Paddle notification secret key"
  ).optional(),
  NEXT_PUBLIC_PADDLE_CLIENT_TOKEN: z
    .string()
    .regex(
      /^(test|live)_[A-Za-z0-9]+$/,
      "must be a Paddle client-side token (test_… or live_…)"
    )
    .optional(),
  PADDLE_PRICE_STARTER_MONTHLY: paddlePrice.optional(),
  PADDLE_PRICE_STARTER_ANNUAL: paddlePrice.optional(),
  PADDLE_PRICE_PLUS_MONTHLY: paddlePrice.optional(),
  PADDLE_PRICE_PLUS_ANNUAL: paddlePrice.optional(),
  PADDLE_PRICE_ULTRA_MONTHLY: paddlePrice.optional(),
  PADDLE_PRICE_ULTRA_ANNUAL: paddlePrice.optional(),
  PADDLE_PRICE_TOPUP_SMALL: paddlePrice.optional(),
  PADDLE_PRICE_TOPUP_MEDIUM: paddlePrice.optional(),
  PADDLE_PRICE_TOPUP_LARGE: paddlePrice.optional(),
  // Affiliates and payouts (decision 13.30): all optional. A payout method
  // whose provider is unconfigured is hidden from affiliates.
  // Days a commission waits for refunds before it can be withdrawn.
  AFFILIATE_HOLD_DAYS: integer({
    min: 0,
    label: "a whole number >= 0",
  }).default(14),
  // The smallest withdrawal, in USD.
  AFFILIATE_MIN_WITHDRAWAL_USD: positiveNumber.default(20),
  // Seals the PayPal email and GCash number a payout needs (AES-256-GCM);
  // AUTH_SECRET when unset. Changing it makes affiliates re-link those methods.
  PAYOUT_SEAL_SECRET: longSecret(32).optional(),
  // PayPal Payouts API (REST app credentials).
  PAYPAL_CLIENT_ID: token("a PayPal client id").optional(),
  PAYPAL_CLIENT_SECRET: token("a PayPal client secret").optional(),
  PAYPAL_ENV: providerEnv,
  // Wise Platform API (personal or business API token) and the paying profile.
  WISE_API_TOKEN: token("a Wise API token").optional(),
  WISE_PROFILE_ID: integer({ min: 1, label: "a Wise profile id" }).optional(),
  WISE_ENV: providerEnv,
  // Xendit payouts to GCash (Philippines), paid in PHP at a set USD rate.
  XENDIT_SECRET_KEY: prefixed("xnd_", "a Xendit secret key").optional(),
  XENDIT_CALLBACK_TOKEN: token("a Xendit callback token").optional(),
  XENDIT_USD_PHP_RATE: positiveNumber.optional(),
  // Cloudflare R2
  R2_ACCOUNT_ID: token("a Cloudflare account id").optional(),
  R2_ACCESS_KEY_ID: token("an R2 access key id").optional(),
  R2_SECRET_ACCESS_KEY: token("an R2 secret access key").optional(),
  R2_BUCKET: z
    .string()
    .regex(
      /^[a-z0-9][a-z0-9-]{1,61}[a-z0-9]$/,
      "must be a bucket name (3-63 lowercase letters, digits, hyphens)"
    )
    .optional(),
  R2_PUBLIC_BASE_URL: httpUrl().optional(),
  // Any S3-compatible store instead of Cloudflare R2 (decision 13.48), e.g.
  // Backblaze B2 https://s3.us-west-004.backblazeb2.com; stands in for R2_ACCOUNT_ID.
  R2_ENDPOINT: httpUrl().optional(),
  // The store's signing region (B2: from its endpoint, e.g. us-west-004); default "auto" (R2).
  R2_REGION: z
    .string()
    .regex(/^[a-z0-9-]{2,32}$/, "must be a region name such as us-west-004")
    .optional(),
  // Extra origins allowed to serve media in the CSP (comma-separated); empty = any https host (decision 13.35).
  CSP_MEDIA_HOSTS: z.string().optional(),
  // Cron
  CRON_SECRET: longSecret(32).optional(),
  // Owner package (13.62): derives each package key; the site releases a key
  // only for the owner's authenticator code. Same value in .env.local.
  OWNER_PACKAGE_SECRET: longSecret(32).optional(),
  // Build
  SKIP_ENV_VALIDATION: z
    .string()
    .regex(/^(1|0|true|false)$/i, 'must be "1" or "0"')
    .transform((value) => value === "1" || value.toLowerCase() === "true")
    .default(false),
} satisfies Record<string, z.ZodType<unknown, string | undefined>>

export type EnvKey = keyof typeof FIELDS
export const ENV_KEYS = Object.keys(FIELDS) as EnvKey[]

type ParsedFields = { [K in EnvKey]: z.output<(typeof FIELDS)[K]> }

/** Typed server env. Invalid values read as unset; `validateEnvAtBoot` reports them. */
export type ServerEnv = Omit<ParsedFields, "APP_URL" | "AUTH_URL"> & {
  APP_URL: string
  AUTH_URL: string
}

/** Variables that carry credentials. Their values never appear in messages. */
export const SECRET_KEYS: readonly EnvKey[] = [
  "AUTH_SECRET",
  "AUTH_RESEND_KEY",
  "MONGODB_URI",
  "HF_CREDENTIALS",
  "HF_WEBHOOK_SECRET",
  "HF_WEBHOOK_SIGNING_SECRET",
  "PADDLE_API_KEY",
  "PADDLE_WEBHOOK_SECRET",
  "R2_ACCESS_KEY_ID",
  "R2_SECRET_ACCESS_KEY",
  "CRON_SECRET",
  "OWNER_PACKAGE_SECRET",
  "PAYOUT_SEAL_SECRET",
  "PAYPAL_CLIENT_SECRET",
  "WISE_API_TOKEN",
  "XENDIT_SECRET_KEY",
  "XENDIT_CALLBACK_TOKEN",
  "GOOGLE_API_KEY",
  "OPENAI_API_KEY",
  "ELEVENLABS_API_KEY",
  "BYTEPLUS_API_KEY",
  "TWILIO_AUTH_TOKEN",
]

type FeatureSpec = {
  label: string
  /** Every one of these must be set (and valid) for the feature to work. */
  required: readonly EnvKey[]
  /** Read by the feature but never required, even in production. */
  optional: readonly EnvKey[]
  /** A required key another (valid) key can stand in for. */
  alternatives?: Partial<Record<EnvKey, EnvKey>>
}

/** Feature groups. In development a missing group only disables that feature. */
export const FEATURES = {
  auth: {
    // In development an unset AUTH_RESEND_KEY selects the dev mail transport
    // (lib/email): links are logged and saved under .data/dev-mail.
    label: "Sign-in (Auth.js + Resend magic links)",
    required: ["AUTH_SECRET", "AUTH_RESEND_KEY"],
    // Google sign-in alone is enough to sign in (13.48).
    alternatives: { AUTH_RESEND_KEY: "AUTH_GOOGLE_SECRET" },
    optional: [
      "AUTH_GOOGLE_ID",
      "AUTH_GOOGLE_SECRET",
      "AUTH_URL",
      "EMAIL_FROM",
      "SIGNUP_BONUS_CREDITS",
      "ADMIN_EMAILS",
      "ADMIN_2FA_SESSION_HOURS",
      "MATURE_CONTENT_ENABLED",
      "SUPPORT_EMAIL",
      "SUPPORT_EMAILS",
      "OWNER_RECOVERY_EMAIL",
      "OWNER_PACKAGE_SECRET",
      "ADMIN_RECOVERY_PHONES",
      "TWILIO_ACCOUNT_SID",
      "TWILIO_AUTH_TOKEN",
      "TWILIO_VERIFY_SERVICE_SID",
      "TWILIO_MESSAGING_SERVICE_SID",
    ],
  },
  database: {
    label: "MongoDB",
    required: ["MONGODB_URI"],
    optional: ["MONGODB_DB"],
  },
  higgsfield: {
    label: "Higgsfield API",
    required: ["HF_CREDENTIALS"],
    optional: [
      "HF_API_BASE_URL",
      "HF_MAX_CONCURRENCY",
      "HF_EXPIRES_AFTER_SECONDS",
    ],
  },
  webhooks: {
    label: "Higgsfield webhooks (empty = reconcile-only)",
    required: ["HF_WEBHOOK_SECRET", "HF_WEBHOOK_BASE_URL"],
    optional: ["HF_WEBHOOK_SIGNING_SECRET"],
  },
  paddle: {
    // Paddle.js opens the checkout with the client-side token; the API key
    // creates transactions and customer portal sessions.
    label: "Paddle billing",
    required: [
      "PADDLE_API_KEY",
      "PADDLE_WEBHOOK_SECRET",
      "NEXT_PUBLIC_PADDLE_CLIENT_TOKEN",
      "PADDLE_PRICE_STARTER_MONTHLY",
      "PADDLE_PRICE_STARTER_ANNUAL",
      "PADDLE_PRICE_PLUS_MONTHLY",
      "PADDLE_PRICE_PLUS_ANNUAL",
      "PADDLE_PRICE_ULTRA_MONTHLY",
      "PADDLE_PRICE_ULTRA_ANNUAL",
      "PADDLE_PRICE_TOPUP_SMALL",
      "PADDLE_PRICE_TOPUP_MEDIUM",
      "PADDLE_PRICE_TOPUP_LARGE",
    ],
    optional: ["PADDLE_ENV"],
  },
  r2: {
    label: "Cloudflare R2 storage",
    required: [
      "R2_ACCOUNT_ID",
      "R2_ACCESS_KEY_ID",
      "R2_SECRET_ACCESS_KEY",
      "R2_BUCKET",
      "R2_PUBLIC_BASE_URL",
    ],
    optional: ["CSP_MEDIA_HOSTS", "R2_ENDPOINT", "R2_REGION"],
    // Another S3-compatible store (13.48) needs its endpoint, not an R2 account.
    alternatives: { R2_ACCOUNT_ID: "R2_ENDPOINT" },
  },
  cron: {
    label: "Reconciler cron",
    required: ["CRON_SECRET"],
    optional: [],
  },
} as const satisfies Record<string, FeatureSpec>

/**
 * Payout provider groups (decision 13.30), kept apart from FEATURES: each is
 * optional everywhere (never in PRODUCTION_FEATURES), boot does not warn
 * about them, and an unconfigured provider only hides its payout method
 * (lib/payouts/config.ts reads them).
 */
export const PAYOUT_FEATURES = {
  paypal: {
    label: "Affiliate payouts: PayPal",
    required: ["PAYPAL_CLIENT_ID", "PAYPAL_CLIENT_SECRET"],
    optional: ["PAYPAL_ENV", "PAYOUT_SEAL_SECRET"],
  },
  wise: {
    label: "Affiliate payouts: Wise",
    required: ["WISE_API_TOKEN", "WISE_PROFILE_ID"],
    optional: ["WISE_ENV"],
  },
  xendit: {
    label: "Affiliate payouts: GCash via Xendit",
    required: ["XENDIT_SECRET_KEY", "XENDIT_USD_PHP_RATE"],
    optional: ["XENDIT_CALLBACK_TOKEN", "PAYOUT_SEAL_SECRET"],
  },
} as const satisfies Record<string, FeatureSpec>

export type PayoutFeature = keyof typeof PAYOUT_FEATURES

/**
 * Direct provider groups (decision 13.33), kept apart from FEATURES like the
 * payout groups: each is optional everywhere (never in PRODUCTION_FEATURES),
 * boot never warns about them, and an unconfigured provider only hides its
 * models (lib/providers/config.ts).
 */
export const PROVIDER_FEATURES = {
  google: {
    label: "Google Gemini API (Nano Banana)",
    required: ["GOOGLE_API_KEY"],
    optional: ["GOOGLE_API_BASE_URL"],
  },
  openai: {
    label: "OpenAI API (GPT Image)",
    required: ["OPENAI_API_KEY"],
    optional: ["OPENAI_API_BASE_URL"],
  },
  elevenlabs: {
    label: "ElevenLabs API (speech, sound effects, music)",
    required: ["ELEVENLABS_API_KEY"],
    optional: ["ELEVENLABS_API_BASE_URL"],
  },
  byteplus: {
    label: "BytePlus ModelArk API (Seedream)",
    required: ["BYTEPLUS_API_KEY"],
    optional: ["BYTEPLUS_API_BASE_URL"],
  },
} as const satisfies Record<string, FeatureSpec>

export type ProviderFeature = keyof typeof PROVIDER_FEATURES

export type Feature = keyof typeof FEATURES
export const FEATURE_NAMES = Object.keys(FEATURES) as Feature[]

/**
 * Features a production boot refuses to start without. It grows with the
 * shipped code: Phase 2 adds auth and database, Phase 3 higgsfield, r2 and
 * cron, Phase 5 billing (Paddle since decision 13.39). `webhooks` never
 * joins it, because empty is the documented reconcile-only mode (brief
 * §11). Any other gap only warns.
 */
export const PRODUCTION_FEATURES: readonly Feature[] = [
  "auth",
  "database",
  "higgsfield",
  "r2",
  "cron",
  "paddle",
]

/**
 * URLs that allow plain http for loopback mocks in development and tests
 * only. In production they must be https: the API base carries the key, and
 * Higgsfield rejects non-https webhook URLs.
 */
export const PRODUCTION_HTTPS_ONLY: readonly EnvKey[] = [
  "HF_API_BASE_URL",
  "HF_WEBHOOK_BASE_URL",
  "GOOGLE_API_BASE_URL",
  "OPENAI_API_BASE_URL",
  "ELEVENLABS_API_BASE_URL",
  "BYTEPLUS_API_BASE_URL",
  "R2_ENDPOINT",
]

export type EnvIssue = { variable: EnvKey; message: string }

export type EnvParseResult = {
  env: ServerEnv
  /** Variables that are set but malformed. */
  issues: EnvIssue[]
  /** Required variables that are unset, per feature (invalid ones are in `issues`). */
  missing: Record<Feature, EnvKey[]>
  /** Features with every required variable set and valid. */
  configured: Record<Feature, boolean>
  /** Features that are not configured, in `FEATURES` order. */
  unconfigured: Feature[]
  /** True when APP_URL is unset and its environment's default origin is used. */
  appUrlDefaulted: boolean
}

/** Trimmed value, with empty or whitespace-only strings treated as unset. */
function readRaw(source: Record<string, string | undefined>, key: EnvKey) {
  const value = source[key]?.trim()
  return value ? value : undefined
}

/** `nodeEnv` (default `source.NODE_ENV`) only picks APP_URL's fallback. */
export function parseServerEnv(
  source: Record<string, string | undefined>,
  nodeEnv: string | undefined = source.NODE_ENV
): EnvParseResult {
  const issues: EnvIssue[] = []
  const values: Partial<Record<EnvKey, unknown>> = {}
  const present = new Set<EnvKey>()

  for (const key of ENV_KEYS) {
    const raw = readRaw(source, key)
    if (raw !== undefined) present.add(key)
    const parsed = FIELDS[key].safeParse(raw)
    if (parsed.success) {
      values[key] = parsed.data
      continue
    }
    // Only our own messages are surfaced, so values never leak into logs.
    const message = parsed.error.issues[0]?.message ?? "is invalid"
    issues.push({ variable: key, message })
    // An invalid value falls back to the default (or unset) so reads stay typed.
    const fallback = FIELDS[key].safeParse(undefined)
    values[key] = fallback.success ? fallback.data : undefined
  }

  if (nodeEnv === "production") {
    for (const key of PRODUCTION_HTTPS_ONLY) {
      const value = values[key]
      if (typeof value !== "string" || !value.startsWith("http:")) continue
      issues.push({
        variable: key,
        message: "must be an https:// URL in production",
      })
      const fallback = FIELDS[key].safeParse(undefined)
      values[key] = fallback.success ? fallback.data : undefined
    }
  }

  const parsed = values as ParsedFields
  const appUrl =
    parsed.APP_URL ?? (nodeEnv === "production" ? PRODUCTION_URL : DEV_APP_URL)
  const env: ServerEnv = {
    ...parsed,
    APP_URL: appUrl,
    AUTH_URL: parsed.AUTH_URL ?? appUrl,
  }
  const invalid = new Set(issues.map((issue) => issue.variable))

  const missing = {} as Record<Feature, EnvKey[]>
  const configured = {} as Record<Feature, boolean>
  for (const feature of FEATURE_NAMES) {
    const spec: FeatureSpec = FEATURES[feature]
    const ok = (key: EnvKey) => present.has(key) && !invalid.has(key)
    const stand = (key: EnvKey) => {
      const alt = spec.alternatives?.[key]
      return alt !== undefined && ok(alt)
    }
    missing[feature] = spec.required.filter(
      (key) => !present.has(key) && !stand(key)
    )
    configured[feature] = spec.required.every((key) => ok(key) || stand(key))
  }
  const unconfigured = FEATURE_NAMES.filter((feature) => !configured[feature])

  return {
    env,
    issues,
    missing,
    configured,
    unconfigured,
    appUrlDefaulted: parsed.APP_URL === undefined,
  }
}

/**
 * A multi-line report naming each bad or missing variable, or "" when there is
 * nothing to report. Pass `includeMissing: false` to report invalid values
 * only, or `features` to report the missing variables of those features only.
 */
export function describeEnvProblems(
  result: EnvParseResult,
  options: { includeMissing?: boolean; features?: readonly Feature[] } = {}
): string {
  const includeMissing = options.includeMissing ?? true
  const scope = options.features ?? FEATURE_NAMES
  const lines: string[] = []

  if (result.issues.length > 0) {
    lines.push("Invalid environment variables:")
    for (const issue of result.issues) {
      lines.push(`  - ${issue.variable} ${issue.message}`)
    }
  }

  const missingFeatures = includeMissing
    ? scope.filter((feature) => result.missing[feature].length > 0)
    : []
  if (missingFeatures.length > 0) {
    lines.push("Missing environment variables:")
    for (const feature of missingFeatures) {
      lines.push(
        `  - ${FEATURES[feature].label} [${feature}]: ${result.missing[feature].join(", ")}`
      )
    }
  }

  if (lines.length === 0) return ""
  lines.push("Set them in .env.local (see .env.example).")
  return lines.join("\n")
}
