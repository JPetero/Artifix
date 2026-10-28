import { createHash, randomBytes } from "node:crypto"

/**
 * Personal API keys (decision 13.73): key material, shared by the server
 * actions, the MCP endpoint and the tests. No database, no env. Server
 * code only (node:crypto); client components import ./rules instead.
 *
 * A key is `afx_` followed by 32 random bytes in base64url (43 characters).
 * Only its SHA-256 hash is stored, plus a short visible prefix
 * (`afx_` + 8 characters) so the owner can tell keys apart. The full key is
 * shown once, at creation, and never logged.
 */

export const API_KEY_PREFIX = "afx_"
const KEY_BYTES = 32
/** base64url of 32 bytes, without padding. */
const KEY_BODY_LENGTH = 43
const VISIBLE_LENGTH = API_KEY_PREFIX.length + 8

const KEY_PATTERN = new RegExp(
  `^${API_KEY_PREFIX}[A-Za-z0-9_-]{${KEY_BODY_LENGTH}}$`
)

export type NewApiKey = {
  /** The full key: shown once, never stored. */
  key: string
  /** What the list shows, e.g. `afx_Ab12Cd34`. */
  prefix: string
  /** SHA-256 of the full key, lower-case hex. */
  hash: string
}

/** A fresh key with its display prefix and hash. */
export function generateApiKey(): NewApiKey {
  const key = `${API_KEY_PREFIX}${randomBytes(KEY_BYTES).toString("base64url")}`
  return { key, prefix: keyPrefix(key), hash: hashApiKey(key) }
}

/** SHA-256 of the key, lower-case hex (64 characters). */
export function hashApiKey(key: string): string {
  return createHash("sha256").update(key, "utf8").digest("hex")
}

/** The visible part of a key: `afx_` and its first 8 characters. */
export function keyPrefix(key: string): string {
  return key.slice(0, VISIBLE_LENGTH)
}

/** True when `value` has the shape of an Artifix key (checked before any lookup). */
export function isApiKeyFormat(value: string): boolean {
  return KEY_PATTERN.test(value)
}

/**
 * The key from an `Authorization: Bearer afx_…` header, or null when the
 * header is missing, uses another scheme or does not hold a key.
 */
export function bearerKey(header: string | null | undefined): string | null {
  if (!header) return null
  const match = /^Bearer[ \t]+(\S+)[ \t]*$/i.exec(header.trim())
  const token = match?.[1]
  return token && isApiKeyFormat(token) ? token : null
}

export {
  API_KEY_CAP_CODE,
  capReachedMessage,
  checkMonthlyCap,
  KEY_NAME_MAX,
  MAX_ACTIVE_KEYS,
  MAX_MONTHLY_CAP,
  monthStart,
  validateKeyName,
  validateMonthlyCap,
} from "./rules"
export type { CapCheck, Check } from "./rules"
