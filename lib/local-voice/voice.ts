import "server-only"

import { spawn } from "node:child_process"
import { randomUUID } from "node:crypto"
import { copyFile, mkdir, readFile, rm, writeFile } from "node:fs/promises"
import { join, posix, resolve, win32 } from "node:path"

import { createComfyClient } from "@/lib/local-gpu/comfy-client"
import { detectFfmpeg, probeDuration, runFfmpeg } from "@/lib/local-gpu/ffmpeg"
import { createJsonFile } from "@/lib/local-gpu/jobs"
import { checkPromptForMinors } from "@/lib/local-gpu/prompt-filter"

import { buildTalkingVideo } from "./talking"

/**
 * The voice creator (decision 13.70): Qwen3-TTS (Apache-2.0) on this PC.
 * A voice is designed once from a description (VoiceDesign speaks a sample
 * line), saved, and every later line is spoken in it by the Base model,
 * cloning from that saved sample: Qwen's own "design then clone" workflow
 * for a consistent character voice. Lines get an optional phone-mic finish
 * and room tone so they do not sound studio-clean. Admin-only, local-only,
 * like Local GPU mode.
 */

type Source = Record<string, string | undefined>

export type VoiceConfig = {
  python: string
  script: string
  designModel: string
  speakModel: string
}

export type VoiceAvailability =
  | { ok: true; config: VoiceConfig }
  | { ok: false; reason: string }

export function voiceConfig(
  source: Source = process.env,
  platform: NodeJS.Platform = process.platform
): VoiceAvailability {
  const dir = source.LOCAL_VOICE_DIR?.trim()
  if (!dir)
    return {
      ok: false,
      reason:
        "Set LOCAL_VOICE_DIR to the voice folder (with venv and models, e.g. C:\\Users\\you\\AI\\voice) in .env.local.",
    }
  const path = platform === "win32" ? win32 : posix
  const root = path.resolve(dir)
  return {
    ok: true,
    config: {
      python:
        source.LOCAL_VOICE_PYTHON?.trim() ||
        path.join(
          root,
          "venv",
          platform === "win32" ? "Scripts\\python.exe" : "bin/python"
        ),
      script: resolve("scripts", "voice", "artifix_voice.py"),
      designModel: path.join(root, "models", "Qwen3-TTS-12Hz-1.7B-VoiceDesign"),
      speakModel: path.join(root, "models", "Qwen3-TTS-12Hz-1.7B-Base"),
    },
  }
}

// ---------------------------------------------------------------- pure rules

export const LANGUAGES = [
  "English",
  "Spanish",
  "Portuguese",
  "French",
  "German",
  "Italian",
  "Japanese",
  "Korean",
  "Chinese",
  "Russian",
] as const
export type Language = (typeof LANGUAGES)[number]
export const FINISHES = ["phone", "clean"] as const
export type Finish = (typeof FINISHES)[number]

export const LIMITS = { description: 300, line: 600, name: 40, scene: 400 } as const
export const OPTIONS_PER_DESIGN = 3
export const CLIP_NAME = /^[a-f0-9-]{36}\.(wav|mp4)$/

/** A talking video job: ComfyUI renders it for hours on an 8 GB card. */
export type Talk = {
  id: string
  promptId: string
  voiceClip: string
  status: "running" | "done" | "failed"
  /** The finished video's clip name. */
  video?: string
  error?: string
  createdAt: string
}

export const DEFAULT_SAMPLE =
  "Hey, it's me. I just got back from the cafe, and honestly? I have so much to tell you."

export type Voice = {
  id: string
  name: string
  description: string
  language: Language
  /** The saved sample the Base model clones from (a clip file name). */
  sample: string
  sampleText: string
  createdAt: string
}

/** null when fine, else what to fix. */
export function checkText(
  text: unknown,
  max: number,
  what: string
): string | null {
  if (typeof text !== "string" || !text.trim()) return `Write the ${what}.`
  if (text.length > max) return `Keep the ${what} under ${max} characters.`
  const minors = checkPromptForMinors(text)
  return minors.ok ? null : minors.reason
}

export function checkVoiceName(name: unknown): string | null {
  if (typeof name !== "string" || !/^[\p{L}\p{N} '-]{1,40}$/u.test(name.trim()))
    return "Name the voice with up to 40 letters, numbers, spaces or dashes."
  return null
}

export function isLanguage(value: unknown): value is Language {
  return (LANGUAGES as readonly unknown[]).includes(value)
}

/**
 * The finishing pass. "phone": a phone mic's range (120 Hz-9 kHz), a light
 * compressor, quiet room tone underneath, then -16 LUFS; "clean": loudness
 * only.
 */
export function finishArgs(
  input: string,
  output: string,
  finish: Finish,
  seconds: number
): string[] {
  const loud = "loudnorm=I=-16:TP=-1.5:LRA=11"
  if (finish === "clean")
    return ["-hide_banner", "-y", "-i", input, "-af", loud, "-ar", "48000", output]
  const d = Math.max(0.5, seconds + 0.5).toFixed(2)
  return [
    "-hide_banner",
    "-y",
    "-i",
    input,
    "-f",
    "lavfi",
    "-i",
    `anoisesrc=d=${d}:c=brown:r=48000:a=0.004`,
    "-filter_complex",
    "[0:a]aresample=48000,highpass=f=120,lowpass=f=9000," +
      "acompressor=threshold=-18dB:ratio=3:attack=5:release=60[v];" +
      `[v][1:a]amix=inputs=2:duration=first:normalize=0,${loud}[out]`,
    "-map",
    "[out]",
    "-ar",
    "48000",
    output,
  ]
}

// ---------------------------------------------------------------- server

export class VoiceError extends Error {}

let busy = false

function runEngine(
  config: VoiceConfig,
  args: string[]
): Promise<{ seconds: number }> {
  return new Promise((done, fail) => {
    const child = spawn(config.python, [config.script, ...args], {
      stdio: ["ignore", "pipe", "pipe"],
      windowsHide: true,
    })
    let out = ""
    let err = ""
    child.stdout.on("data", (b: Buffer) => (out += b.toString()))
    child.stderr.on("data", (b: Buffer) => (err = (err + b.toString()).slice(-2000)))
    child.on("error", () =>
      fail(new VoiceError("The voice engine could not start: check LOCAL_VOICE_DIR."))
    )
    child.on("close", () => {
      const last = out.trim().split(/\r?\n/).pop() ?? ""
      try {
        const result = JSON.parse(last) as {
          ok: boolean
          seconds?: number
          error?: string
        }
        if (result.ok) return done({ seconds: result.seconds ?? 0 })
        fail(new VoiceError(result.error ?? "The voice engine failed."))
      } catch {
        fail(
          new VoiceError(
            `The voice engine failed: ${err.trim().split(/\r?\n/).pop() ?? "no output"}`
          )
        )
      }
    })
  })
}

export function voiceStore(dataDir: string) {
  const dir = join(dataDir, "voice")
  const clips = join(dir, "clips")
  const { readAll, mutate } = createJsonFile<Voice>(dir, "voices.json")
  const talks = createJsonFile<Talk>(dir, "talks.json")

  async function exclusive<T>(fn: () => Promise<T>): Promise<T> {
    if (busy) throw new VoiceError("The voice engine is busy with another line.")
    busy = true
    try {
      return await fn()
    } finally {
      busy = false
    }
  }

  return {
    clipsDir: clips,
    list: readAll,
    busy: () => busy,

    /** OPTIONS_PER_DESIGN takes of a described voice saying the sample line. */
    design: (
      config: VoiceConfig,
      input: { description: string; sampleText: string; language: Language }
    ) =>
      exclusive(async () => {
        await mkdir(clips, { recursive: true })
        const options: string[] = []
        for (let i = 0; i < OPTIONS_PER_DESIGN; i++) {
          const name = `${randomUUID()}.wav`
          await runEngine(config, [
            "design",
            "--model",
            config.designModel,
            "--text",
            input.sampleText,
            "--language",
            input.language,
            "--instruct",
            input.description,
            "--seed",
            String(1000 + i * 7919),
            "--out",
            join(clips, name),
          ])
          options.push(name)
        }
        return options
      }),

    save: (input: Omit<Voice, "id" | "createdAt">) =>
      mutate((voices) => {
        const voice: Voice = {
          ...input,
          name: input.name.trim(),
          id: randomUUID(),
          createdAt: new Date().toISOString(),
        }
        voices.push(voice)
        return voice
      }),

    remove: (id: string) =>
      mutate((voices) => {
        const at = voices.findIndex((v) => v.id === id)
        if (at < 0) return false
        voices.splice(at, 1)
        return true
      }),

    /** One line in a saved voice, finished; returns the clip name. */
    speak: (
      config: VoiceConfig,
      voice: Voice,
      input: { text: string; finish: Finish; seed: number }
    ) =>
      exclusive(async () => {
        const ffmpeg = await detectFfmpeg()
        if (!ffmpeg)
          throw new VoiceError("ffmpeg is missing: set LOCAL_GPU_FFMPEG.")
        await mkdir(clips, { recursive: true })
        const raw = join(clips, `${randomUUID()}.raw.wav`)
        const name = `${randomUUID()}.wav`
        try {
          const { seconds } = await runEngine(config, [
            "speak",
            "--model",
            config.speakModel,
            "--text",
            input.text,
            "--language",
            voice.language,
            "--ref-audio",
            join(clips, voice.sample),
            "--ref-text",
            voice.sampleText,
            "--seed",
            String(input.seed),
            "--out",
            raw,
          ])
          await runFfmpeg(
            ffmpeg.path,
            finishArgs(raw, join(clips, name), input.finish, seconds)
          )
        } finally {
          await rm(raw, { force: true })
        }
        return name
      }),

    /** Keeps a design option as the voice's permanent sample. */
    keepSample: async (option: string) => {
      const name = `${randomUUID()}.wav`
      await copyFile(join(clips, option), join(clips, name))
      return name
    },

    talks: talks.readAll,

    /** Queues a talking video of `photo` speaking `voiceClip` in ComfyUI. */
    startTalk: async (
      comfy: ComfyConnection,
      input: { photo: Uint8Array; photoExt: string; voiceClip: string; scene: string; seed: number }
    ) => {
      const ffmpeg = await detectFfmpeg()
      if (!ffmpeg) throw new VoiceError("ffmpeg is missing: set LOCAL_GPU_FFMPEG.")
      const seconds = await probeDuration(ffmpeg.path, join(clips, input.voiceClip))
      if (!seconds) throw new VoiceError("That voice clip could not be read.")
      const client = createComfyClient(comfy)
      const id = randomUUID()
      const image = await client.uploadImage(input.photo, `talk-${id}.${input.photoExt}`)
      const audio = await client.uploadImage(
        new Uint8Array(await readFile(join(clips, input.voiceClip))),
        `talk-${id}.wav`
      )
      const promptId = await client.submit(
        buildTalkingVideo({ image, audio, prompt: input.scene, seconds, seed: input.seed, jobId: id }),
        `artifix-voice-${id}`
      )
      return talks.mutate((all) => {
        const talk: Talk = {
          id,
          promptId,
          voiceClip: input.voiceClip,
          status: "running",
          createdAt: new Date().toISOString(),
        }
        all.push(talk)
        return talk
      })
    },

    /** Collects finished talking videos from ComfyUI; returns all jobs. */
    refreshTalks: async (comfy: ComfyConnection) => {
      const running = (await talks.readAll()).filter((t) => t.status === "running")
      if (!running.length) return talks.readAll()
      const client = createComfyClient(comfy)
      const updates = new Map<string, Partial<Talk>>()
      for (const talk of running) {
        try {
          const entry = await client.history(talk.promptId)
          if (!entry) continue
          if (entry.status?.status_str === "error") {
            updates.set(talk.id, { status: "failed", error: "ComfyUI stopped this video; see its log." })
            continue
          }
          const file = Object.values(entry.outputs ?? {})
            .flatMap((o) => [...(o.gifs ?? []), ...(o.videos ?? [])])
            .find((f) => f.filename.endsWith(".mp4"))
          if (!file) continue
          const video = `${talk.id}.mp4`
          await writeFile(join(clips, video), await client.view(file))
          updates.set(talk.id, { status: "done", video })
        } catch {
          // ComfyUI is busy or restarting: try again on the next check.
        }
      }
      return talks.mutate((all) => {
        for (const t of all) Object.assign(t, updates.get(t.id) ?? {})
        return [...all]
      })
    },
  }
}

export type ComfyConnection = { url: string; token?: string }
