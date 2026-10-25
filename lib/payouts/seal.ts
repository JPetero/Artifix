import "server-only"

import {
  createCipheriv,
  createDecipheriv,
  hkdfSync,
  randomBytes,
} from "node:crypto"

import { getEnv } from "@/lib/env"

/**
 * Seals the few payout details a provider needs on every payout (a PayPal
 * email, a GCash number) with AES-256-GCM, keyed from PAYOUT_SEAL_SECRET
 * (or AUTH_SECRET). Card and bank numbers never reach us at all.
 */

/** Separate keys per purpose (HKDF info): payout details, admin TOTP secrets. */
export type SealPurpose = "payout-details-v1" | "admin-totp-v1"

function key(purpose: SealPurpose): Buffer {
  const secret = getEnv().PAYOUT_SEAL_SECRET ?? getEnv().AUTH_SECRET
  if (!secret) throw new Error("PAYOUT_SEAL_SECRET or AUTH_SECRET is required")
  return Buffer.from(hkdfSync("sha256", secret, "artifix-payouts", purpose, 32))
}

export function seal(
  values: Record<string, string>,
  purpose: SealPurpose = "payout-details-v1"
): string {
  const iv = randomBytes(12)
  const cipher = createCipheriv("aes-256-gcm", key(purpose), iv)
  const body = Buffer.concat([
    cipher.update(JSON.stringify(values), "utf8"),
    cipher.final(),
  ])
  const tag = cipher.getAuthTag()
  return ["v1", iv, tag, body]
    .map((part) =>
      typeof part === "string" ? part : part.toString("base64url")
    )
    .join(".")
}

export function unseal(
  sealed: string,
  purpose: SealPurpose = "payout-details-v1"
): Record<string, string> {
  const [version, iv, tag, body] = sealed.split(".")
  if (version !== "v1" || !iv || !tag || !body) throw new Error("bad seal")
  const decipher = createDecipheriv(
    "aes-256-gcm",
    key(purpose),
    Buffer.from(iv, "base64url")
  )
  decipher.setAuthTag(Buffer.from(tag, "base64url"))
  const text = Buffer.concat([
    decipher.update(Buffer.from(body, "base64url")),
    decipher.final(),
  ]).toString("utf8")
  const parsed = JSON.parse(text) as unknown
  const out: Record<string, string> = {}
  if (parsed && typeof parsed === "object")
    for (const [k, v] of Object.entries(parsed))
      if (typeof v === "string") out[k] = v
  return out
}
