import { createReadStream } from "node:fs"
import { stat } from "node:fs/promises"
import { join } from "node:path"
import { Readable } from "node:stream"

import { NextResponse } from "next/server"

import { CLIPPER_FILE, CLIPPER_JOB_ID } from "@/lib/clipper/jobs"
import { clipperAccess, clipperRuntime } from "@/lib/clipper/server"

/**
 * /api/admin/clipper/file?job=<id>&name=<file>[&download=1]: a rendered
 * clip, the ZIP or the notes, streamed from local disk to the signed-in
 * admin only (decision 13.42). Never cached, never public.
 */

export const dynamic = "force-dynamic"

const TYPES: Record<string, string> = {
  mp4: "video/mp4",
  m4v: "video/mp4",
  mov: "video/quicktime",
  webm: "video/webm",
  zip: "application/zip",
  ass: "text/plain; charset=utf-8",
  txt: "text/plain; charset=utf-8",
}

export async function GET(request: Request) {
  const access = await clipperAccess()
  if (!access.ok)
    return NextResponse.json(
      { error: access.message },
      { status: access.status }
    )
  const params = new URL(request.url).searchParams
  const job = params.get("job") ?? ""
  const name = params.get("name") ?? ""
  if (!CLIPPER_JOB_ID.test(job) || !CLIPPER_FILE.test(name))
    return NextResponse.json({ error: "Not found." }, { status: 404 })
  const path = join(clipperRuntime(access.config).store.jobDir(job), name)
  let size: number
  try {
    size = (await stat(path)).size
  } catch {
    return NextResponse.json({ error: "Not found." }, { status: 404 })
  }
  const ext = name.split(".").pop()!.toLowerCase()
  const disposition = params.get("download") ? "attachment" : "inline"
  return new NextResponse(
    Readable.toWeb(createReadStream(path)) as ReadableStream,
    {
      headers: {
        "Content-Type": TYPES[ext] ?? "application/octet-stream",
        "Content-Length": String(size),
        "Cache-Control": "private, no-store",
        "Content-Disposition": `${disposition}; filename="${name}"`,
        "X-Robots-Tag": "noindex",
      },
    }
  )
}
