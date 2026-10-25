import type { MediaKind } from "./catalog/types"

const CONTENT_TYPES = new Set([
  "image/jpeg",
  "image/jpg",
  "image/png",
  "image/webp",
  "image/gif",
  "audio/wav",
  "audio/x-wav",
  "video/mp4",
])

export type UploadTicket = {
  upload_url: string
  public_url: string
  content_type: string
  upload_headers: Record<string, string>
}

export function requireUploadContentType(value: unknown): string {
  if (typeof value !== "string" || !CONTENT_TYPES.has(value)) {
    throw new Error(
      "Unsupported file type. Use JPEG, PNG, WebP, GIF, MP4, or WAV."
    )
  }
  return value
}

/**
 * Our own size limits (brief §3): the upload endpoint documents none, and the
 * strictest documented model inputs are 10 MB images and 200 MB videos. The
 * storage presign signs the exact Content-Length (decision 13.19), so the PUT
 * can carry no more than what was checked here.
 */
export const MAX_UPLOAD_BYTES: Readonly<Record<MediaKind, number>> = {
  image: 10 * 1024 * 1024,
  video: 200 * 1024 * 1024,
  audio: 50 * 1024 * 1024,
}

export function requireUploadSize(kind: MediaKind, bytes: number): number {
  const max = MAX_UPLOAD_BYTES[kind]
  if (!Number.isSafeInteger(bytes) || bytes < 0 || bytes > max)
    throw new Error(
      `This ${kind} is too large. The limit is ${max / (1024 * 1024)} MB.`
    )
  return bytes
}

export function mediaKindFromMime(contentType: string): MediaKind {
  requireUploadContentType(contentType)
  if (contentType.startsWith("audio/")) return "audio"
  return contentType.startsWith("video/") ? "video" : "image"
}

export function parseUploadTicket(
  value: unknown,
  contentType: string
): UploadTicket {
  const invalid = () =>
    new Error("Invalid upload response from storage. Try again.")
  if (!value || typeof value !== "object" || Array.isArray(value))
    throw invalid()
  const data = value as Record<string, unknown>
  if (
    !isHttpsUrl(data.upload_url) ||
    !isHttpsUrl(data.public_url) ||
    data.content_type !== contentType
  )
    throw invalid()
  if (
    !data.upload_headers ||
    typeof data.upload_headers !== "object" ||
    Array.isArray(data.upload_headers)
  )
    throw invalid()
  const entries = Object.entries(data.upload_headers)
  if (
    entries.some(
      ([name, header]) =>
        typeof header !== "string" || /^(authorization|cookie)$/i.test(name)
    )
  )
    throw invalid()
  const headers = Object.fromEntries(entries) as Record<string, string>
  try {
    if (new Headers(headers).get("content-type") !== contentType)
      throw invalid()
  } catch {
    throw invalid()
  }
  return {
    upload_url: data.upload_url,
    public_url: data.public_url,
    content_type: contentType,
    upload_headers: headers,
  }
}

const LOOPBACK_HOSTS = new Set(["localhost", "127.0.0.1", "[::1]"])

/**
 * https, or (outside production only) plain http on a loopback host: the
 * development media store and the local Higgsfield mock serve from
 * localhost (lib/storage/local.ts). Production tickets are R2 presigned
 * URLs, always https. Next inlines NODE_ENV in server and browser bundles.
 */
function isHttpsUrl(value: unknown): value is string {
  if (typeof value !== "string") return false
  try {
    const url = new URL(value)
    if (url.username || url.password) return false
    if (url.protocol === "https:") return true
    return (
      process.env.NODE_ENV !== "production" &&
      url.protocol === "http:" &&
      LOOPBACK_HOSTS.has(url.hostname)
    )
  } catch {
    return false
  }
}
