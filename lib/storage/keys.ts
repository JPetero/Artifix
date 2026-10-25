import "server-only"

import type { MediaKind } from "@/generation/catalog/types"

/**
 * Object keys (decision 3.9, brief §7):
 *
 * - outputs: `u/{userId}/{generationId}/{n}.{ext}` (n from 0, in output order)
 * - uploads: `u/{userId}/uploads/{uuid}.{ext}`
 *
 * Every key lives under its owner's `u/{userId}/` prefix, which is what
 * `isOwnedUrl` checks. Segments are restricted to a safe alphabet so a key
 * can never climb out of the local media folder or the bucket prefix.
 */

const USER_ID = /^[A-Za-z0-9_-]{1,64}$/
const SEGMENT = /^[A-Za-z0-9_-][A-Za-z0-9._-]{0,127}$/
const EXTENSION = /^[a-z0-9]{1,8}$/

const EXTENSION_BY_TYPE: Readonly<Record<string, string>> = {
  "image/jpeg": "jpg",
  "image/jpg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
  "image/gif": "gif",
  "image/avif": "avif",
  "video/mp4": "mp4",
  "video/quicktime": "mov",
  "video/webm": "webm",
  "audio/wav": "wav",
  "audio/x-wav": "wav",
  "audio/wave": "wav",
  "audio/mpeg": "mp3",
  "audio/mp3": "mp3",
  "audio/mp4": "m4a",
  "audio/aac": "aac",
  "audio/ogg": "ogg",
  "audio/flac": "flac",
}

const TYPE_BY_EXTENSION: Readonly<Record<string, string>> = {
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  png: "image/png",
  webp: "image/webp",
  gif: "image/gif",
  avif: "image/avif",
  mp4: "video/mp4",
  mov: "video/quicktime",
  webm: "video/webm",
  wav: "audio/wav",
  mp3: "audio/mpeg",
  m4a: "audio/mp4",
  aac: "audio/aac",
  ogg: "audio/ogg",
  flac: "audio/flac",
}

const DEFAULT_EXTENSION: Readonly<Record<MediaKind, string>> = {
  image: "png",
  video: "mp4",
  audio: "mp3",
}

export function userPrefix(userId: string): string {
  if (!USER_ID.test(userId)) throw new Error("Invalid user id for a key")
  return `u/${userId}/`
}

export function outputKey(
  userId: string,
  generationId: string,
  index: number,
  extension: string
): string {
  if (!Number.isSafeInteger(index) || index < 0)
    throw new Error("Invalid output index")
  return checked(
    `${userPrefix(userId)}${generationId}/${index}.${extension}`,
    extension
  )
}

export function uploadKey(
  userId: string,
  id: string,
  extension: string
): string {
  return checked(`${userPrefix(userId)}uploads/${id}.${extension}`, extension)
}

/** `u/{user}/{folder}/{file}` with safe segments only. */
export function isValidKey(key: string): boolean {
  const parts = key.split("/")
  return (
    parts.length === 4 &&
    parts[0] === "u" &&
    USER_ID.test(parts[1]!) &&
    parts.slice(2).every((part) => SEGMENT.test(part) && !part.includes(".."))
  )
}

/** `Content-Type` without parameters, lower-cased; undefined when absent or malformed. */
export function normalizeContentType(
  value: string | null | undefined
): string | undefined {
  const type = value?.split(";")[0]?.trim().toLowerCase()
  return type && /^[a-z]+\/[a-z0-9.+-]+$/.test(type) ? type : undefined
}

/** The media type a stored key's extension stands for. */
export function contentTypeForKey(key: string): string | undefined {
  const extension = key.split(".").pop()?.toLowerCase()
  return extension ? TYPE_BY_EXTENSION[extension] : undefined
}

/**
 * The extension for a stored object: from its content type, else the source
 * URL's extension, else the kind's default.
 */
export function extensionFor(
  contentType: string | undefined,
  sourceUrl?: string,
  kind?: MediaKind
): string {
  const fromType = contentType ? EXTENSION_BY_TYPE[contentType] : undefined
  if (fromType) return fromType
  if (sourceUrl) {
    try {
      const last = new URL(sourceUrl).pathname.split("/").pop() ?? ""
      const extension = last.includes(".")
        ? last.split(".").pop()?.toLowerCase()
        : undefined
      if (extension && TYPE_BY_EXTENSION[extension])
        return extension === "jpeg" ? "jpg" : extension
    } catch {
      // Fall through to the kind's default.
    }
  }
  return kind ? DEFAULT_EXTENSION[kind] : "bin"
}

/** The media type for a key we are about to write, when none was given. */
export function contentTypeForExtension(extension: string): string | undefined {
  return TYPE_BY_EXTENSION[extension]
}

/**
 * The extension for a stored output: as extensionFor, but always one of our
 * media extensions of the output's own kind (an image is never stored as
 * `.mp4`, nor anything as `.html`). The stored Content-Type is then the
 * extension's type, never what the source claims (decision 13.26).
 */
export function outputExtension(
  contentType: string | undefined,
  sourceUrl: string | undefined,
  kind: MediaKind
): string {
  const extension = extensionFor(contentType, sourceUrl, kind)
  return TYPE_BY_EXTENSION[extension]?.startsWith(`${kind}/`)
    ? extension
    : DEFAULT_EXTENSION[kind]
}

/** Generic binary types a CDN may send for media. */
const GENERIC_SOURCE_TYPES: ReadonlySet<string> = new Set([
  "application/octet-stream",
  "binary/octet-stream",
])
const KIND_SOURCE_TYPES: Readonly<Record<MediaKind, ReadonlySet<string>>> = {
  image: new Set(),
  video: new Set(["application/mp4"]),
  audio: new Set(["application/ogg"]),
}

/**
 * True when a copy source's Content-Type can be media of `kind`: absent, a
 * generic binary type, or `{kind}/*`. An HTML error page (or any other
 * non-media type) answered with a 200 is refused.
 */
export function acceptsSourceType(
  type: string | undefined,
  kind: MediaKind
): boolean {
  if (!type || GENERIC_SOURCE_TYPES.has(type)) return true
  return type.startsWith(`${kind}/`) || KIND_SOURCE_TYPES[kind].has(type)
}

function checked(key: string, extension: string): string {
  if (!EXTENSION.test(extension) || !isValidKey(key))
    throw new Error("Invalid storage key")
  return key
}
