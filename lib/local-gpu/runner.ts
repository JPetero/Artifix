import { mkdir, readFile, rm, stat, writeFile } from "node:fs/promises"
import { extname, join } from "node:path"

import {
  ComfyError,
  historyFailed,
  historyFiles,
  type ComfyClient,
} from "./comfy-client"
import { labelFont, runFfmpeg, type Ffmpeg } from "./ffmpeg"
import { ACTIVE, type JobStore, type LocalGpuJob } from "./jobs"
import { addPngText, PNG_LABEL_ENTRIES } from "./labels"
import {
  labelImageArgs,
  labelVideoArgs,
  lastFrameArgs,
  stitchArgs,
} from "./longform"
import { buildWorkflow, resolveParams } from "./workflows"

/**
 * Advances Local GPU jobs one step per tick: submit to ComfyUI, poll
 * /history, download through /view to local disk, label, and for
 * long-form extract the last frame for the next clip and stitch at the end.
 * An unreachable ComfyUI leaves jobs as they are (overnight runs survive a
 * restart of ComfyUI); any other error fails the job, which can be retried.
 */

const CLIENT_ID = "artifix-local-gpu"

export function createRunner(deps: {
  store: JobStore
  client: ComfyClient
  ffmpeg: () => Promise<Ffmpeg | null>
}) {
  const { store, client } = deps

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

  async function submitStep(job: LocalGpuJob, index: number) {
    const step = job.steps[index]!
    let image = step.image
    const dir = store.jobDir(job.id)
    if (job.kind === "longform" && index > 0 && !image) {
      const ff = await deps.ffmpeg()
      if (!ff)
        throw new Error("Long-form needs ffmpeg (see docs/local-gpu.md).")
      const previous = job.steps[index - 1]!
      const frame = join(dir, `last-${previous.index}.png`)
      await runFfmpeg(
        ff.path,
        lastFrameArgs(join(dir, previous.outputs[0]!), frame)
      )
      image = await client.uploadImage(
        await readFile(frame),
        `${job.id}-last-${previous.index}.png`
      )
    }
    const params = resolveParams(step.workflow, {
      ...job.params,
      prompt: step.prompt,
      model: step.model ?? job.params.model,
      image,
      seed: step.seed ?? job.params.seed + index,
    })
    const promptId = await client.submit(
      buildWorkflow(step.workflow, params, `${job.id}-${index}`),
      CLIENT_ID
    )
    await store.update(job.id, (j) => {
      j.status = "running"
      j.error = undefined
      Object.assign(j.steps[index]!, { status: "submitted", promptId, image })
    })
  }

  async function pollStep(job: LocalGpuJob, index: number) {
    const step = job.steps[index]!
    const entry = await client.history(step.promptId!)
    if (!entry) return
    const failure = historyFailed(entry)
    if (failure) throw new Error(failure)
    if (entry.status && entry.status.completed === false) return
    const dir = store.jobDir(job.id)
    await mkdir(dir, { recursive: true })
    const outputs: string[] = []
    let drawn = true
    const files = historyFiles(entry)
    if (!files.length)
      throw new Error("ComfyUI finished without an output file.")
    for (const [n, file] of files.entries()) {
      const bytes = await client.view(file)
      const ext = extname(file.filename).toLowerCase()
      const base = job.kind === "longform" ? `clip-${index}` : `${index}-${n}`
      const saved =
        ext === ".png"
          ? await saveImage(bytes, dir, base, job.labelVisible)
          : await saveVideo(
              bytes,
              dir,
              base,
              job.labelVisible,
              job.kind !== "longform"
            )
      // A missing, empty or garbled file is a failed run, not a finished one.
      if (!(await isValidMedia(join(dir, saved.name))))
        throw new Error(`Output ${saved.name} is missing or corrupt.`)
      drawn &&= saved.drawn
      outputs.push(saved.name)
      if (job.kind === "longform") break
    }
    await store.update(job.id, (j) => {
      Object.assign(j.steps[index]!, {
        status: "done",
        outputs,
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

  async function advance(job: LocalGpuJob) {
    // A batch skips variations that failed; the others carry on.
    const index =
      job.kind === "batch"
        ? job.steps.findIndex(
            (s) => s.status === "pending" || s.status === "submitted"
          )
        : job.steps.findIndex((s) => s.status !== "done")
    if (index === -1) {
      if (job.kind === "longform") await stitch(job)
      if (job.kind === "batch") await finishBatch(job)
      return
    }
    const step = job.steps[index]!
    if (step.status === "pending") await submitStep(job, index)
    else if (step.status === "submitted") await pollStep(job, index)
  }

  return {
    /** Advances every active job once; answers how many are still active. */
    async tick(): Promise<number> {
      const jobs = (await store.list()).reverse()
      for (const job of jobs.filter((j) => ACTIVE.includes(j.status))) {
        try {
          await advance(job)
        } catch (error) {
          const unreachable = error instanceof ComfyError && !error.status
          const message =
            error instanceof Error ? error.message : "Local GPU job failed."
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
      if (step?.promptId) await client.cancel(step.promptId).catch(() => {})
      await store.update(id, (j) => {
        j.status = "canceled"
        for (const s of j.steps)
          if (s.status === "submitted") {
            s.status = "pending"
            s.promptId = undefined
          }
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
          }
      })
      return true
    },
  }
}

export type Runner = ReturnType<typeof createRunner>
