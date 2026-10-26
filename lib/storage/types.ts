import type { MediaKind } from "@/generation/catalog/types"
import type { UploadTicket } from "@/generation/upload-contract"

/** A finished write. `head` holds the first bytes, for probing image dimensions. */
export type StoredObject = {
  key: string
  url: string
  bytes: number
  contentType: string
  head: Uint8Array
}

/**
 * A copy into storage. The stored Content-Type is always the one the key's
 * extension stands for (keys.ts), never what the source claims; a key
 * without a known media extension is refused.
 */
export type PutFromUrlInput = {
  key: string
  /** A Higgsfield output URL; never logged. */
  sourceUrl: string
  /** The output's kind: a source Content-Type of another kind is refused. */
  kind?: MediaKind
  /** Refuse larger sources. Defaults to MAX_OUTPUT_BYTES. */
  maxBytes?: number
  /** Aborts the download and the write (the caller's remaining budget). */
  signal?: AbortSignal
  /** No source bytes for this long aborts the copy. */
  idleTimeoutMs?: number
  /** Checked for the source URL and every redirect hop. */
  allowUrl?: (url: URL) => boolean | Promise<boolean>
}

/**
 * A write of bytes we already hold (a synchronous provider's answer,
 * decision 13.33). As with copies, the stored type is the key extension's.
 */
export type PutBytesInput = {
  key: string
  bytes: Uint8Array
  /** Aborts the write. */
  signal?: AbortSignal
}

export type PresignUploadInput = {
  key: string
  contentType: string
  /** The exact size the browser will PUT (Content-Length is signed). */
  bytes: number
  expiresInSeconds?: number
}

export type ObjectInfo = { bytes: number; contentType?: string }

/**
 * Media storage (decisions 3.9, 3.10, 13.19). R2 in production; a local
 * folder in development when R2 is not configured.
 */
export interface MediaStorage {
  readonly driver: "r2" | "local"
  /** Streams a remote file (a Higgsfield output) into storage at `key`. */
  putFromUrl(input: PutFromUrlInput): Promise<StoredObject>
  /** Writes bytes we hold (a provider's inline output) at `key`. */
  putBytes(input: PutBytesInput): Promise<StoredObject>
  /**
   * A presigned PUT in the template's UploadTicket shape, so
   * generation/upload.ts keeps working: the browser PUTs with exactly
   * `upload_headers` and no credentials. Content-Type and Content-Length
   * are part of the signature.
   */
  presignUpload(input: PresignUploadInput): Promise<UploadTicket>
  /** The public URL that serves `key`. */
  publicUrl(key: string): string
  /** The key behind one of our public URLs, or null for any other URL. */
  keyFromUrl(url: string): string | null
  /**
   * A short-lived signed GET URL, for a private bucket served through
   * `/media/{key}` (decision 13.49). Only the S3 driver has one.
   */
  presignDownload?(key: string, expiresInSeconds: number): Promise<string>
  /** Size and type of a stored object, or null when it does not exist. */
  statObject(key: string): Promise<ObjectInfo | null>
  /** Idempotent: deleting a missing object succeeds. */
  deleteObject(key: string): Promise<void>
}
