import "server-only"

import {
  describeEnvProblems,
  FEATURES,
  parseServerEnv,
  PRODUCTION_FEATURES,
  type EnvKey,
  type EnvParseResult,
  type Feature,
  type ServerEnv,
} from "./env-schema"

export type { EnvKey, EnvParseResult, Feature, ServerEnv } from "./env-schema"

/** A missing or malformed server setting. The message names variables, never values. */
export class ConfigError extends Error {
  constructor(message: string) {
    super(message)
    this.name = "ConfigError"
  }
}

let cached: EnvParseResult | undefined
let warned = false

function result(): EnvParseResult {
  cached ??= parseServerEnv(process.env)
  return cached
}

/** Parsed env, read once per process. Invalid values read as unset. */
export function getEnv(): ServerEnv {
  return result().env
}

/** Drops the cached parse so the next read sees `process.env` again (tests, scripts). */
export function resetEnvCache(): void {
  cached = undefined
  warned = false
}

type RequiredValues<K extends EnvKey> = { [P in K]: NonNullable<ServerEnv[P]> }

/** The named values, or a ConfigError naming every one that is unset or invalid. */
export function requireEnv<K extends EnvKey>(...keys: K[]): RequiredValues<K> {
  const { env, issues } = result()
  const invalid = new Set(issues.map((issue) => issue.variable))
  const bad = keys.filter((key) => env[key] === undefined || invalid.has(key))
  if (bad.length > 0) {
    const missing = bad.filter((key) => !invalid.has(key))
    const malformed = bad.filter((key) => invalid.has(key))
    const parts = [
      missing.length > 0 ? `Missing ${missing.join(", ")}.` : "",
      malformed.length > 0 ? `Invalid ${malformed.join(", ")}.` : "",
    ].filter(Boolean)
    const them = bad.length === 1 ? "it" : "them"
    throw new ConfigError(
      `${parts.join(" ")} Set ${them} in .env.local (see .env.example).`
    )
  }
  const values = {} as RequiredValues<K>
  for (const key of keys) values[key] = env[key] as RequiredValues<K>[K]
  return values
}

/** True in a production build or boot (`NODE_ENV=production`), which Next inlines. */
export function isProduction(): boolean {
  return process.env.NODE_ENV === "production"
}

/** Both halves of the Google OAuth client are set (decision 13.48). */
export function isGoogleSignInConfigured(): boolean {
  const env = getEnv()
  return Boolean(env.AUTH_GOOGLE_ID && env.AUTH_GOOGLE_SECRET)
}

/** True when every required variable of the feature is set and valid. */
export function isFeatureConfigured(feature: Feature): boolean {
  return result().configured[feature]
}

type BootOptions = {
  /** Defaults to `process.env`, through the shared cache. */
  source?: Record<string, string | undefined>
  /** Defaults to `process.env.NODE_ENV`. */
  nodeEnv?: string
  warn?: (message: string) => void
  /** Defaults to PRODUCTION_FEATURES, the features the shipped code needs. */
  requiredInProduction?: readonly Feature[]
}

/**
 * Called once from `instrumentation.ts`. Invalid values always throw. In
 * production a missing variable of a required feature (PRODUCTION_FEATURES)
 * throws; SKIP_ENV_VALIDATION=1, for CI builds, skips that check and the
 * warnings. Otherwise one warning lists the features that stay off.
 */
export function validateEnvAtBoot(options: BootOptions = {}): EnvParseResult {
  const nodeEnv = options.nodeEnv ?? process.env.NODE_ENV
  const parsed = options.source
    ? parseServerEnv(options.source, nodeEnv)
    : result()
  const warn = options.warn ?? ((message: string) => console.warn(message))
  const production = nodeEnv === "production"

  if (parsed.issues.length > 0) {
    throw new ConfigError(
      describeEnvProblems(parsed, { includeMissing: false })
    )
  }
  if (parsed.env.SKIP_ENV_VALIDATION) return parsed

  const required = (options.requiredInProduction ?? PRODUCTION_FEATURES).filter(
    (feature) => !parsed.configured[feature]
  )
  if (production && required.length > 0) {
    throw new ConfigError(describeEnvProblems(parsed, { features: required }))
  }

  const notes: string[] = []
  if (parsed.unconfigured.length > 0) {
    const list = parsed.unconfigured
      .map((feature) => `${feature} (${parsed.missing[feature].join(", ")})`)
      .join("; ")
    notes.push(`these features stay off: ${list}`)
  }
  if (production && parsed.appUrlDefaulted)
    notes.push(`APP_URL is unset, so links use ${parsed.env.APP_URL}`)
  if (notes.length > 0 && (options.source || !warned)) {
    if (!options.source) warned = true
    warn(
      `[env] Not configured yet: ${notes.join("; ")}. Set them in .env.local (see .env.example).`
    )
  }
  return parsed
}

/** Feature labels, re-exported for admin and status pages. */
export { FEATURES }
