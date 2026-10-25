import { createWriteStream } from "node:fs"
import { mkdir, rm } from "node:fs/promises"
import { join } from "node:path"
import { Readable, Transform } from "node:stream"
import type { ReadableStream as NodeReadableStream } from "node:stream/web"
import { pipeline } from "node:stream/promises"

import { NextResponse } from "next/server"

import { ADMIN_WRITE_LIMIT } from "@/lib/admin/guard"
import { RIGHTS_STATEMENT } from "@/lib/clipper/config"
import { MAX_SOURCE_BYTES } from "@/lib/clipper/download"
import { clampPlanOptions } from "@/lib/clipper/planner"
import { clipperAccess, clipperRuntime } from "@/lib/clipper/server"
import { consumeRateLimit } from "@/lib/rate-limit"

/**
 * POST /api/admin/clipper/upload (decision 13.42): a local video file as
 * the raw request body (Content-Type video/mp4 | video/quicktime |
 * video/webm), streamed straight to `.data/local-gpu/clipper/<id>/`.
 * Headers: X-File-Name, X-Rights: yes, X-Plan (JSON options). proxy.ts
 * skips this path so its 10 MB body buffer never truncates the upload.
 */

export const dynamic = "force-dynamic"

const TYPES: Record<string, string> = {
  "video/mp4": "mp4",
  "video/quicktime": "mov",
  "video/webm": "webm",
}

function fail(status: number, error: string) {
  return NextResponse.json({ error }, { status })
}

export async function POST(request: Request) {
  const origin = request.headers.get("origin")
  if (!origin || origin !== new URL(request.url).origin)
    return fail(403, "Cross-origin request refused.")
  const access = await clipperAccess()
  if (!access.ok) return fail(access.status, access.message)
  const limit = await consumeRateLimit(ADMIN_WRITE_LIMIT, access.admin.id)
  if (!limit.allowed) return fail(429, "Too many changes in a minute.")
  if (request.headers.get("x-rights") !== "yes")
    return fail(400, `Confirm: ${RIGHTS_STATEMENT}`)
  const type = (request.headers.get("content-type") ?? "").split(";")[0]!.trim()
  const ext = TYPES[type]
  if (!ext) return fail(400, "Upload an MP4, MOV or WebM video.")
  if (Number(request.headers.get("content-length") ?? 0) > MAX_SOURCE_BYTES)
    return fail(413, "Videos up to 4 GB.")
  if (!request.body) return fail(400, "The upload is empty.")
  let options = {}
  try {
    options = JSON.parse(request.headers.get("x-plan") || "{}")
  } catch {
    // defaults
  }

  const runtime = clipperRuntime(access.config)
  const id = runtime.store.newId()
  const dir = runtime.store.jobDir(id)
  await mkdir(dir, { recursive: true })
  const input = `source.${ext}`
  let seen = 0
  try {
    await pipeline(
      Readable.fromWeb(request.body as NodeReadableStream),
      new Transform({
        transform(chunk: Buffer, _encoding, done) {
          seen += chunk.length
          if (seen > MAX_SOURCE_BYTES) done(new Error("Videos up to 4 GB."))
          else done(null, chunk)
        },
      }),
      createWriteStream(join(dir, input))
    )
  } catch (error) {
    await rm(dir, { recursive: true, force: true })
    return fail(400, (error as Error).message || "The upload failed.")
  }
  if (seen === 0) {
    await rm(dir, { recursive: true, force: true })
    return fail(400, "The upload is empty.")
  }
  const rawName = decodeURIComponent(request.headers.get("x-file-name") ?? "")
  const name = rawName.replace(/[^\w .()-]/g, "").slice(0, 120) || input
  await runtime.store.add({
    id,
    source: { kind: "upload", name },
    rights: {
      statement: RIGHTS_STATEMENT,
      acceptedAt: new Date().toISOString(),
      adminId: access.admin.id,
    },
    options: clampPlanOptions(options),
    input,
    clips: [],
    outputs: [],
  })
  void runtime.worker.kick()
  return NextResponse.json({ id })
}
