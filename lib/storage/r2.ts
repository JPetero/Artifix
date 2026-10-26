import "server-only"

import { Readable } from "node:stream"
import type { ReadableStream as NodeReadableStream } from "node:stream/web"

import {
  DeleteObjectCommand,
  GetObjectCommand,
  HeadObjectCommand,
  PutObjectCommand,
  S3Client,
  S3ServiceException,
} from "@aws-sdk/client-s3"
import { Upload } from "@aws-sdk/lib-storage"
import { getSignedUrl } from "@aws-sdk/s3-request-presigner"

import type { UploadTicket } from "@/generation/upload-contract"

import { contentTypeForKey, isValidKey, normalizeContentType } from "./keys"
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
 * Cloudflare R2 through its S3 API (brief stack, decision 3.9):
 * endpoint `https://{R2_ACCOUNT_ID}.r2.cloudflarestorage.com`, bucket
 * R2_BUCKET, public URLs `{R2_PUBLIC_BASE_URL}/{key}`.
 *
 * - Copies stream the source straight into PutObject when it sends a
 *   Content-Length (S3 needs the length up front); a source without one
 *   goes through a multipart upload (`@aws-sdk/lib-storage`), so at most
 *   UPLOAD_QUEUE × UPLOAD_PART_BYTES of it sits in memory.
 * - The stored Content-Type is the key extension's (keys.ts), never the
 *   source's. Every request is bounded: the caller's AbortSignal for copies,
 *   OBJECT_CALL_TIMEOUT_MS for head and delete, and the handler's own
 *   connection and request timeouts (decision 13.26).
 * - Presigned PUTs sign `content-type` and `content-length` (the S3
 *   presigner leaves content-type unsigned by default), so the browser can
 *   only PUT exactly the declared type and size; the size caps come from
 *   generation/upload-contract.ts.
 * - Checksums are computed only when an operation requires them: the SDK's
 *   default CRC32 trailers would end up in presigned URLs, which a plain
 *   browser PUT cannot satisfy.
 * - The bucket needs a CORS rule allowing PUT with Content-Type from the
 *   app origin (Phase 8 deploy checklist).
 */

const DEFAULT_EXPIRY_SECONDS = 15 * 60
/** Head and delete calls. */
const OBJECT_CALL_TIMEOUT_MS = 15_000
const CONNECTION_TIMEOUT_MS = 10_000
/** No single R2 request outlives the longest copy (COPY_MAX_MS is 270 s). */
const REQUEST_TIMEOUT_MS = 280_000
const UPLOAD_PART_BYTES = 8 * 1024 * 1024
const UPLOAD_QUEUE = 2
const CACHE_CONTROL = "public, max-age=31536000, immutable"

export type R2StorageOptions = {
  accountId: string
  accessKeyId: string
  secretAccessKey: string
  bucket: string
  publicBaseUrl: string
  /** For the source download only (the S3 client has its own transport). */
  fetch?: typeof fetch
  /** Another S3-compatible store (R2_ENDPOINT, decision 13.48); tests too. */
  endpoint?: string
  /** Its signing region (R2_REGION); R2 uses "auto". */
  region?: string
}

export function createR2Storage(options: R2StorageOptions): MediaStorage {
  const client = new S3Client({
    region: options.region ?? "auto",
    endpoint:
      options.endpoint ??
      `https://${options.accountId}.r2.cloudflarestorage.com`,
    forcePathStyle: true,
    credentials: {
      accessKeyId: options.accessKeyId,
      secretAccessKey: options.secretAccessKey,
    },
    requestChecksumCalculation: "WHEN_REQUIRED",
    responseChecksumValidation: "WHEN_REQUIRED",
    // Without these the SDK waits forever on a stuck connection or request.
    requestHandler: {
      connectionTimeout: CONNECTION_TIMEOUT_MS,
      requestTimeout: REQUEST_TIMEOUT_MS,
      throwOnRequestTimeout: true,
    },
  })
  const bucket = options.bucket
  const base = options.publicBaseUrl.replace(/\/+$/, "")
  const prefix = `${base}/`

  function publicUrl(key: string): string {
    if (!isValidKey(key)) throw new StorageCopyError("invalid key")
    return `${prefix}${key}`
  }

  return {
    driver: "r2",

    async putFromUrl(input: PutFromUrlInput): Promise<StoredObject> {
      if (!isValidKey(input.key)) throw new StorageCopyError("invalid key")
      const contentType = contentTypeForKey(input.key)
      if (!contentType) throw new StorageCopyError("unsupported media type")
      const maxBytes = input.maxBytes ?? MAX_OUTPUT_BYTES
      const signal = input.signal
      const source = await openSource(input.sourceUrl, {
        ...(options.fetch ? { fetch: options.fetch } : {}),
        maxBytes,
        ...(signal ? { signal } : {}),
        ...(input.idleTimeoutMs ? { idleTimeoutMs: input.idleTimeoutMs } : {}),
        ...(input.allowUrl ? { allowUrl: input.allowUrl } : {}),
        ...(input.kind ? { kind: input.kind } : {}),
      })
      const metered = meter(source.body, {
        maxBytes,
        expected: source.length,
      })
      const body = Readable.fromWeb(
        metered.stream as unknown as NodeReadableStream<Uint8Array>
      )
      const params = {
        Bucket: bucket,
        Key: input.key,
        Body: body,
        ContentType: contentType,
        CacheControl: CACHE_CONTROL,
      }

      try {
        if (source.length !== null) {
          await client.send(
            new PutObjectCommand({ ...params, ContentLength: source.length }),
            signal ? { abortSignal: signal } : {}
          )
        } else {
          // No length up front: upload in parts instead of buffering it all.
          const abortController = new AbortController()
          const abort = () => abortController.abort()
          signal?.addEventListener("abort", abort, { once: true })
          try {
            await new Upload({
              client,
              params,
              partSize: UPLOAD_PART_BYTES,
              queueSize: UPLOAD_QUEUE,
              leavePartsOnError: false,
              abortController,
            }).done()
          } finally {
            signal?.removeEventListener("abort", abort)
          }
        }
      } catch (caught) {
        body.destroy()
        throw caught instanceof StorageCopyError
          ? caught
          : new StorageCopyError(`R2 write failed (${errorName(caught)})`)
      }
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
      if (!isValidKey(input.key)) throw new StorageCopyError("invalid key")
      const contentType = contentTypeForKey(input.key)
      if (!contentType) throw new StorageCopyError("unsupported media type")
      if (input.bytes.byteLength > MAX_OUTPUT_BYTES)
        throw new StorageCopyError("source too large")
      try {
        await client.send(
          new PutObjectCommand({
            Bucket: bucket,
            Key: input.key,
            Body: input.bytes,
            ContentLength: input.bytes.byteLength,
            ContentType: contentType,
            CacheControl: CACHE_CONTROL,
          }),
          input.signal ? { abortSignal: input.signal } : {}
        )
      } catch (caught) {
        throw new StorageCopyError(`R2 write failed (${errorName(caught)})`)
      }
      return {
        key: input.key,
        url: publicUrl(input.key),
        bytes: input.bytes.byteLength,
        contentType,
        head: input.bytes.subarray(0, HEAD_BYTES),
      }
    },

    async presignUpload(input: PresignUploadInput): Promise<UploadTicket> {
      if (!isValidKey(input.key)) throw new StorageCopyError("invalid key")
      const uploadUrl = await getSignedUrl(
        client,
        new PutObjectCommand({
          Bucket: bucket,
          Key: input.key,
          ContentType: input.contentType,
          ContentLength: input.bytes,
        }),
        {
          expiresIn: input.expiresInSeconds ?? DEFAULT_EXPIRY_SECONDS,
          signableHeaders: new Set(["content-type", "content-length"]),
        }
      )
      return {
        upload_url: uploadUrl,
        public_url: publicUrl(input.key),
        content_type: input.contentType,
        // The browser sets Content-Length from the file itself (it is a
        // forbidden request header), and it must equal the signed size.
        upload_headers: { "Content-Type": input.contentType },
      }
    },

    publicUrl,

    keyFromUrl(url: string): string | null {
      if (!url.startsWith(prefix)) return null
      const key = url.slice(prefix.length).split(/[?#]/)[0] ?? ""
      return isValidKey(key) ? key : null
    },

    async presignDownload(
      key: string,
      expiresInSeconds: number
    ): Promise<string> {
      if (!isValidKey(key)) throw new StorageCopyError("invalid key")
      return getSignedUrl(
        client,
        new GetObjectCommand({ Bucket: bucket, Key: key }),
        { expiresIn: expiresInSeconds }
      )
    },

    async statObject(key: string): Promise<ObjectInfo | null> {
      if (!isValidKey(key)) return null
      try {
        const head = await client.send(
          new HeadObjectCommand({ Bucket: bucket, Key: key }),
          { abortSignal: AbortSignal.timeout(OBJECT_CALL_TIMEOUT_MS) }
        )
        const contentType = normalizeContentType(head.ContentType)
        return {
          bytes: head.ContentLength ?? 0,
          ...(contentType ? { contentType } : {}),
        }
      } catch (caught) {
        if (
          caught instanceof S3ServiceException &&
          (caught.$metadata.httpStatusCode === 404 ||
            caught.name === "NotFound")
        )
          return null
        throw new StorageCopyError(`R2 head failed (${errorName(caught)})`)
      }
    },

    async deleteObject(key: string): Promise<void> {
      if (!isValidKey(key)) return
      try {
        await client.send(
          new DeleteObjectCommand({ Bucket: bucket, Key: key }),
          { abortSignal: AbortSignal.timeout(OBJECT_CALL_TIMEOUT_MS) }
        )
      } catch (caught) {
        throw new StorageCopyError(`R2 delete failed (${errorName(caught)})`)
      }
    },
  }
}

function errorName(caught: unknown): string {
  return caught instanceof Error ? caught.name : typeof caught
}
