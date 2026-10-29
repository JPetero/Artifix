import { mkdir, readFile, rename, rm, stat, writeFile } from "node:fs/promises"
import { extname, join } from "node:path"

import {
  ComfyError,
  historyFailed,
  historyFiles,
  type ComfyClient,
} from "./comfy-client"
import { diagnose, explainEngineFailure, memoryAdvice } from "@/lib/engines/diagnose"

import { labelFont, probeDuration, runFfmpeg, type Ffmpeg } from "./ffmpeg"
import { ACTIVE, movable, runOrder, type JobStep, type JobStore, type LocalGpuJob } from "./jobs"
import { addPngText, PNG_LABEL_ENTRIES } from "./labels"
import {
  labelImageArgs,
  labelVideoArgs,
  lastFrameArgs,
  planStitchChunks,
  stitchArgs,
  stitchSequenceArgs,
} from "./longform"
import type { ProgressState } from "./progress"
import { buildWorkflow, outputFps, resolveParams } from "./workflows"

/**
 * Advances Local GPU jobs one step per tick: submit to ComfyUI, poll
 * /history, download through /view to local disk, label, and for
 * long-form extract the last frame for the next clip and stitch at the end.
 * An unreachable ComfyUI leaves jobs as they are (overnight runs survive a
 * restart of ComfyUI); any other error fails the job, which can be retried.
 *
 * Decision 13.65: at most `maxInFlight` prompts sit in ComfyUI at a time
 * (default 1: one GPU, one job), so "queued" means queued here and cancel or
 * retry never races ComfyUI's own queue; a prompt ComfyUI lost (restart,
 * cleared queue) fails instead of running forever; every output is checked
 * before it counts as done.
 */

export const CLIENT_ID = "artifix-local-gpu"

/** Automatic retries per step of a long-form or scenes job (13.66). */
export const AUTO_RETRIES = 2

/** Polls without a history entry or queue slot before a prompt counts as lost. */
export const LOST_AFTER = 3

export const LOST_PROMPT =
  "ComfyUI no longer has this prompt (it restarted or its queue was cleared). Retry to run it again; finished outputs are kept."

/** A plain-language reason for common ComfyUI failures (13.85). */
export const explainFailure = explainEngineFailure

const PNG_SIGNATURE = "89504e470d0a1a0a"

/** Cheap container checks before decoding (empty, truncated, wrong type). */
export function checkOutputBytes(bytes: Buffer, ext: string): string | null {
  if (!bytes.length) return "ComfyUI returned an empty output file."
  if (ext === ".png" && bytes.subarray(0, 8).toString("hex") !== PNG_SIGNATURE)
    return "The output image is not a valid PNG."
  if (ext === ".mp4" && bytes.subarray(4, 8).toString("latin1") !== "ftyp")
    return "The output video is not a valid MP4."
  return null
}

/** Decodes every frame; ffmpeg exits non-zero on the first decode error. */
export const verifyVideoArgs = (file: string) => [
  "-v",
  "error",
  "-xerror",
  "-i",
  file,
  "-f",
  "null",
  "-",
]

export function createRunner(deps: {
  store: JobStore
  client: ComfyClient
  ffmpeg: () => Promise<Ffmpeg | null>
  progress?: ProgressState
  /** Prompts allowed in ComfyUI at once (LOCAL_GPU_MAX_IN_FLIGHT). */
  maxInFlight?: number
  /** Clips per stitch chunk for long videos (default 24). */
  stitchChunk?: number
  /** True while something else needs the whole GPU (LoRA training, 13.68). */
  paused?: () => boolean
}) {
  const { store, client } = deps
  const maxInFlight = Math.max(1, Math.min(4, deps.maxInFlight ?? 1))

  async function saveImage(
    bytes: Buffer,
    dir: string,
    base: string,
    visible: boolean
  ): Promise<{ name: string; drawn: boolean }> {
    let png = bytes
    let drawn = false
    const ff = visible ? await deps.ffmpeg() : null
    if (ff) {
      const raw = join(dir, `${base}.raw.png`)
      const labeled = join(dir, `${base}.labeled.png`)
      await writeFile(raw, bytes)
      try {
        await runFfmpeg(ff.path, labelImageArgs(raw, labeled, labelFont()))
        png = await readFile(labeled)
        drawn = true
      } catch {
        // keep the unlabeled pixels; metadata below still labels it
      }
      await rm(raw, { force: true })
      await rm(labeled, { force: true })
    }
    const name = `${base}.png`
    await writeFile(join(dir, name), addPngText(png, PNG_LABEL_ENTRIES))
    return { name, drawn }
  }

  async function saveVideo(
    bytes: Buffer,
    dir: string,
    base: string,
    visible: boolean,
    label: boolean
  ): Promise<{ name: string; drawn: boolean }> {
    const name = `${base}.mp4`
    if (!label) {
      await writeFile(join(dir, name), bytes)
      return { name, drawn: false }
    }
    const ff = await deps.ffmpeg()
    if (!ff) throw new Error("Video jobs need ffmpeg (see docs/local-gpu.md).")
    const raw = join(dir, `${base}.raw.mp4`)
    await writeFile(raw, bytes)
    let drawn = visible
    try {
      await runFfmpeg(
        ff.path,
        labelVideoArgs({
          input: raw,
          out: join(dir, name),
          label: visible,
          fontFile: labelFont(),
        })
      )
    } catch (error) {
      if (!visible) throw error
      drawn = false
      await runFfmpeg(
        ff.path,
        labelVideoArgs({ input: raw, out: join(dir, name), label: false })
      )
    }
    await rm(raw, { force: true })
    return { name, drawn }
  }

  /** A video that cannot be decoded end to end fails the step (retryable). */
  async function verifyVideo(path: string) {
    const ff = await deps.ffmpeg()
    if (!ff) return
    try {
      await runFfmpeg(ff.path, verifyVideoArgs(path))
    } catch (error) {
      await rm(path, { force: true })
      throw new Error(
        `The output video is corrupt and was discarded: ${(error as Error).message.slice(0, 300)}`
      )
    }
  }

  /** Uploads another step's PNG, or the last frame of its clip, to ComfyUI. */
  async function imageFromStep(
    job: LocalGpuJob,
    from: NonNullable<JobStep["from"]>
  ): Promise<string> {
    const dir = store.jobDir(job.id)
    const source = job.steps[from.step]
    const file = source?.outputs[0]
    if (!source || source.status !== "done" || !file)
      throw new Error(`Step ${from.step + 1} has no output to start from.`)
    if (from.frame === "image")
      return client.uploadImage(
        await readFile(join(dir, file)),
        `${job.id}-${file}`
      )
    const ff = await deps.ffmpeg()
    if (!ff) throw new Error("Long videos need ffmpeg (see docs/local-gpu.md).")
    const frame = join(dir, `last-${source.index}.png`)
    await runFfmpeg(ff.path, lastFrameArgs(join(dir, file), frame))
    return client.uploadImage(
      await readFile(frame),
      `${job.id}-last-${source.index}.png`
    )
  }

  async function submitStep(job: LocalGpuJob, index: number) {
    const step = job.steps[index]!
    let image = step.image
    if (!image && step.from) image = await imageFromStep(job, step.from)
    else if (!image && job.kind === "longform" && index > 0)
      image = await imageFromStep(job, { step: index - 1, frame: "last" })
    const params = resolveParams(step.workflow, {
      ...job.params,
      prompt: step.prompt,
      model: step.model ?? job.params.model,
      image,
      seed: step.seed ?? job.params.seed + index,
      ...step.overrides,
    })
    const workflow = buildWorkflow(step.workflow, params, `${job.id}-${index}`)
    const promptId = await client.submit(workflow, CLIENT_ID)
    await store.update(job.id, (j) => {
      j.status = "running"
      j.error = undefined
      Object.assign(j.steps[index]!, {
        status: "submitted",
        promptId,
        image,
        nodeCount: Object.keys(workflow).length,
        submittedAt: new Date().toISOString(),
        lostPolls: 0,
      })
    })
  }

  /** True while ComfyUI still has the prompt queued or running. */
  async function inComfyQueue(promptId: string): Promise<boolean> {
    const queue = await client.queue()
    return [
      ...(queue.queue_running ?? []),
      ...(queue.queue_pending ?? []),
    ].some((item) => item[1] === promptId)
  }

  async function pollStep(job: LocalGpuJob, index: number) {
    const step = job.steps[index]!
    let entry = await client.history(step.promptId!)
    if (!entry) {
      if (await inComfyQueue(step.promptId!)) {
        if (step.lostPolls)
          await store.update(job.id, (j) => {
            j.steps[index]!.lostPolls = 0
          })
        return
      }
      // It may have finished between the two calls.
      entry = await client.history(step.promptId!)
      if (!entry) {
        const lost = (step.lostPolls ?? 0) + 1
        if (lost >= LOST_AFTER) throw new Error(LOST_PROMPT)
        await store.update(job.id, (j) => {
          j.steps[index]!.lostPolls = lost
        })
        return
      }
    }
    const failure = historyFailed(entry)
    if (failure) throw new Error(explainFailure(failure))
    if (entry.status && entry.status.completed === false) return
    const dir = store.jobDir(job.id)
    await mkdir(dir, { recursive: true })
    const outputs: string[] = []
    let drawn = true
    const files = historyFiles(entry)
    if (!files.length)
      throw new Error("ComfyUI finished without an output file.")
    // Single jobs and batch variations are finished pieces of their own;
    // long-form and scene clips are raw parts of one stitched video.
    const ownPiece = job.kind === "single" || job.kind === "batch"
    for (const [n, file] of files.entries()) {
      const bytes = await client.view(file)
      const ext = extname(file.filename).toLowerCase()
      const invalid = checkOutputBytes(bytes, ext)
      if (invalid) throw new Error(invalid)
      const base =
        step.role === "keyframe"
          ? `key-${index}`
          : ownPiece
            ? `${index}-${n}`
            : `clip-${index}`
      // A visible label on a keyframe would be animated into the video;
      // the stitched result gets the label instead.
      const saved =
        ext === ".png"
          ? await saveImage(bytes, dir, base, job.labelVisible && ownPiece)
          : await saveVideo(bytes, dir, base, job.labelVisible, ownPiece)
      if (ext !== ".png") await verifyVideo(join(dir, saved.name))
      // A missing, empty or garbled file is a failed run, not a finished one.
      if (!(await isValidMedia(join(dir, saved.name))))
        throw new Error(`Output ${saved.name} is missing or corrupt.`)
      drawn &&= saved.drawn
      outputs.push(saved.name)
      if (!ownPiece) break
    }
    deps.progress?.forget(step.promptId!)
    await store.update(job.id, (j) => {
      Object.assign(j.steps[index]!, {
        status: "done",
        outputs,
        finishedAt: new Date().toISOString(),
        error: undefined,
      })
      if (j.kind === "single") {
        j.outputs = outputs
        j.labelDrawn = j.labelVisible ? drawn : undefined
        j.status = "done"
      }
      if (j.kind === "batch") {
        j.outputs = j.steps.flatMap((s) => s.outputs)
        j.labelDrawn = j.labelVisible
          ? drawn && j.labelDrawn !== false
          : undefined
      }
    })
  }

  /** PNG signature or an MP4 "ftyp" box at the start of the file. */
  async function isValidMedia(path: string): Promise<boolean> {
    const info = await stat(path).catch(() => null)
    if (!info || info.size < 16) return false
    const head = (await readFile(path)).subarray(0, 16)
    if (path.endsWith(".png"))
      return head
        .subarray(0, 8)
        .equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))
    if (path.endsWith(".mp4"))
      return head.subarray(4, 8).toString("latin1") === "ftyp"
    return true
  }

  /** A batch ends when no variation is waiting: done, or failed with a count. */
  async function finishBatch(job: LocalGpuJob) {
    const failed = job.steps.filter((s) => s.status === "failed").length
    await store.update(job.id, (j) => {
      j.outputs = j.steps.flatMap((s) => s.outputs)
      if (failed) {
        j.status = "failed"
        j.error = `${failed} of ${j.steps.length} variations failed; retry redoes only those.`
      } else {
        j.status = "done"
        j.error = undefined
      }
    })
  }

  async function stitch(job: LocalGpuJob) {
    const ff = await deps.ffmpeg()
    if (!ff) throw new Error("Long-form needs ffmpeg (see docs/local-gpu.md).")
    await store.update(job.id, (j) => {
      j.status = "stitching"
    })
    const dir = store.jobDir(job.id)
    const files = job.steps.map((s) => join(dir, s.outputs[0]!))
    const base = {
      files,
      out: join(dir, "longform.mp4"),
      clipSeconds: job.longform?.clipSeconds ?? 5,
      crossfade: job.longform?.crossfade ?? 0,
    }
    let drawn = job.labelVisible
    try {
      await runFfmpeg(
        ff.path,
        stitchArgs({ ...base, label: job.labelVisible, fontFile: labelFont() })
      )
    } catch (error) {
      if (!job.labelVisible) throw error
      drawn = false
      await runFfmpeg(ff.path, stitchArgs({ ...base, label: false }))
    }
    await store.update(job.id, (j) => {
      j.outputs = ["longform.mp4"]
      j.labelDrawn = j.labelVisible ? drawn : undefined
      j.status = "done"
    })
  }

  /**
   * Scenes (13.66): seamless cuts inside a segment, crossfades between
   * segments, in chunks of 24 clips (near-lossless), then one final pass
   * with the label and metadata. Finished chunks are reused on a retry.
   */
  async function stitchScenes(job: LocalGpuJob) {
    const ff = await deps.ffmpeg()
    if (!ff) throw new Error("Long videos need ffmpeg (see docs/local-gpu.md).")
    await store.update(job.id, (j) => {
      j.status = "stitching"
    })
    const dir = store.jobDir(job.id)
    const clips = job.steps.filter((s) => s.role !== "keyframe")
    const files = clips.map((s) => join(dir, s.outputs[0]!))
    // Smoothed clips (13.69) play at twice the generated frame rate.
    const fps = outputFps(job.params)
    const seconds = job.scenes?.clipSeconds ?? job.params.frames / job.params.fps
    // Measured, not assumed: crossfade offsets must fit the real files.
    const length = async (file: string) =>
      (await probeDuration(ff.path, file)) ?? seconds
    const clipLengths = await Promise.all(files.map(length))
    const transitions = job.scenes?.transitions ?? clips.slice(1).map(() => 0)
    const drop = clips.map((s) => s.from?.frame === "last")
    const chunks = planStitchChunks(files.length, deps.stitchChunk)
    let inputs = files
    let durations = clipLengths
    let joins = transitions
    let dropFirst = drop
    if (chunks.length > 1) {
      inputs = []
      durations = []
      for (const [k, chunk] of chunks.entries()) {
        const out = join(dir, `chunk-${k}.mp4`)
        const exists = await readFile(out).then(
          () => true,
          () => false
        )
        if (!exists) {
          await runFfmpeg(
            ff.path,
            stitchSequenceArgs({
              files: files.slice(chunk.start, chunk.end),
              durations: clipLengths.slice(chunk.start, chunk.end),
              transitions: transitions.slice(chunk.start, chunk.end - 1),
              fps,
              out: `${out}.tmp.mp4`,
              label: false,
              intermediate: true,
              // A chunk's first clip keeps its frame here; the final pass
              // drops it when it continues the previous chunk.
              dropFirstFrame: drop
                .slice(chunk.start, chunk.end)
                .map((d, i) => i > 0 && d),
            })
          )
          await verifyVideo(`${out}.tmp.mp4`)
          await rename(`${out}.tmp.mp4`, out)
        }
        inputs.push(out)
        durations.push(await length(out))
      }
      joins = chunks.slice(1).map((c) => transitions[c.start - 1]!)
      dropFirst = chunks.map((c, k) => k > 0 && drop[c.start]!)
    }
    const out = join(dir, "scenes.mp4")
    const base = {
      files: inputs,
      durations,
      transitions: joins,
      fps,
      out,
      dropFirstFrame: dropFirst,
    }
    let drawn = job.labelVisible
    try {
      await runFfmpeg(
        ff.path,
        stitchSequenceArgs({
          ...base,
          label: job.labelVisible,
          fontFile: labelFont(),
        })
      )
    } catch (error) {
      if (!job.labelVisible) throw error
      drawn = false
      await runFfmpeg(ff.path, stitchSequenceArgs({ ...base, label: false }))
    }
    await verifyVideo(out)
    for (const [k] of chunks.entries())
      if (chunks.length > 1)
        await rm(join(dir, `chunk-${k}.mp4`), { force: true })
    await store.update(job.id, (j) => {
      j.outputs = ["scenes.mp4"]
      j.labelDrawn = j.labelVisible ? drawn : undefined
      j.status = "done"
    })
  }

  /** Answers true when it submitted a prompt to ComfyUI. */
  async function advance(job: LocalGpuJob, mayStart: boolean) {
    // A batch skips variations that failed; the others carry on.
    const index =
      job.kind === "batch"
        ? job.steps.findIndex(
            (s) => s.status === "pending" || s.status === "submitted"
          )
        : job.steps.findIndex((s) => s.status !== "done")
    if (index === -1) {
      if (job.kind === "longform") await stitch(job)
      if (job.kind === "scenes") await stitchScenes(job)
      if (job.kind === "batch") await finishBatch(job)
      return false
    }
    const step = job.steps[index]!
    if (step.status === "pending" && mayStart) {
      await submitStep(job, index)
      return true
    }
    if (step.status === "submitted") await pollStep(job, index)
    return false
  }

  return {
    /**
     * Advances every active job once, oldest first: polls what ComfyUI
     * holds, then starts pending steps while fewer than maxInFlight prompts
     * are in ComfyUI. Answers how many jobs are still active.
     */
    async tick(): Promise<number> {
      const jobs = runOrder(await store.list())
      const active = jobs.filter((j) => ACTIVE.includes(j.status))
      let inFlight = active.filter((j) =>
        j.steps.some((s) => s.status === "submitted")
      ).length
      for (const job of active) {
        try {
          const wasInFlight = job.steps.some((s) => s.status === "submitted")
          const mayStart = inFlight < maxInFlight && !deps.paused?.()
          if (await advance(job, mayStart)) inFlight += 1
          else if (wasInFlight) {
            const now = await store.get(job.id)
            if (!now?.steps.some((s) => s.status === "submitted")) inFlight -= 1
          }
        } catch (error) {
          const unreachable = error instanceof ComfyError && !error.status
          let message =
            error instanceof Error ? error.message : "Local GPU job failed."
          // Out of memory: free what ComfyUI still holds so the retry starts
          // clean, and say what size to try instead (decision 13.86).
          if (/out-of-memory$/.test(diagnose(message)?.id ?? "")) {
            await client.free().catch(() => {})
            message = `${message} ${memoryAdvice(job.params)}`
          }
          if (!unreachable && job.steps.some((s) => s.status === "submitted"))
            inFlight -= 1
          await store.update(job.id, (j) => {
            j.error = message
            if (unreachable) return
            if (j.kind === "batch") {
              // Only this variation fails; the next one runs on the next tick.
              const step = j.steps.find(
                (s) => s.status === "submitted" || s.status === "pending"
              )
              if (step)
                Object.assign(step, { status: "failed", error: message })
              return
            }
            // Long jobs run for days: a failed step retries by itself
            // (a lost prompt, a one-off out of memory) before the job fails.
            const pending = j.steps.find((s) => s.status !== "done")
            if (
              (j.kind === "longform" || j.kind === "scenes") &&
              pending &&
              (pending.attempts ?? 0) < AUTO_RETRIES
            ) {
              pending.attempts = (pending.attempts ?? 0) + 1
              pending.status = "pending"
              pending.promptId = undefined
              j.error = `Retrying step ${pending.index + 1} (${pending.attempts}/${AUTO_RETRIES}) after: ${message}`
              return
            }
            j.status = "failed"
            const step = j.steps.find((s) => s.status !== "done")
            if (step) step.status = "failed"
          })
        }
      }
      return (await store.list()).filter((j) => ACTIVE.includes(j.status))
        .length
    },

    async cancel(id: string): Promise<boolean> {
      const job = await store.get(id)
      if (!job || !ACTIVE.includes(job.status)) return false
      const step = job.steps.find((s) => s.status === "submitted")
      if (step?.promptId) {
        await client.cancel(step.promptId).catch(() => {})
        // An interrupt leaves the half-run job's weights in RAM and VRAM;
        // free them so the next job does not start short (decision 13.86).
        await client.free().catch(() => {})
      }
      await store.update(id, (j) => {
        j.status = "canceled"
        for (const s of j.steps)
          if (s.status === "submitted") {
            s.status = "pending"
            s.promptId = undefined
          }
      })
      if (step?.promptId) deps.progress?.forget(step.promptId)
      return true
    },

    /**
     * Moves a waiting job one place earlier (-1) or later (1) among the
     * waiting jobs; running jobs keep their place (decision 13.87).
     */
    async move(id: string, by: -1 | 1): Promise<boolean> {
      const waiting = runOrder(await store.list()).filter(movable)
      const at = waiting.findIndex((j) => j.id === id)
      const other = waiting[at + by]
      if (at < 0 || !other) return false
      const job = waiting[at]!
      const [mine, theirs] = [
        job.queueOrder ?? job.createdAt,
        other.queueOrder ?? other.createdAt,
      ]
      // Swap keys; equal keys (same millisecond) get a "~" to break the tie.
      const tie = mine === theirs
      await store.update(job.id, (j) => {
        j.queueOrder = tie && by > 0 ? `${theirs}~` : theirs
      })
      await store.update(other.id, (j) => {
        j.queueOrder = tie && by < 0 ? `${theirs}~` : mine
      })
      return true
    },

    /** Requeues a failed or canceled job; finished clips are kept. */
    async retry(id: string): Promise<boolean> {
      const job = await store.get(id)
      if (!job || (job.status !== "failed" && job.status !== "canceled"))
        return false
      await store.update(id, (j) => {
        j.status = "queued"
        j.error = undefined
        for (const s of j.steps)
          if (s.status !== "done") {
            s.status = "pending"
            s.promptId = undefined
            s.attempts = 0
          }
      })
      return true
    },
  }
}

export type Runner = ReturnType<typeof createRunner>
