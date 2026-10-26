import { createHmac } from "node:crypto"

/**
 * Owner package keys (decision 13.62). Each package has a random id; its
 * AES-256 key is HMAC-SHA256(OWNER_PACKAGE_SECRET, id + owner email), so
 * the site can rebuild it without storing anything, and only for the
 * package's own owner. scripts/owner-install.mjs computes the same.
 */

export const PACKAGE_ID = /^[a-f0-9]{32}$/

export function packageKey(
  secret: string,
  packageId: string,
  ownerEmail: string
): Buffer {
  return createHmac("sha256", secret)
    .update(
      `artifix-owner-package-v2:${packageId}:${ownerEmail.trim().toLowerCase()}`
    )
    .digest()
}
