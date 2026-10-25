import "server-only"

import { createHmac, randomBytes } from "node:crypto"
import { join } from "node:path"

import { getEnv, isFeatureConfigured, isProduction } from "@/lib/env"

import { userPrefix } from "./keys"
import { createLocalStorage, type LocalMediaStorage } from "./local"
import { createR2Storage } from "./r2"
import type { MediaStorage } from "./types"

export type { MediaStorage, StoredObject } from "./types"
export { StorageCopyError } from "./source"

/**
 * The media store (decisions 3.9, 13.19, 13.22): Cloudflare R2 whenever the
 * `r2` feature is configured, which production requires
 * (PRODUCTION_FEATURES). In development without R2, a local folder
 * (`.data/media`) served by the dev-only `/media/...` route stands in.
 */

export class StorageUnavailableError extends Error {
  constructor() {
    super("Media storage is not configured.")
    this.name = "StorageUnavailableError"
  }
}

let cached: { signature: string; storage: MediaStorage } | undefined
/** Signs local upload URLs when AUTH_SECRET is unset (uploads need a session anyway). */
let processSecret: string | undefined

export function storageDriver(): "r2" | "local" | null {
  if (isFeatureConfigured("r2")) return "r2"
  return isProduction() ? null : "local"
}

/** The configured store. Throws StorageUnavailableError in production without R2. */
export function getStorage(): MediaStorage {
  const env = getEnv()
  const driver = storageDriver()
  if (!driver) throw new StorageUnavailableError()
  const signature =
    driver === "r2"
      ? [
          "r2",
          env.R2_ACCOUNT_ID,
          env.R2_ENDPOINT,
          env.R2_REGION,
          env.R2_ACCESS_KEY_ID,
          env.R2_BUCKET,
          env.R2_PUBLIC_BASE_URL,
        ].join("|")
      : ["local", env.APP_URL, process.cwd(), Boolean(env.AUTH_SECRET)].join(
          "|"
        )
  if (cached?.signature === signature) return cached.storage
  const storage =
    driver === "r2"
      ? createR2Storage({
          accountId: env.R2_ACCOUNT_ID ?? "",
          // Any S3-compatible store (decision 13.48), e.g. Backblaze B2.
          endpoint: env.R2_ENDPOINT,
          region: env.R2_REGION,
          accessKeyId: env.R2_ACCESS_KEY_ID!,
          secretAccessKey: env.R2_SECRET_ACCESS_KEY!,
          bucket: env.R2_BUCKET!,
          publicBaseUrl: env.R2_PUBLIC_BASE_URL!,
        })
      : createLocalStorage({
          root: localMediaRoot(),
          baseUrl: env.APP_URL,
          secret: localSecret(env.AUTH_SECRET),
        })
  cached = { signature, storage }
  return storage
}

/** The local store, when it is the active one (development without R2). */
export function getLocalStorage(): LocalMediaStorage | null {
  if (storageDriver() !== "local") return null
  const storage = getStorage()
  return storage.driver === "local" ? (storage as LocalMediaStorage) : null
}

/** Where the local driver keeps files: `.data/media` in the working directory. */
export function localMediaRoot(): string {
  return join(/* turbopackIgnore: true */ process.cwd(), ".data", "media")
}

/**
 * True when `url` is one of our storage URLs under the user's own
 * `u/{userId}/` prefix (uploads and outputs alike).
 */
export function isOwnedUrl(url: string, userId: string): boolean {
  let prefix: string
  try {
    prefix = userPrefix(userId)
  } catch {
    return false
  }
  let storage: MediaStorage
  try {
    storage = getStorage()
  } catch {
    return false
  }
  const key = storage.keyFromUrl(url)
  return key !== null && key.startsWith(prefix)
}

function localSecret(authSecret: string | undefined): string {
  if (authSecret)
    return createHmac("sha256", authSecret)
      .update("artifix:local-media-upload")
      .digest("hex")
  processSecret ??= randomBytes(32).toString("hex")
  return processSecret
}
