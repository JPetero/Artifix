import "server-only"

import { createHmac, randomUUID, timingSafeEqual } from "node:crypto"
import { createWriteStream } from "node:fs"
import { mkdir, rename, rm, stat } from "node:fs/promises"
import { dirname, join, resolve, sep } from "node:path"
import { Readable } from "node:stream"
import { pipeline } from "node:stream/promises"
import type { ReadableStream as NodeReadableStream } from "node:stream/web"

import type { UploadTicket } from "@/generation/upload-contract"

import { contentTypeForKey, isValidKey } from "./keys"
import {
  HEAD_BYTES,
  MAX_OUTPUT_BYTES,
  meter,
  openSource,
  StorageCopyError,
} from "./source"
import type {
  MediaStorage,
  ObjectInfo,
  PresignUploadInput,
  PutBytesInput,
  PutFromUrlInput,
  StoredObject,
} from "./types"

/**
 * Development storage, used only when R2 is not configured and never in
 * production (lib/storage/index.ts). Files live under `.data/media/{key}`
 * and are served by the dev-only `app/media/[...key]/route.ts`, which 404s
 * in production. A presigned PUT is a same-origin URL on that route,
 * `{APP_URL}/media/{key}?exp=…&sig=…`, where `sig` is an HMAC over the key,
 * the exact Content-Type, the exact Content-Length and the expiry, so the
 * route enforces the same conditions as an R2 presigned PUT.
 */

export const MEDIA_ROUTE = "/media"
const DEFAULT_EXPIRY_SECONDS = 15 * 60

export type LocalStorageOptions = {
  /** Folder that holds the files. */
  root: string
  /** The app origin (APP_URL). */
  baseUrl: string
  /** Signs upload URLs. */
  secret: string
  fetch?: typeof fetch
  now?: () => number
}

export type LocalObject = { path: string; bytes: number; contentType: string }

export type UploadSignature = {
  key: string
  contentType: string
  bytes: number
  exp: number
  sig: string
}

export interface LocalMediaStorage extends MediaStorage {
  readonly driver: "local"
  /** True when the signature matches and has not expired. */
  verifyUpload(signature: UploadSignature): boolean
  /** Writes a PUT body of exactly `bytes` bytes to `key`. */
  writeUpload(
    key: string,
    body: ReadableStream<Uint8Array>,
    bytes: number
  ): Promise<void>
  /** The file behind a key, or null. */
  readObject(key: string): Promise<LocalObject | null>
}

export function createLocalStorage(
  options: LocalStorageOptions
): LocalMediaStorage {
  const root = resolve(options.root)
  const baseUrl = options.baseUrl.replace(/\/+$/, "")
  const now = options.now ?? Date.now
  const prefix = `${baseUrl}${MEDIA_ROUTE}/`

  function pathOf(key: string): string {
    if (!isValidKey(key)) throw new StorageCopyError("invalid key")
    const full = resolve(join(root, ...key.split("/")))
    if (!full.startsWith(root + sep)) throw new StorageCopyError("invalid key")
    return full
  }

  function sign(
    key: string,
    contentType: string,
    bytes: number,
    exp: number
  ): string {
    return createHmac("sha256", options.secret)
      .update(`${key}\n${contentType}\n${bytes}\n${exp}`)
      .digest("hex")
  }

  async function writeStream(
    key: string,
    stream: ReadableStream<Uint8Array>
  ): Promise<void> {
    const target = pathOf(key)
    await mkdir(dirname(target), { recursive: true })
    const partial = `${target}.part-${randomUUID()}`
    try {
      await pipeline(
        Readable.fromWeb(stream as unknown as NodeReadableStream<Uint8Array>),
        createWriteStream(partial)
      )
      await rename(partial, target)
    } catch (caught) {
      await rm(partial, { force: true }).catch(() => undefined)
      throw caught instanceof StorageCopyError
        ? caught
        : new StorageCopyError("write failed")
    }
  }

  function publicUrl(key: string): string {
    if (!isValidKey(key)) throw new StorageCopyError("invalid key")
    return `${prefix}${key}`
  }

  return {
    driver: "local",

    async putFromUrl(input: PutFromUrlInput): Promise<StoredObject> {
      // The route serves the key extension's type; record exactly that.
      const contentType = contentTypeForKey(input.key)
      if (!isValidKey(input.key)) throw new StorageCopyError("invalid key")
      if (!contentType) throw new StorageCopyError("unsupported media type")
      const source = await openSource(input.sourceUrl, {
        ...(options.fetch ? { fetch: options.fetch } : {}),
        maxBytes: input.maxBytes ?? MAX_OUTPUT_BYTES,
        ...(input.signal ? { signal: input.signal } : {}),
        ...(input.idleTimeoutMs ? { idleTimeoutMs: input.idleTimeoutMs } : {}),
        ...(input.allowUrl ? { allowUrl: input.allowUrl } : {}),
        ...(input.kind ? { kind: input.kind } : {}),
      })
      const metered = meter(source.body, {
        maxBytes: input.maxBytes ?? MAX_OUTPUT_BYTES,
        expected: source.length,
      })
      await writeStream(input.key, metered.stream)
      const { bytes, head } = metered.result()
      return {
        key: input.key,
        url: publicUrl(input.key),
        bytes,
        contentType,
        head,
      }
    },

    async putBytes(input: PutBytesInput): Promise<StoredObject> {
      const contentType = contentTypeForKey(input.key)
      if (!isValidKey(input.key)) throw new StorageCopyError("invalid key")
      if (!contentType) throw new StorageCopyError("unsupported media type")
      if (input.bytes.byteLength > MAX_OUTPUT_BYTES)
        throw new StorageCopyError("source too large")
      input.signal?.throwIfAborted()
      const bytes = input.bytes
      await writeStream(
        input.key,
        new ReadableStream<Uint8Array>({
          start(controller) {
            controller.enqueue(bytes)
            controller.close()
          },
        })
      )
      return {
        key: input.key,
        url: publicUrl(input.key),
        bytes: input.bytes.byteLength,
        contentType,
        head: input.bytes.subarray(0, HEAD_BYTES),
      }
    },

    async presignUpload(input: PresignUploadInput): Promise<UploadTicket> {
      const exp =
        Math.floor(now() / 1000) +
        (input.expiresInSeconds ?? DEFAULT_EXPIRY_SECONDS)
      const sig = sign(input.key, input.contentType, input.bytes, exp)
      const url = new URL(publicUrl(input.key))
      url.searchParams.set("exp", String(exp))
      url.searchParams.set("sig", sig)
      return {
        upload_url: url.toString(),
        public_url: publicUrl(input.key),
        content_type: input.contentType,
        upload_headers: { "Content-Type": input.contentType },
      }
    },

    publicUrl,

    keyFromUrl(url: string): string | null {
      if (!url.startsWith(prefix)) return null
      const key = url.slice(prefix.length).split(/[?#]/)[0] ?? ""
      return isValidKey(key) ? key : null
    },

    async statObject(key: string): Promise<ObjectInfo | null> {
      try {
        const info = await stat(pathOf(key))
        if (!info.isFile()) return null
        const contentType = contentTypeForKey(key)
        return { bytes: info.size, ...(contentType ? { contentType } : {}) }
      } catch {
        return null
      }
    },

    async deleteObject(key: string): Promise<void> {
      await rm(pathOf(key), { force: true })
    },

    verifyUpload(signature: UploadSignature): boolean {
      if (!isValidKey(signature.key) || !/^[0-9a-f]{64}$/.test(signature.sig))
        return false
      if (!Number.isSafeInteger(signature.exp)) return false
      if (signature.exp < Math.floor(now() / 1000)) return false
      if (!Number.isSafeInteger(signature.bytes) || signature.bytes < 0)
        return false
      const expected = Buffer.from(
        sign(
          signature.key,
          signature.contentType,
          signature.bytes,
          signature.exp
        ),
        "hex"
      )
      const given = Buffer.from(signature.sig, "hex")
      return (
        expected.length === given.length && timingSafeEqual(expected, given)
      )
    },

    async writeUpload(
      key: string,
      body: ReadableStream<Uint8Array>,
      bytes: number
    ): Promise<void> {
      const metered = meter(body, { maxBytes: bytes, expected: bytes })
      await writeStream(key, metered.stream)
    },

    async readObject(key: string): Promise<LocalObject | null> {
      if (!isValidKey(key)) return null
      try {
        const path = pathOf(key)
        const info = await stat(path)
        if (!info.isFile()) return null
        return {
          path,
          bytes: info.size,
          contentType: contentTypeForKey(key) ?? "application/octet-stream",
        }
      } catch {
        return null
      }
    },
  }
}
