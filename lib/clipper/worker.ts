import "server-only"

import { spawn, type ChildProcess } from "node:child_process"
import { existsSync } from "node:fs"
import { copyFile, mkdir, writeFile } from "node:fs/promises"
import { join } from "node:path"

import { detectFfmpeg } from "@/lib/local-gpu/ffmpeg"
import { detectHardware, recommend } from "@/lib/local-gpu/hardware"
import { openAiJsonResponse } from "@/lib/providers/openai"

import { buildAss } from "./captions"
import type { ClipperConfig } from "./config"
import { downloadSource } from "./download"
import { buildRenderArgs, outputSize, parseProbe } from "./ffmpeg-args"
import { WORKING, type ClipperJob, type ClipperStore } from "./jobs"
import {
  heuristicPlan,
  LLM_PLAN_JSON_SCHEMA,
  transcriptForLlm,
  validateLlmPlan,
  type PlannedClip,
  type PlanOptions,
} from "./planner"
import { writeHeadline } from "./headline"
import { listMusic, pickTrack, type MusicMood } from "./music"
import {
  BEST_CLIP_ID,
  bestOfSeconds,
  buildShortArgs,
  editedDuration,
  needsProxies,
  segmentProxyArgs,
  sfxTrackWav,
  sceneCuts,
  workFrame,
  emphasisTimes,
  overlapFor,
  planBestOf,
  planShort,
  retimeWords,
  shortTitle,
  SHORT_DEFAULTS,
  toneFor,
  TONES,
  type Tone,
} from "./shorts"
import { normalizeSourceUrl } from "./source"
import { parseWhisperOutput, type Transcript } from "./transcript"
import { writeZip } from "./zip"

/**
 * The clipper's in-process worker (decision 13.42): one job at a time,
 * one step at a time, re-reading the job between steps so cancel takes
 * effect; cancel also kills the running ffmpeg or Python process.
 */

const SCRIPT = join(
  /* turbopackIgnore: true */ process.cwd(),
  "scripts",
  "clipper",
  "transcribe.py"
)

export const MAX_SOURCE_SECONDS = 3 * 60 * 60

/** Bold fonts for short titles, first one found wins. */
const TITLE_FONTS = [
  "C:/Windows/Fonts/impact.ttf",
  "C:/Windows/Fonts/arialbd.ttf",
  "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf",
  "/System/Library/Fonts/Supplemental/Impact.ttf",
]

type Run = { code: number | null; stdout: string; stderr: string }

class Canceled extends Error {}

export type WhisperCheck =
  { ok: true; version: string; cuda: boolean } | { ok: false; error: string }

export function createClipperWorker(
  store: ClipperStore,
  config: ClipperConfig
) {
  const children = new Map<string, ChildProcess>()
  const aborts = new Map<string, AbortController>()
  let running = false
  let whisper: { at: number; result: WhisperCheck } | undefined

  function run(
    command: string,
    args: string[],
    options: { cwd?: string; jobId?: string; keepStdout?: boolean } = {}
  ): Promise<Run> {
    return new Promise((resolve, reject) => {
      const child = spawn(command, args, {
        cwd: options.cwd,
        stdio: ["ignore", "pipe", "pipe"],
        windowsHide: true,
      })
      if (options.jobId) children.set(options.jobId, child)
      let stdout = ""
      let stderr = ""
      child.stdout.on("data", (c: Buffer) => {
        stdout = options.keepStdout
          ? stdout + c.toString()
          : (stdout + c.toString()).slice(-4000)
      })
      child.stderr.on("data", (c: Buffer) => {
        stderr = (stderr + c.toString()).slice(-8000)
      })
      child.on("error", (error) => {
        if (options.jobId) children.delete(options.jobId)
        reject(error)
      })
      child.on("close", (code) => {
        if (options.jobId) children.delete(options.jobId)
        resolve({ code, stdout, stderr })
      })
    })
  }

  async function checkWhisper(): Promise<WhisperCheck> {
    if (whisper?.result.ok || (whisper && Date.now() - whisper.at < 30_000))
      return whisper.result
    let result: WhisperCheck
    try {
      const out = await run(config.python, [SCRIPT, "--check"])
      const parsed = JSON.parse(out.stdout.trim().split(/\r?\n/).pop() || "{}")
      result =
        out.code === 0 && parsed.ok
          ? {
              ok: true,
              version: String(parsed.version),
              cuda: Boolean(parsed.cuda),
            }
          : { ok: false, error: String(parsed.error ?? out.stderr.slice(-300)) }
    } catch (error) {
      result = { ok: false, error: (error as Error).message }
    }
    whisper = { at: Date.now(), result }
    return result
  }

  async function ffmpegPath(): Promise<string> {
    const ffmpeg = await detectFfmpeg()
    if (!ffmpeg)
      throw new Error(
        "ffmpeg is missing. Install it or set LOCAL_GPU_FFMPEG (docs/local-gpu.md)."
      )
    return ffmpeg.path
  }

  async function plan(
    transcript: Transcript,
    options: PlanOptions
  ): Promise<{ planner: "openai" | "heuristic"; clips: PlannedClip[] }> {
    const openai = config.openai
    if (openai) {
      const instructions = [
        "You pick short-form highlight clips from a video transcript.",
        `Return up to ${options.count} non-overlapping clips, each ${options.minSeconds}-${options.maxSeconds} seconds long.`,
        "Start and end on the sentence boundaries given as [start-end] seconds.",
        "Prefer strong hooks, questions, punchlines, surprising claims and clear topic changes; every clip must make sense on its own.",
        "score: 0-100. reason: one line naming the cue, e.g. 'strong hook: ...'. title: under 60 characters. hashtags: 3-8, no spaces.",
      ].join(" ")
      for (let attempt = 0; attempt < 2; attempt++) {
        try {
          const raw = await openAiJsonResponse({
            ...openai,
            instructions,
            input: transcriptForLlm(transcript),
            schemaName: "clip_plan",
            schema: LLM_PLAN_JSON_SCHEMA,
          })
          const clips = validateLlmPlan(raw, transcript, options)
          if (clips?.length) return { planner: "openai", clips }
        } catch (error) {
          console.warn("[clipper] OpenAI plan failed", (error as Error).message)
        }
      }
    }
    return { planner: "heuristic", clips: heuristicPlan(transcript, options) }
  }

  async function ensureActive(id: string): Promise<ClipperJob> {
    const job = await store.get(id)
    if (!job || job.status === "canceled") throw new Canceled()
    return job
  }

  async function advance(id: string): Promise<void> {
    let job = await ensureActive(id)
    const dir = store.jobDir(id)
    await mkdir(dir, { recursive: true })

    if (job.status === "rendering") return render(job, dir)

    if (!job.input) {
      const normalized = normalizeSourceUrl(job.source.url ?? "")
      if (!normalized.ok) throw new Error(normalized.error)
      await store.update(id, (j) => void (j.status = "downloading"))
      const abort = new AbortController()
      aborts.set(id, abort)
      try {
        await downloadSource(normalized, join(dir, "source.mp4"), abort.signal)
      } finally {
        aborts.delete(id)
      }
      job = (await store.update(id, (j) => void (j.input = "source.mp4")))!
    }
    job = await ensureActive(id)
    if (!job.probe) {
      const out = await run(
        await ffmpegPath(),
        ["-hide_banner", "-i", job.input!],
        {
          cwd: dir,
        }
      )
      const probe = parseProbe(out.stderr)
      if (!probe) throw new Error("ffmpeg found no video stream in the source.")
      if (probe.duration > MAX_SOURCE_SECONDS)
        throw new Error("Sources up to 3 hours.")
      if (!probe.hasAudio)
        throw new Error("The source has no audio track to transcribe.")
      job = (await store.update(id, (j) => void (j.probe = probe)))!
    }
    job = await ensureActive(id)
    if (!job.transcript) {
      const check = await checkWhisper()
      if (!check.ok)
        throw new Error(
          "faster-whisper is not set up. Install it (pip install faster-whisper) and set LOCAL_CLIPPER_PYTHON; see docs/local-gpu.md."
        )
      await store.update(id, (j) => void (j.status = "transcribing"))
      const out = await run(
        config.python,
        [
          SCRIPT,
          job.input!,
          "--model",
          config.whisperModel,
          "--device",
          config.whisperDevice,
        ],
        { cwd: dir, jobId: id, keepStdout: true }
      )
      await ensureActive(id)
      if (out.code !== 0)
        throw new Error(
          `Transcription failed: ${out.stderr.trim().split(/\r?\n/).pop() ?? out.code}`
        )
      const transcript = parseWhisperOutput(out.stdout)
      if (!transcript.words.length)
        throw new Error("No speech was found in the source.")
      job = (await store.update(id, (j) => void (j.transcript = transcript)))!
    }
    job = await ensureActive(id)
    await store.update(id, (j) => void (j.status = "planning"))
    const planned = await plan(job.transcript!, job.options)
    await ensureActive(id)
    // A "best moments" short over the whole video (13.57), offered first.
    const duration = job.probe?.duration ?? job.transcript!.duration
    const best: PlannedClip[] =
      duration >= 40
        ? [
            {
              id: BEST_CLIP_ID,
              start: 0,
              end: Math.round(duration * 100) / 100,
              score: 100,
              reason:
                `Best moments of the whole video, edited into one short of about ${bestOfSeconds(job.options.maxSeconds)} s.`,
              title: "Best moments",
              hashtags: [],
            },
          ]
        : []
    await store.update(id, (j) => {
      j.planner = planned.planner
      j.clips = [...best, ...planned.clips]
      j.status = "ready"
    })
  }

  /** One edited short (decision 13.56): hook, jump cuts, layout, title. */
  async function renderShort(
    job: ClipperJob,
    clip: PlannedClip,
    dir: string,
    ffmpeg: string,
    encoder: "libx264" | "h264_nvenc"
  ): Promise<void> {
    const settings = job.render!
    const base = `clip-${clip.id}`
    const transcript = job.transcript!
    const plan =
      clip.id === BEST_CLIP_ID
        ? planBestOf(
            transcript.words,
            transcript.energy,
            job.probe!.duration,
            bestOfSeconds(job.options.maxSeconds)
          )
        : planShort(transcript.words, clip, {
            ...SHORT_DEFAULTS,
            minSeconds: job.options.minSeconds,
          })

    // Tone (13.57): the one picked, or matched to the moment.
    const spokenWords = transcript.words.filter((w) =>
      plan.segments.some((s) => w.start >= s.start && w.end <= s.end)
    )
    const span = plan.segments.flatMap((s) =>
      transcript.energy.slice(Math.floor(s.start), Math.ceil(s.end))
    )
    const tone: Tone =
      !settings.tone || settings.tone === "auto"
        ? toneFor(spokenWords, span, plan.duration)
        : settings.tone
    const overlap = overlapFor(plan.segments, tone)
    const duration = editedDuration(plan.segments, overlap)

    // Music: the tone's mood unless a mood was picked; none if the library
    // has no track yet.
    let music: { file: string; volume: number } | null = null
    const choice = settings.music ?? "auto"
    if (choice !== "none") {
      const musicDir = join(config.dataDir, "music")
      const mood: MusicMood = choice === "auto" ? TONES[tone].music : choice
      const track = pickTrack(
        await listMusic(musicDir),
        mood,
        Math.round(clip.start * 10)
      )
      if (track) music = { file: join(musicDir, track), volume: 0.22 }
    }
    let subtitles: string | null = null
    if (settings.captions !== "none") {
      subtitles = `${base}.ass`
      await writeFile(
        join(dir, subtitles),
        buildAss({
          words: retimeWords(transcript.words, plan.segments, overlap),
          start: 0,
          end: duration,
          preset: settings.captions,
          platform: settings.platform,
          width: 1080,
          height: 1920,
          pop: true,
        })
      )
    }
    // The headline (13.62): written by the local AI, never a line of
    // dialogue; an AI planner's title otherwise; none for heuristic plans,
    // whose titles are the clip's first line. Title and font sit in the job
    // folder: no drive colons to escape.
    const titleText =
      (await writeHeadline(spokenWords.map((w) => w.word).join(" "))) ??
      (job.planner === "openai" && clip.id !== BEST_CLIP_ID ? clip.title : "")
    await ensureActive(job.id)
    let title: { textFile: string; fontFile: string } | null = null
    const font = TITLE_FONTS.find((f) => existsSync(f))
    if (font && titleText.trim()) {
      await copyFile(font, join(dir, "title-font.ttf"))
      await writeFile(join(dir, `${base}.title.txt`), shortTitle(titleText))
      title = { textFile: `${base}.title.txt`, fontFile: "title-font.ttf" }
    }
    // Above 1080p: cut each segment to a 1080p file first, one at a time,
    // so the edit never holds several 4K decoders in memory (13.61).
    const source = { width: job.probe!.width, height: job.probe!.height }
    let segmentInputs: string[] | undefined
    if (needsProxies(source)) {
      segmentInputs = []
      for (const [i, segment] of plan.segments.entries()) {
        const proxy = `${base}.seg${i}.mp4`
        const cut = await run(
          ffmpeg,
          segmentProxyArgs({
            input: job.input!,
            output: proxy,
            segment,
            source,
            hasAudio: job.probe!.hasAudio,
          }),
          { cwd: dir, jobId: job.id }
        )
        await ensureActive(job.id)
        if (cut.code !== 0)
          throw new Error(
            `ffmpeg could not cut segment ${i} of ${clip.id}: ${cut.stderr.trim().split(/\r?\n/).slice(-1)[0] ?? ""}`
          )
        segmentInputs.push(proxy)
      }
    }
    // Whooshes on scene changes, except for the emotional tone (13.62).
    let sfxFile: string | undefined
    const cuts = sceneCuts(plan.segments, overlap)
    if (tone !== "emotional" && cuts.length) {
      sfxFile = `${base}.sfx.wav`
      await writeFile(join(dir, sfxFile), sfxTrackWav(cuts, duration))
    }
    const args = (use: "libx264" | "h264_nvenc") =>
      buildShortArgs({
        input: job.input!,
        output: `${base}.mp4`,
        segments: plan.segments,
        duration,
        tone,
        // Zoom punches suit hype and comedy; whooshes all but emotional.
        emphasis:
          tone === "hype" || tone === "funny"
            ? emphasisTimes(transcript.words, plan.segments)
            : undefined,
        sfxFile,
        layout: settings.layout ?? "focus",
        subtitles,
        title,
        hasAudio: job.probe!.hasAudio,
        fps: job.probe!.fps ?? 30,
        source: segmentInputs
          ? { width: workFrame(source).w, height: workFrame(source).h }
          : source,
        segmentInputs,
        music,
        encoder: use,
      })
    let out = await run(ffmpeg, args(encoder), { cwd: dir, jobId: job.id })
    if (out.code !== 0 && encoder === "h264_nvenc") {
      await ensureActive(job.id)
      out = await run(ffmpeg, args("libx264"), { cwd: dir, jobId: job.id })
    }
    await ensureActive(job.id)
    if (out.code !== 0)
      throw new Error(
        `ffmpeg failed on ${clip.id}: ${out.stderr.trim().split(/\r?\n/).slice(-2).join(" ")}`
      )
    await store.update(job.id, (j) => {
      j.render!.done.push(clip.id)
      if (!j.outputs.includes(`${base}.mp4`)) j.outputs.push(`${base}.mp4`)
    })
  }

  async function render(job: ClipperJob, dir: string): Promise<void> {
    const settings = job.render!
    const ffmpeg = await ffmpegPath()
    const size = outputSize(settings.reframe, job.probe!)
    const encoder =
      config.encoder === "auto"
        ? recommend(await detectHardware()).encoder
        : config.encoder
    for (const clipId of settings.clipIds) {
      job = await ensureActive(job.id)
      if (job.render!.done.includes(clipId)) continue
      const clip = job.clips.find((c) => c.id === clipId)
      if (!clip) continue
      if (settings.style === "short") {
        await renderShort(job, clip, dir, ffmpeg, encoder)
        continue
      }
      const base = `clip-${clip.id}`
      let subtitles: string | null = null
      if (settings.captions !== "none") {
        subtitles = `${base}.ass`
        await writeFile(
          join(dir, subtitles),
          buildAss({
            words: job.transcript!.words,
            start: clip.start,
            end: clip.end,
            preset: settings.captions,
            platform:
              settings.reframe === "vertical" ? settings.platform : "none",
            ...size,
          })
        )
      }
      const args = (use: "libx264" | "h264_nvenc") =>
        buildRenderArgs({
          input: job.input!,
          output: `${base}.mp4`,
          start: clip.start,
          end: clip.end,
          reframe: settings.reframe,
          subtitles,
          fade: settings.fade,
          hasAudio: job.probe!.hasAudio,
          encoder: use,
        })
      let out = await run(ffmpeg, args(encoder), { cwd: dir, jobId: job.id })
      // The RTX encoder can be missing or busy (old driver, another app):
      // the processor encodes instead, same quality settings.
      if (out.code !== 0 && encoder === "h264_nvenc") {
        await ensureActive(job.id)
        out = await run(ffmpeg, args("libx264"), { cwd: dir, jobId: job.id })
      }
      await ensureActive(job.id)
      if (out.code !== 0)
        throw new Error(
          `ffmpeg failed on ${clip.id}: ${out.stderr.trim().split(/\r?\n/).slice(-2).join(" ")}`
        )
      await store.update(job.id, (j) => {
        j.render!.done.push(clipId)
        if (!j.outputs.includes(`${base}.mp4`)) j.outputs.push(`${base}.mp4`)
      })
    }
    job = await ensureActive(job.id)
    const rendered = job.clips.filter((c) => job.render!.done.includes(c.id))
    const notes = rendered
      .map(
        (c) =>
          `clip-${c.id}.mp4  ${c.start.toFixed(1)}-${c.end.toFixed(1)} s  score ${c.score}\n${c.title}\n${c.reason}\n${c.hashtags.join(" ")}\n`
      )
      .join("\n")
    await writeFile(join(dir, "clips.txt"), notes)
    await writeZip(join(dir, "clips.zip"), [
      ...rendered.map((c) => ({
        name: `clip-${c.id}.mp4`,
        path: join(dir, `clip-${c.id}.mp4`),
      })),
      { name: "clips.txt", data: Buffer.from(notes, "utf8") },
    ])
    await store.update(job.id, (j) => {
      if (!j.outputs.includes("clips.zip")) j.outputs.push("clips.zip")
      j.status = "done"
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
    aborts.get(id)?.abort()
  }

  return { kick, stop, checkWhisper, isRunning: () => running }
}

export type ClipperWorker = ReturnType<typeof createClipperWorker>
