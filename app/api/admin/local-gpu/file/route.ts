import { readFile } from "node:fs/promises"
import { join } from "node:path"

import { NextResponse } from "next/server"

import { FILE_NAME, JOB_ID } from "@/lib/local-gpu/jobs"
import { localGpuAccess, localGpuRuntime } from "@/lib/local-gpu/server"

/**
 * /api/admin/local-gpu/file?job=<id>&name=<file>: serves a Local GPU output
 * from local disk to the signed-in admin only (decision 13.41). Never
 * cached, never public, no other storage involved.
 */

export const dynamic = "force-dynamic"

const TYPES: Record<string, string> = {
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  webp: "image/webp",
  gif: "image/gif",
  mp4: "video/mp4",
  webm: "video/webm",
}

export async function GET(request: Request) {
  const access = await localGpuAccess()
  if (!access.ok)
    return NextResponse.json(
      { error: access.message },
      { status: access.status }
    )
  const params = new URL(request.url).searchParams
  const job = params.get("job") ?? ""
  const name = params.get("name") ?? ""
  if (!JOB_ID.test(job) || !FILE_NAME.test(name))
    return NextResponse.json({ error: "Not found." }, { status: 404 })
  const runtime = localGpuRuntime(access.config)
  let bytes: Buffer
  try {
    bytes = await readFile(join(runtime.store.jobDir(job), name))
  } catch {
    return NextResponse.json({ error: "Not found." }, { status: 404 })
  }
  const ext = name.split(".").pop()!.toLowerCase()
  return new NextResponse(new Uint8Array(bytes), {
    headers: {
      "Content-Type": TYPES[ext] ?? "application/octet-stream",
      "Cache-Control": "private, no-store",
      "Content-Disposition": `inline; filename="${name}"`,
      "X-Robots-Tag": "noindex",
    },
  })
}
