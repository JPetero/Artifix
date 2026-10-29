import { randomUUID } from "node:crypto"
import { mkdir, readFile, rename, writeFile } from "node:fs/promises"
import { join } from "node:path"

import type { Attestation } from "./submission"
import type { WorkflowId, WorkflowParams } from "./workflows"

/**
 * The Local GPU job queue, persisted as one JSON file on local disk
 * (`<dataDir>/jobs.json`). Never MongoDB, R2 or any cloud store.
 */

export type JobKind = "single" | "longform" | "batch" | "scenes"

export type JobStatus =
  "queued" | "running" | "stitching" | "done" | "failed" | "canceled"

export type JobStep = {
  index: number
  workflow: WorkflowId
  prompt: string
  status: "pending" | "submitted" | "done" | "failed"
  promptId?: string
  /** ComfyUI input image name for this step (upload or previous last frame). */
  image?: string
  /** Overrides the job model (long-form: clip 1 text to video). */
  model?: string
  /** Scenes (13.66): a keyframe image, or a video clip that is stitched. */
  role?: "keyframe" | "clip"
  /** The start image: another step's PNG, or the last frame of its clip. */
  from?: { step: number; frame: "image" | "last" }
  /** Per-step parameters over the job's (keyframes use image settings). */
  overrides?: Partial<WorkflowParams>
  finishedAt?: string
  /** Automatic retries used (long jobs retry a failed step twice, 13.66). */
  attempts?: number
  /** Batch variations: this step's own seed (13.60). */
  seed?: number
  /** Why this step failed (batch jobs carry on past it). */
  error?: string
  /** Local file names under the job folder. */
  outputs: string[]
  /** Nodes in the submitted workflow (progress: nodes seen / nodeCount). */
  nodeCount?: number
  submittedAt?: string
  /** Polls in a row where ComfyUI had neither history nor a queue slot. */
  lostPolls?: number
}

export type LocalGpuJob = {
  id: string
  kind: JobKind
  workflow: WorkflowId
  params: WorkflowParams
  status: JobStatus
  steps: JobStep[]
  outputs: string[]
  labelVisible: boolean
  /** False when the visible label could not be drawn (no ffmpeg). */
  labelDrawn?: boolean
  attestation?: Attestation
  /** The character preset applied, if any. */
  character?: { id: string; name: string }
  longform?: { clips: number; crossfade: number; clipSeconds: number }
  /** Scenes (13.66): seconds of each transition between clips (0 = cut). */
  scenes?: {
    scenes: number
    clips: number
    clipSeconds: number
    transitions: number[]
    targetSeconds: number
  }
  /** The generated image this job animates (image to video). */
  source?: { job: string; file: string }
  /** LoRA compatibility notes accepted at submit (unverified, partial). */
  warnings?: string[]
  error?: string
  createdAt: string
  updatedAt: string
  /** Where it runs in the queue (13.87); createdAt until moved. */
  queueOrder?: string
}

export const JOB_ID = /^[a-f0-9-]{36}$/
export const FILE_NAME = /^[\w-]+\.(png|jpg|jpeg|webp|mp4|webm|gif)$/

/**
 * One JSON array file under dataDir. Read-modify-write cycles are
 * serialized within this process. Shared by the Local GPU queue and the
 * local clipper (decision 13.42).
 */
export function createJsonFile<T>(dataDir: string, fileName: string) {
  const file = join(dataDir, fileName)
  let chain: Promise<unknown> = Promise.resolve()

  async function readAll(): Promise<T[]> {
    try {
      return JSON.parse(await readFile(file, "utf8")) as T[]
    } catch {
      return []
    }
  }

  async function writeAll(items: T[]) {
    await mkdir(dataDir, { recursive: true })
    const tmp = `${file}.${process.pid}.tmp`
    await writeFile(tmp, JSON.stringify(items, null, 2))
    await rename(tmp, file)
  }

  function mutate<R>(fn: (items: T[]) => R | Promise<R>): Promise<R> {
    const next = chain.then(async () => {
      const items = await readAll()
      const result = await fn(items)
      await writeAll(items)
      return result
    })
    chain = next.catch(() => {})
    return next
  }

  return { readAll, mutate }
}

export function createJobStore(dataDir: string) {
  const { readAll, mutate } = createJsonFile<LocalGpuJob>(dataDir, "jobs.json")

  return {
    dataDir,
    jobDir: (id: string) => join(dataDir, "jobs", id),
    uploadsDir: join(dataDir, "uploads"),
    list: async () =>
      (await readAll()).sort((a, b) => b.createdAt.localeCompare(a.createdAt)),
    get: async (id: string) => (await readAll()).find((j) => j.id === id),
    add(
      job: Omit<LocalGpuJob, "id" | "createdAt" | "updatedAt" | "status">
    ): Promise<LocalGpuJob> {
      const now = new Date().toISOString()
      const full: LocalGpuJob = {
        ...job,
        id: randomUUID(),
        status: "queued",
        createdAt: now,
        updatedAt: now,
      }
      return mutate((jobs) => {
        jobs.push(full)
        return full
      })
    },
    update(
      id: string,
      fn: (job: LocalGpuJob) => void
    ): Promise<LocalGpuJob | undefined> {
      return mutate((jobs) => {
        const job = jobs.find((j) => j.id === id)
        if (!job) return undefined
        fn(job)
        job.updatedAt = new Date().toISOString()
        return structuredClone(job)
      })
    },
  }
}

export type JobStore = ReturnType<typeof createJobStore>

export const ACTIVE: readonly JobStatus[] = ["queued", "running", "stitching"]

const queueKey = (job: LocalGpuJob) => job.queueOrder ?? job.createdAt

/** Jobs in the order the queue runs them: first in line first (13.87). */
export function runOrder(jobs: readonly LocalGpuJob[]): LocalGpuJob[] {
  return [...jobs].sort((a, b) => queueKey(a).localeCompare(queueKey(b)))
}

/** Waiting jobs that can still move: queued, nothing sent to ComfyUI. */
export function movable(job: LocalGpuJob): boolean {
  return job.status === "queued" && !job.steps.some((s) => s.status !== "pending")
}
