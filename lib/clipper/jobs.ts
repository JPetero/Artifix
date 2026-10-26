import { randomUUID } from "node:crypto"
import { join } from "node:path"

import { createJsonFile } from "@/lib/local-gpu/jobs"

import type { CaptionPreset, Platform } from "./captions"
import type { ProbeInfo, Reframe } from "./ffmpeg-args"
import type { MusicChoice } from "./music"
import type { PlannedClip, PlanOptions } from "./planner"
import type { ShortLayout, Tone } from "./shorts"
import type { Transcript } from "./transcript"

/**
 * Clipper jobs (decision 13.42): `<dataDir>/clipper.json` plus one folder
 * per job under `<dataDir>/clipper/<id>/`. Never MongoDB, R2 or the ledger.
 *
 * queued → downloading → transcribing → planning → ready (the admin picks
 * clips) → rendering → done; failed or canceled from any active state.
 * Every step skips work already done, so retry resumes.
 */

export type ClipperStatus =
  | "queued"
  | "downloading"
  | "transcribing"
  | "planning"
  | "ready"
  | "rendering"
  | "done"
  | "failed"
  | "canceled"

export type RenderSettings = {
  clipIds: string[]
  captions: CaptionPreset | "none"
  platform: Platform
  reframe: Reframe
  fade: boolean
  /** "plain" cuts the clip as is; "short" edits it (decision 13.56). */
  style?: "plain" | "short"
  /** Short layout: a centre square over a blur, the whole frame over a blur, or a 9:16 crop. */
  layout?: ShortLayout
  /** Background music for shorts: a mood, matched ("auto") or none (13.57). */
  music?: MusicChoice
  /** Transitions, effects and grade: a tone, or matched ("auto"). */
  tone?: Tone | "auto"
  /** Clip ids rendered so far. */
  done: string[]
}

export type ClipperJob = {
  id: string
  status: ClipperStatus
  source: { kind: "upload" | "url"; name: string; url?: string }
  rights: { statement: string; acceptedAt: string; adminId: string }
  options: PlanOptions
  /** The source file name inside the job folder, once on disk. */
  input?: string
  probe?: ProbeInfo
  transcript?: Transcript
  planner?: "openai" | "heuristic"
  clips: PlannedClip[]
  render?: RenderSettings
  outputs: string[]
  error?: string
  createdAt: string
  updatedAt: string
}

export const CLIPPER_JOB_ID = /^[a-f0-9-]{36}$/
export const CLIPPER_FILE = /^[\w-]+\.(mp4|mov|webm|m4v|zip|ass|txt)$/

/** Statuses the worker advances (a restart resumes them). */
export const WORKING: readonly ClipperStatus[] = [
  "queued",
  "downloading",
  "transcribing",
  "planning",
  "rendering",
]

export function createClipperStore(dataDir: string) {
  const { readAll, mutate } = createJsonFile<ClipperJob>(
    dataDir,
    "clipper.json"
  )
  return {
    jobDir: (id: string) => join(dataDir, "clipper", id),
    newId: () => randomUUID(),
    list: async () =>
      (await readAll()).sort((a, b) => b.createdAt.localeCompare(a.createdAt)),
    get: async (id: string) => (await readAll()).find((j) => j.id === id),
    add(
      job: Omit<ClipperJob, "createdAt" | "updatedAt" | "status">
    ): Promise<ClipperJob> {
      const now = new Date().toISOString()
      const full: ClipperJob = {
        ...job,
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
      fn: (job: ClipperJob) => void
    ): Promise<ClipperJob | undefined> {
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

export type ClipperStore = ReturnType<typeof createClipperStore>

/** Where a retry resumes: rendering when a render was asked, else analysis. */
export function retryStatus(job: ClipperJob): ClipperStatus {
  if (job.render && job.transcript) return "rendering"
  return "queued"
}
