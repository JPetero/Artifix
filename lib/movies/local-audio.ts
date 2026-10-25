import "server-only"

import { spawn } from "node:child_process"
import { readdir, writeFile } from "node:fs/promises"
import { basename, extname, join } from "node:path"

import type { MovieConfig } from "./config"

/**
 * Local movie audio (decision 13.44): Piper narration on this PC and the
 * owner's own music files, so a local-only movie spends nothing. Voices are
 * `<name>.onnx` + `<name>.onnx.json` in `voicesDir`; music is any audio file
 * in `musicDir`. Names are plain file names, never paths.
 */

export const MUSIC_EXTENSIONS = [
  ".mp3",
  ".wav",
  ".m4a",
  ".aac",
  ".ogg",
  ".flac",
]

const HELPER = join(
  /* turbopackIgnore: true */ process.cwd(),
  "scripts",
  "movies",
  "tts.py"
)

async function list(dir: string): Promise<string[]> {
  try {
    return await readdir(dir)
  } catch {
    return []
  }
}

/** Installed Piper voices, by name (the .onnx file without its extension). */
export async function localVoices(config: MovieConfig): Promise<string[]> {
  const files = new Set(await list(config.voicesDir))
  return [...files]
    .filter((f) => f.endsWith(".onnx") && files.has(`${f}.json`))
    .map((f) => f.slice(0, -".onnx".length))
    .sort()
}

/** Audio files in the music folder. */
export async function musicFiles(config: MovieConfig): Promise<string[]> {
  return (await list(config.musicDir))
    .filter((f) => MUSIC_EXTENSIONS.includes(extname(f).toLowerCase()))
    .sort()
}

/** A plain file name that exists in `options`, or null (no paths, no traversal). */
export function pickName(value: unknown, options: string[]): string | null {
  if (typeof value !== "string") return null
  const name = value.trim()
  return name && name === basename(name) && options.includes(name) ? name : null
}

/** Speaks `text` with a Piper voice into `out` (a WAV path). */
export async function speakLocally(
  config: MovieConfig,
  voice: string,
  text: string,
  out: string,
  onChild?: (kill: () => void) => void
): Promise<void> {
  const textFile = `${out}.txt`
  await writeFile(textFile, text, "utf8")
  const model = join(config.voicesDir, `${voice}.onnx`)
  const result = await new Promise<{ code: number | null; stdout: string }>(
    (resolve, reject) => {
      const child = spawn(
        config.ttsPython,
        [HELPER, "--model", model, "--text-file", textFile, "--out", out],
        { stdio: ["ignore", "pipe", "pipe"], windowsHide: true }
      )
      onChild?.(() => child.kill())
      let stdout = ""
      child.stdout.on("data", (c: Buffer) => (stdout += c.toString()))
      child.on("error", reject)
      child.on("close", (code) => resolve({ code, stdout }))
    }
  )
  const line = result.stdout.trim().split(/\r?\n/).pop() ?? ""
  let parsed: { ok?: boolean; error?: string } = {}
  try {
    parsed = JSON.parse(line) as typeof parsed
  } catch {
    // reported below
  }
  if (result.code !== 0 || !parsed.ok)
    throw new Error(
      `Local narration failed: ${parsed.error ?? "is piper-tts installed? (pip install piper-tts, LOCAL_TTS_PYTHON)"}`
    )
}
