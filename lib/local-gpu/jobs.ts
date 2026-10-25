import { randomUUID } from "node:crypto"
import { mkdir, readFile, rename, writeFile } from "node:fs/promises"
import { join } from "node:path"

import type { Attestation } from "./submission"
import type { WorkflowId, WorkflowParams } from "./workflows"

/**
 * The Local GPU job queue, persisted as one JSON file on local disk
 * (`<dataDir>/jobs.json`). Never MongoDB, R2 or any cloud store.
 */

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
  /** Local file names under the job folder. */
  outputs: string[]
}

export type LocalGpuJob = {
  id: string
  kind: "single" | "longform"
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
  error?: string
  createdAt: string
  updatedAt: string
}

export const JOB_ID = /^[a-f0-9-]{36}$/
export const FILE_NAME = /^[\w-]+\.(png|jpg|jpeg|webp|mp4|webm|gif)$/

export function createJobStore(dataDir: string) {
  const file = join(dataDir, "jobs.json")
  let chain: Promise<unknown> = Promise.resolve()

  async function readAll(): Promise<LocalGpuJob[]> {
    try {
      return JSON.parse(await readFile(file, "utf8")) as LocalGpuJob[]
    } catch {
      return []
    }
  }

  async function writeAll(jobs: LocalGpuJob[]) {
    await mkdir(dataDir, { recursive: true })
    const tmp = `${file}.${process.pid}.tmp`
    await writeFile(tmp, JSON.stringify(jobs, null, 2))
    await rename(tmp, file)
  }

  /** Serializes read-modify-write cycles within this process. */
  function mutate<T>(fn: (jobs: LocalGpuJob[]) => T | Promise<T>): Promise<T> {
    const next = chain.then(async () => {
      const jobs = await readAll()
      const result = await fn(jobs)
      await writeAll(jobs)
      return result
    })
    chain = next.catch(() => {})
    return next
  }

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
