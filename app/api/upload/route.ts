import { randomUUID } from "node:crypto"

import { NextResponse } from "next/server"

import type { UploadTicket } from "@/generation/upload-contract"
import {
  mediaKindFromMime,
  requireUploadContentType,
  requireUploadSize,
} from "@/generation/upload-contract"
import { getCurrentUserId, SIGN_IN_REQUIRED } from "@/lib/auth/current-user"
import { uploadSchema } from "@/lib/db/schemas"
import { consumeRateLimit, USER_RATE_LIMITS } from "@/lib/rate-limit"
import { getStorage, type MediaStorage } from "@/lib/storage"
import { extensionFor, uploadKey } from "@/lib/storage/keys"
import { libraryCollections } from "@/lib/studio/server-db"

export const runtime = "nodejs"

const UNAVAILABLE = "Uploads are unavailable right now."
const TOO_MANY = "Too many uploads right now. Wait a moment and try again."
const UNSUPPORTED =
  "Unsupported file type. Use JPEG, PNG, WebP, GIF, MP4, or WAV."
/** How long the presigned PUT works. */
const TICKET_SECONDS = 15 * 60
/** The pending row outlives the ticket a little, then the TTL index drops it. */
const PENDING_TTL_MS = 60 * 60_000

/**
 * POST { contentType, bytes } → an upload ticket in the template's
 * `UploadTicket` shape (decision 13.19): a presigned PUT into our media
 * storage (R2; the local store in development) at
 * `u/{userId}/uploads/{uuid}.{ext}`, signed for exactly this Content-Type
 * and Content-Length, so the size caps hold. The ticket's public URL is
 * recorded as a pending upload for this user, which recordUpload completes
 * after the PUT; a URL we never issued can't become a library item or a
 * model input (decision 8.3). Tickets are rate-limited per user. Signed URLs
 * are never logged.
 */
export async function POST(request: Request): Promise<NextResponse> {
  const origin = request.headers.get("origin")
  if (origin && origin !== new URL(request.url).origin)
    return failure(403, "Cross-origin upload requests are not allowed.")

  const userId = await getCurrentUserId()
  if (!userId) return failure(401, SIGN_IN_REQUIRED.upload)

  let contentType: string
  let bytes: number
  try {
    const body: unknown = await request.json()
    const data =
      body && typeof body === "object" ? (body as Record<string, unknown>) : {}
    contentType = requireUploadContentType(data.contentType)
    if (typeof data.bytes !== "number" || data.bytes < 1)
      return failure(400, "Invalid upload request.")
    bytes = requireUploadSize(mediaKindFromMime(contentType), data.bytes)
  } catch (error) {
    if (error instanceof SyntaxError)
      return failure(400, "Invalid upload request.")
    const message = error instanceof Error ? error.message : UNSUPPORTED
    return failure(400, /too large/.test(message) ? message : UNSUPPORTED)
  }

  try {
    for (const rule of [
      USER_RATE_LIMITS.uploadMinute,
      USER_RATE_LIMITS.uploadHour,
    ]) {
      if (!(await consumeRateLimit(rule, userId)).allowed)
        return failure(429, TOO_MANY)
    }
  } catch (error) {
    console.error("[upload] Could not check the upload rate limit", {
      name: error instanceof Error ? error.name : typeof error,
    })
    return failure(503, UNAVAILABLE)
  }

  let storage: MediaStorage
  try {
    storage = getStorage()
  } catch (error) {
    console.error("[upload] media storage is not configured", {
      name: error instanceof Error ? error.name : typeof error,
    })
    return failure(503, UNAVAILABLE)
  }

  const id = randomUUID()
  const key = uploadKey(userId, id, extensionFor(contentType))
  let ticket: UploadTicket
  try {
    ticket = await storage.presignUpload({
      key,
      contentType,
      bytes,
      expiresInSeconds: TICKET_SECONDS,
    })
  } catch (error) {
    console.error("[upload] Could not presign the upload", {
      driver: storage.driver,
      name: error instanceof Error ? error.name : typeof error,
    })
    return failure(502, "Could not prepare the reference upload. Try again.")
  }

  try {
    const { uploads } = await libraryCollections()
    const now = new Date()
    await uploads.insertOne(
      uploadSchema.parse({
        _id: id,
        userId,
        kind: mediaKindFromMime(contentType),
        publicUrl: ticket.public_url,
        key,
        contentType,
        bytes,
        status: "pending",
        expiresAt: new Date(now.getTime() + PENDING_TTL_MS),
        createdAt: now,
      })
    )
  } catch (error) {
    console.error("[upload] Could not record the pending upload", {
      name: error instanceof Error ? error.name : typeof error,
    })
    return failure(503, UNAVAILABLE)
  }
  return NextResponse.json(ticket, {
    headers: { "Cache-Control": "no-store" },
  })
}

function failure(status: number, error: string): NextResponse {
  return NextResponse.json(
    { error },
    { status, headers: { "Cache-Control": "no-store" } }
  )
}
