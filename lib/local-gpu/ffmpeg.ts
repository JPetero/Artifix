import { spawn } from "node:child_process"
import { existsSync } from "node:fs"
import { createRequire } from "node:module"
import { join } from "node:path"

/**
 * ffmpeg for stitching and labels, detected in order: LOCAL_GPU_FFMPEG (a
 * path), the optional `ffmpeg-static` package when installed, then
 * `ffmpeg` on PATH. Without one, single clips still work; long-form stitch
 * and the visible label need it.
 */

export type Ffmpeg = { path: string; source: "env" | "ffmpeg-static" | "path" }

let cached: Promise<Ffmpeg | null> | undefined

function runsVersion(path: string): Promise<boolean> {
  return new Promise((resolve) => {
    try {
      const child = spawn(path, ["-version"], { stdio: "ignore" })
      child.on("error", () => resolve(false))
      child.on("exit", (code) => resolve(code === 0))
    } catch {
      resolve(false)
    }
  })
}

export function detectFfmpeg(
  source: Record<string, string | undefined> = process.env
): Promise<Ffmpeg | null> {
  cached ??= (async () => {
    const fromEnv = source.LOCAL_GPU_FFMPEG?.trim()
    if (fromEnv && (await runsVersion(fromEnv)))
      return { path: fromEnv, source: "env" as const }
    try {
      // Resolved at run time from the project, never bundled.
      const load = createRequire(join(process.cwd(), "package.json"))
      const staticPath = load("ffmpeg-static") as string | null
      if (staticPath && (await runsVersion(staticPath)))
        return { path: staticPath, source: "ffmpeg-static" as const }
    } catch {
      // not installed
    }
    if (await runsVersion("ffmpeg"))
      return { path: "ffmpeg", source: "path" as const }
    return null
  })()
  return cached
}

export function resetFfmpegCache() {
  cached = undefined
}

export function runFfmpeg(path: string, args: string[]): Promise<void> {
  return new Promise((resolve, reject) => {
    const child = spawn(path, args, { stdio: ["ignore", "ignore", "pipe"] })
    let stderr = ""
    child.stderr.on("data", (chunk: Buffer) => {
      stderr = (stderr + chunk.toString()).slice(-2000)
    })
    child.on("error", reject)
    child.on("exit", (code) =>
      code === 0
        ? resolve()
        : reject(new Error(`ffmpeg failed (${code}): ${stderr.trim()}`))
    )
  })
}

/** A TrueType font for drawtext, when one is found. */
export function labelFont(): string | undefined {
  const candidates = [
    "C:/Windows/Fonts/arial.ttf",
    "C:/Windows/Fonts/segoeui.ttf",
    "/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf",
    "/System/Library/Fonts/Supplemental/Arial.ttf",
  ]
  return candidates.find((file) => existsSync(file))
}

/** A media file's duration in seconds from ffmpeg's header line, or null. */
export function probeDuration(
  path: string,
  file: string
): Promise<number | null> {
  return new Promise((resolve) => {
    const child = spawn(path, ["-hide_banner", "-i", file], {
      stdio: ["ignore", "ignore", "pipe"],
    })
    let stderr = ""
    child.stderr.on("data", (chunk: Buffer) => {
      stderr += chunk.toString()
    })
    child.on("error", () => resolve(null))
    child.on("exit", () => {
      const m = /Duration:\s*(\d+):(\d+):(\d+(?:\.\d+)?)/.exec(stderr)
      resolve(m ? Number(m[1]) * 3600 + Number(m[2]) * 60 + Number(m[3]) : null)
    })
  })
}
