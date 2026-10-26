import { createReadStream } from "node:fs"
import { Readable } from "node:stream"

import { getEnv, isProduction } from "@/lib/env"
import { getLocalStorage, getStorage, storageDriver } from "@/lib/storage"
import { isValidKey, normalizeContentType } from "@/lib/storage/keys"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

/**
 * The development media store (lib/storage/local.ts), only while R2 is not
 * configured and never in production, where it answers 404:
 *
 * - GET / HEAD `/media/{key}`: the file, with single-range support so video
 *   seeks work. Public, like R2 public URLs (keys carry random ids).
 * - PUT `/media/{key}?exp=&sig=`: a presigned upload. The signature covers
 *   the key, the exact Content-Type, the exact Content-Length and the
 *   expiry, the same conditions an R2 presigned PUT enforces.
 *
 * With a private S3-compatible bucket (Backblaze B2 without a payment
 * history, decision 13.49), R2_PUBLIC_BASE_URL is `{APP_URL}/media` and
 * GET / HEAD answer a redirect to a signed GET URL: the bytes come straight
 * from the bucket, and range requests go there too. Keys carry random ids,
 * so this is as public as a public bucket would be.
 */

/** The signed URL lives longer than the browser may cache the redirect. */
const SIGNED_GET_SECONDS = 60 * 60
const REDIRECT_CACHE_SECONDS = 50 * 60

type Context = { params: Promise<{ key: string[] }> }

export async function GET(request: Request, context: Context) {
  return serve(request, context, true)
}

export async function HEAD(request: Request, context: Context) {
  return serve(request, context, false)
}

export async function PUT(request: Request, context: Context) {
  const storage = isProduction() ? null : getLocalStorage()
  const key = await keyOf(context)
  if (!storage || !key) return status(404)
  const url = new URL(request.url)
  const contentType = normalizeContentType(request.headers.get("content-type"))
  const length = request.headers.get("content-length")
  const bytes = length && /^\d+$/.test(length) ? Number(length) : NaN
  if (
    !contentType ||
    !Number.isSafeInteger(bytes) ||
    !request.body ||
    !storage.verifyUpload({
      key,
      contentType,
      bytes,
      exp: Number(url.searchParams.get("exp")),
      sig: url.searchParams.get("sig") ?? "",
    })
  )
    return status(403)
  try {
    await storage.writeUpload(key, request.body, bytes)
  } catch {
    return status(400)
  }
  return new Response(null, { status: 200 })
}

async function serve(request: Request, context: Context, withBody: boolean) {
  if (storageDriver() === "r2") return redirectToBucket(context)
  const storage = isProduction() ? null : getLocalStorage()
  const key = await keyOf(context)
  if (!storage || !key) return status(404)
  const object = await storage.readObject(key)
  if (!object) return status(404)

  const headers = new Headers({
    "Content-Type": object.contentType,
    "Accept-Ranges": "bytes",
    "Cache-Control": "private, max-age=3600",
  })
  const range = parseRange(request.headers.get("range"), object.bytes)
  if (range === "invalid") {
    headers.set("Content-Range", `bytes */${object.bytes}`)
    return new Response(null, { status: 416, headers })
  }
  const start = range?.start ?? 0
  const end = range?.end ?? object.bytes - 1
  headers.set("Content-Length", String(Math.max(0, end - start + 1)))
  if (range)
    headers.set("Content-Range", `bytes ${start}-${end}/${object.bytes}`)
  const body =
    withBody && object.bytes > 0
      ? (Readable.toWeb(
          createReadStream(object.path, { start, end })
        ) as ReadableStream<Uint8Array>)
      : null
  return new Response(body, { status: range ? 206 : 200, headers })
}

async function redirectToBucket(context: Context): Promise<Response> {
  const key = await keyOf(context)
  if (!key) return status(404)
  const storage = getStorage()
  const base = `${getEnv().APP_URL.replace(/\/+$/, "")}/media/`
  // Only when the bucket is served through this route; a public bucket's
  // URLs point at the bucket itself.
  if (!storage.presignDownload || storage.publicUrl(key) !== base + key)
    return status(404)
  const url = await storage.presignDownload(key, SIGNED_GET_SECONDS)
  return new Response(null, {
    status: 302,
    headers: {
      Location: url,
      "Cache-Control": `public, max-age=${REDIRECT_CACHE_SECONDS}`,
    },
  })
}

async function keyOf(context: Context): Promise<string | null> {
  const { key } = await context.params
  const joined = key.map((part) => decodeURIComponent(part)).join("/")
  return isValidKey(joined) ? joined : null
}

function parseRange(
  header: string | null,
  size: number
): { start: number; end: number } | "invalid" | null {
  if (!header) return null
  const match = /^bytes=(\d*)-(\d*)$/.exec(header.trim())
  if (!match || (!match[1] && !match[2])) return null
  let start: number
  let end: number
  if (!match[1]) {
    const suffix = Number(match[2])
    start = Math.max(0, size - suffix)
    end = size - 1
  } else {
    start = Number(match[1])
    end = match[2] ? Math.min(Number(match[2]), size - 1) : size - 1
  }
  if (start > end || start >= size) return "invalid"
  return { start, end }
}

function status(code: number): Response {
  return new Response(null, {
    status: code,
    headers: { "Cache-Control": "no-store" },
  })
}
