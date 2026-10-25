import "server-only"

import { spawn, type ChildProcess } from "node:child_process"
import { randomInt, randomUUID } from "node:crypto"
import { createWriteStream } from "node:fs"
import { copyFile, mkdir, readFile, stat, writeFile } from "node:fs/promises"
import { extname, join } from "node:path"
import { Readable } from "node:stream"
import { pipeline } from "node:stream/promises"
import type { ReadableStream as WebReadableStream } from "node:stream/web"

import { getModel } from "@/generation/catalog"
import type { GenerationPlane } from "@/generation/catalog/types"
import { buildAss } from "@/lib/clipper/captions"
import { parseProbe } from "@/lib/clipper/ffmpeg-args"
import { getCollections } from "@/lib/db/collections"
import { isTerminalStatus, uploadSchema } from "@/lib/db/schemas"
import { finalizeGeneration } from "@/lib/generations/finalize"
import { GENERATION_MESSAGES } from "@/lib/generations/messages"
import { submitForUser } from "@/lib/generations/submit"
import { localGpuAvailability } from "@/lib/local-gpu/config"
import { detectFfmpeg } from "@/lib/local-gpu/ffmpeg"
import { lastFrameArgs, planLongForm } from "@/lib/local-gpu/longform"
import { checkPromptForMinors } from "@/lib/local-gpu/prompt-filter"
import { ensureLocalGpuWorker, localGpuRuntime } from "@/lib/local-gpu/server"
import { resolveParams, WORKFLOWS } from "@/lib/local-gpu/workflows"
import { getStorage } from "@/lib/storage"
import { uploadKey } from "@/lib/storage/keys"
import { UserError } from "@/lib/studio/action-result"

import {
  frameSize,
  joinArgs,
  mixArgs,
  movieSeconds,
  NARRATION_LEAD,
  narrationWords,
  normalizeArgs,
  sceneStarts,
} from "./assemble"
import { movieAvailability } from "./config"
import { MUSIC_MAX_SECONDS } from "./cost"
import { WORKING, type Asset, type MovieJob, type MovieStore } from "./jobs"
import { musicFiles, pickName, speakLocally } from "./local-audio"
import {
  continuityPlan,
  isLocalShotModel,
  LOCAL_WAN22_ID,
  shotModelInfo,
  shotPlane,
  type ShotInputs,
} from "./models"
import { totalSeconds } from "./plan"

/**
 * The movie worker (decision 13.43): one job at a time, one shot at a
 * time. Shots go through submitForUser as the admin (the normal pipeline:
 * catalog validation, owned media, provider moderation, concurrency caps,
 * admin waiver), then are downloaded to the job folder. With continuation
 * on, each shot's last frame (ffmpeg) is stored as an owned upload and
 * becomes the next shot's start frame. Narration (ElevenLabs TTS per
 * scene) and music (ElevenLabs Music) go the same way. Assembly is local
 * ffmpeg. The job is re-read between steps, so cancel takes effect; a
 * generation already submitted keeps running and a retry picks it up.
 */

const POLL_MS = 5000
const FINALIZE_EVERY_MS = 15_000
const GENERATION_TIMEOUT_MS = 45 * 60_000
const BUSY_RETRIES = 80
const BUSY_WAIT_MS = 15_000

class Canceled extends Error {}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))

type Kind = "shots" | "narration"

export function createMovieWorker(store: MovieStore) {
  const children = new Map<string, ChildProcess>()
  let running = false

  function run(
    command: string,
    args: string[],
    cwd: string,
    jobId: string
  ): Promise<{ code: number | null; stderr: string }> {
    return new Promise((resolve, reject) => {
      const child = spawn(command, args, {
        cwd,
        stdio: ["ignore", "ignore", "pipe"],
        windowsHide: true,
      })
      children.set(jobId, child)
      let stderr = ""
      child.stderr.on("data", (c: Buffer) => {
        stderr = (stderr + c.toString()).slice(-8000)
      })
      child.on("error", (error) => {
        children.delete(jobId)
        reject(error)
      })
      child.on("close", (code) => {
        children.delete(jobId)
        resolve({ code, stderr })
      })
    })
  }

  async function ffmpegPath(): Promise<string> {
    const ffmpeg = await detectFfmpeg()
    if (!ffmpeg)
      throw new Error(
        "ffmpeg is missing. Install it or set LOCAL_GPU_FFMPEG (docs/local-gpu.md)."
      )
    return ffmpeg.path
  }

  async function ffmpeg(job: MovieJob, dir: string, args: string[]) {
    const out = await run(await ffmpegPath(), args, dir, job.id)
    await ensureActive(job.id)
    if (out.code !== 0)
      throw new Error(
        `ffmpeg failed: ${out.stderr.trim().split(/\r?\n/).slice(-2).join(" ")}`
      )
  }

  async function ensureActive(id: string): Promise<MovieJob> {
    const job = await store.get(id)
    if (!job || job.status === "canceled") throw new Canceled()
    return job
  }

  function setAsset(
    id: string,
    kind: Kind | "music",
    key: string,
    asset: Asset
  ) {
    return store.update(id, (j) => {
      if (kind === "music") j.music = asset
      else j[kind][key] = asset
    })
  }

  /** submitForUser, waiting out the concurrency caps and the rate limit. */
  async function submit(
    job: MovieJob,
    plane: GenerationPlane
  ): Promise<string> {
    for (let attempt = 0; ; attempt++) {
      try {
        return (await submitForUser(job.adminId, plane, {})).generationId
      } catch (error) {
        const message = (error as Error).message
        const capped =
          error instanceof UserError &&
          (message === GENERATION_MESSAGES.busy ||
            message === GENERATION_MESSAGES.tooFast ||
            /running\. Wait for one to finish\.$/.test(message))
        if (!capped || attempt >= BUSY_RETRIES) throw error
        await sleep(BUSY_WAIT_MS)
        await ensureActive(job.id)
      }
    }
  }

  /** The finished output's URL; throws with the run's message when it failed. */
  async function waitFor(jobId: string, generationId: string): Promise<string> {
    const { generations } = await getCollections()
    const deadline = Date.now() + GENERATION_TIMEOUT_MS
    let finalizedAt = 0
    for (;;) {
      await ensureActive(jobId)
      const doc = await generations.findOne(
        { _id: generationId },
        { projection: { status: 1, outputs: 1, error: 1 } }
      )
      if (!doc) throw new Error("The generation record is missing.")
      if (doc.status === "completed") {
        const output = doc.outputs[0]
        if (!output) throw new Error("The generation returned no output.")
        return output.url
      }
      if (isTerminalStatus(doc.status))
        throw new Error(
          doc.status === "nsfw"
            ? "Blocked by the provider's moderation."
            : (doc.error ?? `The generation ended as ${doc.status}.`)
        )
      if (Date.now() > deadline) throw new Error("The generation timed out.")
      if (Date.now() - finalizedAt > FINALIZE_EVERY_MS) {
        finalizedAt = Date.now()
        await finalizeGeneration({ generationId }).catch(() => null)
      }
      await sleep(POLL_MS)
    }
  }

  async function download(url: string, path: string) {
    const response = await fetch(url)
    if (!response.ok || !response.body)
      throw new Error(`Download failed (${response.status}).`)
    await pipeline(
      Readable.fromWeb(response.body as WebReadableStream),
      createWriteStream(path)
    )
  }

  /** One generation as a local file, resuming a submitted run. */
  async function generateFile(
    job: MovieJob,
    dir: string,
    kind: Kind | "music",
    key: string,
    asset: Asset | undefined,
    file: string,
    plane: () => GenerationPlane | Promise<GenerationPlane>
  ): Promise<void> {
    if (asset?.status === "done" && asset.file) return
    let generationId = asset?.generationId
    if (!generationId) {
      generationId = await submit(job, await plane())
      await setAsset(job.id, kind, key, { status: "submitted", generationId })
    }
    let url: string
    try {
      url = await waitFor(job.id, generationId)
      await download(url, join(dir, file))
    } catch (error) {
      if (error instanceof Canceled) throw error
      const message = (error as Error).message.slice(0, 300)
      await setAsset(job.id, kind, key, {
        status: "failed",
        generationId,
        error: message,
      })
      throw new Error(`${kind === "music" ? "Music" : key}: ${message}`)
    }
    await setAsset(job.id, kind, key, { status: "done", generationId, file })
  }

  /** The shot's last frame as an owned upload (the next start frame). */
  async function lastFrameUrl(job: MovieJob, dir: string, sceneId: string) {
    const shot = job.shots[sceneId]
    if (shot?.lastFrameUrl) return shot.lastFrameUrl
    if (!shot?.file) throw new Error(`${sceneId}: no shot to continue from.`)
    const png = `frame-${sceneId}.png`
    await ffmpeg(job, dir, lastFrameArgs(shot.file, png))
    const bytes = new Uint8Array(await readFile(join(dir, png)))
    const id = randomUUID()
    const key = uploadKey(job.adminId, id, "png")
    const stored = await getStorage().putBytes({ key, bytes })
    const { uploads } = await getCollections()
    await uploads.insertOne(
      uploadSchema.parse({
        _id: id,
        userId: job.adminId,
        kind: "image",
        publicUrl: stored.url,
        key,
        contentType: "image/png",
        bytes: stored.bytes,
        name: `Movie frame ${sceneId}`,
        status: "complete",
        createdAt: new Date(),
      })
    )
    await store.update(job.id, (j) => {
      const s = j.shots[sceneId]
      if (s) s.lastFrameUrl = stored.url
    })
    return stored.url
  }

  async function cloudShots(id: string, dir: string) {
    let job = await ensureActive(id)
    const entry = getModel(job.input.modelId)
    const model = shotModelInfo(entry)
    if (!model) throw new Error(`${entry.label} cannot shoot a movie.`)
    const plan: ShotInputs[] = continuityPlan(model, job.scenes.length, {
      references: job.input.references.length,
      lastFrame: job.input.lastFrame,
    })
    for (let i = 0; i < job.scenes.length; i++) {
      job = await ensureActive(id)
      const scene = job.scenes[i]!
      const inputs = plan[i]!
      await generateFile(
        job,
        dir,
        "shots",
        scene.id,
        job.shots[scene.id],
        `shot-${scene.id}.mp4`,
        async () => ({
          ...shotPlane(entry, model, {
            prompt: shotPrompt(scene),
            duration: scene.duration,
            inputs,
            startUrl:
              inputs.start === "previous"
                ? await lastFrameUrl(job, dir, job.scenes[i - 1]!.id)
                : inputs.start === "reference"
                  ? job.input.references[0]
                  : undefined,
            referenceUrls: job.input.references,
            resolution: job.input.resolution ?? undefined,
            aspect: job.input.aspect,
          }),
        })
      )
    }
  }

  async function localShots(id: string, dir: string) {
    let job = await ensureActive(id)
    const local = localGpuAvailability()
    if (!local.ok)
      throw new Error("Local GPU mode is not configured (LOCAL_GPU_URL).")
    const runtime = localGpuRuntime(local.config)
    const prompts = job.scenes.map(shotPrompt)
    if (!job.localJobId) {
      for (const prompt of prompts) {
        const check = checkPromptForMinors(prompt)
        if (!check.ok) throw new Error(check.reason)
      }
      const wan22 = job.input.modelId === LOCAL_WAN22_ID
      const t2v = wan22 ? "wan22-t2v" : "wan-t2v"
      const vertical = job.input.aspect === "9:16"
      const params = resolveParams(t2v, {
        prompt: prompts[0]!,
        seed: randomInt(0, 2 ** 47),
        // Wan 2.2 renders vertical shots natively (704×1280).
        ...(wan22 && vertical ? { width: 704, height: 1280 } : {}),
      })
      const plan = planLongForm({
        clips: prompts.length,
        prompts,
        frames: params.frames,
        fps: params.fps,
        crossfade: 0,
        startImage: false,
        family: wan22 ? "wan22" : "wan21",
      })
      const created = await runtime.store.add({
        kind: "longform",
        workflow: t2v,
        params,
        steps: plan.clips.map((clip) => ({
          index: clip.index,
          workflow: clip.workflow,
          prompt: clip.prompt,
          status: "pending",
          model: wan22
            ? WORKFLOWS[t2v].defaults.model
            : clip.workflow === "wan-t2v"
              ? WORKFLOWS["wan-t2v"].defaults.model
              : undefined,
          outputs: [],
        })),
        outputs: [],
        labelVisible: false,
        longform: {
          clips: plan.clips.length,
          crossfade: 0,
          clipSeconds: plan.clipSeconds,
        },
      })
      job = (await store.update(id, (j) => void (j.localJobId = created.id)))!
    } else {
      await runtime.runner.retry(job.localJobId)
    }
    ensureLocalGpuWorker(runtime)
    for (;;) {
      job = await ensureActive(id)
      const localJob = await runtime.store.get(job.localJobId!)
      if (!localJob) throw new Error("The Local GPU job is missing.")
      for (const step of localJob.steps) {
        const scene = job.scenes[step.index]
        const output = step.outputs[0]
        if (!scene || step.status !== "done" || !output) continue
        if (job.shots[scene.id]?.status === "done") continue
        const file = `shot-${scene.id}.mp4`
        await copyFile(
          join(runtime.store.jobDir(localJob.id), output),
          join(dir, file)
        )
        await setAsset(id, "shots", scene.id, { status: "done", file })
      }
      if (localJob.status === "done" || localJob.status === "stitching") break
      if (localJob.status === "failed" || localJob.status === "canceled")
        throw new Error(
          `Local GPU: ${localJob.error ?? `the job was ${localJob.status}`}`
        )
      await sleep(POLL_MS)
    }
    job = await ensureActive(id)
    const missing = job.scenes.find((s) => job.shots[s.id]?.status !== "done")
    if (missing)
      throw new Error(`${missing.id}: the Local GPU clip is missing.`)
  }

  /** Local audio (13.44): Piper narration and the owner's own music file. */
  async function localAudio(id: string, dir: string) {
    const available = movieAvailability()
    if (!available.ok) throw new Error("The movie creator is off here.")
    const config = available.config
    let job = await ensureActive(id)
    const { input } = job
    if (input.narration && input.voiceId)
      for (const scene of job.scenes) {
        const text = scene.narration.trim()
        if (!text || job.narration[scene.id]?.status === "done") continue
        job = await ensureActive(id)
        const file = `narr-${scene.id}.wav`
        try {
          await speakLocally(config, input.voiceId, text, join(dir, file))
        } catch (error) {
          await ensureActive(id)
          const message = (error as Error).message.slice(0, 300)
          await setAsset(id, "narration", scene.id, {
            status: "failed",
            error: message,
          })
          throw new Error(`${scene.id}: ${message}`)
        }
        await setAsset(id, "narration", scene.id, { status: "done", file })
      }
    if (input.music && input.musicFile && job.music?.status !== "done") {
      const source = pickName(input.musicFile, await musicFiles(config))
      if (!source)
        throw new Error(
          `Music: ${input.musicFile} is no longer in the music folder.`
        )
      const file = `music${extname(source).toLowerCase()}`
      await copyFile(join(config.musicDir, source), join(dir, file))
      await setAsset(id, "music", "music", { status: "done", file })
    }
  }

  async function audio(id: string, dir: string) {
    let job = await ensureActive(id)
    const { input } = job
    if (input.audioSource === "local") return localAudio(id, dir)
    if (input.narration && input.voiceId)
      for (const scene of job.scenes) {
        if (!scene.narration.trim()) continue
        job = await ensureActive(id)
        await generateFile(
          job,
          dir,
          "narration",
          scene.id,
          job.narration[scene.id],
          `narr-${scene.id}.mp3`,
          () => ({
            model: "elevenlabs-tts",
            prompt: { text: scene.narration.trim() },
            media: {},
            settings: { voiceId: input.voiceId, model: "eleven_v4" },
          })
        )
      }
    if (input.music) {
      job = await ensureActive(id)
      const seconds = Math.ceil(totalSeconds(job.scenes))
      await generateFile(
        job,
        dir,
        "music",
        "music",
        job.music,
        "music.mp3",
        () => ({
          model: "elevenlabs-music",
          prompt: {
            text: `Instrumental film score, no vocals. ${input.style ? `${input.style}. ` : ""}Mood and story: ${input.idea}`.slice(
              0,
              4000
            ),
          },
          media: {},
          settings: {
            duration: Math.max(3, Math.min(MUSIC_MAX_SECONDS, seconds)),
            instrumental: true,
          },
        })
      )
    }
  }

  async function probeSeconds(job: MovieJob, dir: string, file: string) {
    const out = await run(
      await ffmpegPath(),
      ["-hide_banner", "-i", file],
      dir,
      job.id
    )
    return parseProbe(out.stderr)?.duration
  }

  async function assemble(id: string, dir: string) {
    const job = await ensureActive(id)
    const size = frameSize(job.input.aspect, job.input.resolution)
    const files: string[] = []
    const durations: number[] = []
    for (const scene of job.scenes) {
      const shot = job.shots[scene.id]
      if (!shot?.file) throw new Error(`${scene.id}: the shot is missing.`)
      const norm = `norm-${scene.id}.mp4`
      await ffmpeg(
        job,
        dir,
        normalizeArgs({ input: shot.file, output: norm, ...size })
      )
      files.push(norm)
      durations.push((await probeSeconds(job, dir, norm)) ?? scene.duration)
    }
    await ffmpeg(
      job,
      dir,
      joinArgs({
        files,
        durations,
        crossfade: job.input.crossfade,
        output: "video.mp4",
      })
    )
    const starts = sceneStarts(durations, job.input.crossfade)
    const seconds = movieSeconds(durations, job.input.crossfade)
    const narration = job.scenes.flatMap((scene, i) => {
      const asset = job.narration[scene.id]
      return asset?.status === "done" && asset.file
        ? [{ file: asset.file, start: starts[i]! + NARRATION_LEAD }]
        : []
    })
    let subtitles: string | null = null
    if (job.input.captions) {
      const words = narrationWords(
        job.scenes.map((scene, i) => ({
          text: scene.narration,
          start: starts[i]!,
          duration: durations[i]!,
        }))
      )
      if (words.length) {
        subtitles = "captions.ass"
        await writeFile(
          join(dir, subtitles),
          buildAss({
            words,
            start: 0,
            end: seconds,
            preset: "bold",
            platform: "none",
            ...size,
          })
        )
      }
    }
    const music =
      job.music?.status === "done" && job.music.file ? job.music.file : null
    await ffmpeg(
      job,
      dir,
      mixArgs({
        video: "video.mp4",
        output: "movie.mp4",
        seconds,
        narration,
        music,
        subtitles,
      })
    )
    await stat(join(dir, "movie.mp4"))
  }

  async function advance(id: string) {
    const job = await ensureActive(id)
    const dir = store.jobDir(id)
    await mkdir(dir, { recursive: true })
    await store.update(id, (j) => void (j.status = "shots"))
    if (isLocalShotModel(job.input.modelId)) await localShots(id, dir)
    else await cloudShots(id, dir)
    if (
      (job.input.music &&
        (job.input.audioSource !== "local" || job.input.musicFile)) ||
      (job.input.narration && job.input.voiceId)
    ) {
      await store.update(id, (j) => void (j.status = "audio"))
      await audio(id, dir)
    }
    await ensureActive(id)
    await store.update(id, (j) => void (j.status = "assembling"))
    await assemble(id, dir)
    await store.update(id, (j) => {
      if (j.status !== "canceled") {
        j.status = "done"
        j.outputs = ["movie.mp4"]
      }
    })
  }

  /** Runs until no job is working. Safe to call often. */
  async function kick(): Promise<void> {
    if (running) return
    running = true
    try {
      for (;;) {
        const next = (await store.list())
          .reverse()
          .find((j) => WORKING.includes(j.status))
        if (!next) break
        try {
          await advance(next.id)
        } catch (error) {
          if (error instanceof Canceled) continue
          const message = (error as Error).message.slice(0, 500)
          await store.update(next.id, (j) => {
            if (j.status !== "canceled") {
              j.status = "failed"
              j.error = message
            }
          })
        }
      }
    } finally {
      running = false
    }
  }

  function stop(id: string) {
    children.get(id)?.kill()
  }

  return { kick, stop, isRunning: () => running }
}

export type MovieWorker = ReturnType<typeof createMovieWorker>

function shotPrompt(scene: { prompt: string; camera: string }): string {
  return [scene.prompt, scene.camera ? `Camera: ${scene.camera}.` : ""]
    .filter(Boolean)
    .join(" ")
}
