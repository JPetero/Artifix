import { randomUUID } from "node:crypto"
import { join } from "node:path"

import { createJsonFile } from "@/lib/local-gpu/jobs"

import type { Scene } from "./plan"

/**
 * Movie jobs (decision 13.43): `<dataDir>/movies.json` plus one folder per
 * job under `<dataDir>/movies/<id>/`. Never the ledger (admin runs are
 * waived; the shots themselves are ordinary generations in MongoDB).
 *
 * draft (plan editable) → queued → shots → audio → assembling → done;
 * failed or canceled from any active state. Every step skips finished
 * work, so retry resumes from the unfinished shots.
 */

export type MovieStatus =
  | "draft"
  | "queued"
  | "shots"
  | "audio"
  | "assembling"
  | "done"
  | "failed"
  | "canceled"

export type MovieInput = {
  idea: string
  style: string
  targetSeconds: number
  aspect: "16:9" | "9:16"
  modelId: string
  resolution: string | null
  /** Owned image URLs (the admin's library uploads). */
  references: string[]
  lastFrame: boolean
  crossfade: number
  music: boolean
  narration: boolean
  /** ElevenLabs voice id, or the Piper voice name for local audio. */
  voiceId: string
  /** Local audio (13.44): Piper narration and `musicFile`; absent = ElevenLabs. */
  audioSource?: "local" | "elevenlabs"
  /** Local music: a file name in the music folder. */
  musicFile?: string
  captions: boolean
}

export type Asset = {
  status: "pending" | "submitted" | "done" | "failed"
  generationId?: string
  /** File name inside the job folder. */
  file?: string
  /** Shots: the uploaded last frame (an owned media URL) for the next shot. */
  lastFrameUrl?: string
  error?: string
}

export type MovieJob = {
  id: string
  status: MovieStatus
  adminId: string
  input: MovieInput
  planner: "openai" | "heuristic"
  scenes: Scene[]
  shots: Record<string, Asset>
  narration: Record<string, Asset>
  music?: Asset
  /** Local GPU mode: the long-form job that renders the shots. */
  localJobId?: string
  disclaimer?: { statement: string; acceptedAt: string; adminId: string }
  outputs: string[]
  error?: string
  createdAt: string
  updatedAt: string
}

export const MOVIE_JOB_ID = /^[a-f0-9-]{36}$/
export const MOVIE_FILE = /^[\w-]+\.(mp4|mp3|png|ass)$/

export const WORKING: readonly MovieStatus[] = [
  "queued",
  "shots",
  "audio",
  "assembling",
]

export function createMovieStore(dataDir: string) {
  const { readAll, mutate } = createJsonFile<MovieJob>(dataDir, "movies.json")
  return {
    jobDir: (id: string) => join(dataDir, "movies", id),
    list: async () =>
      (await readAll()).sort((a, b) => b.createdAt.localeCompare(a.createdAt)),
    get: async (id: string) => (await readAll()).find((j) => j.id === id),
    add(
      job: Omit<MovieJob, "id" | "createdAt" | "updatedAt" | "status">
    ): Promise<MovieJob> {
      const now = new Date().toISOString()
      const full: MovieJob = {
        ...job,
        id: randomUUID(),
        status: "draft",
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
      fn: (job: MovieJob) => void
    ): Promise<MovieJob | undefined> {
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

export type MovieStore = ReturnType<typeof createMovieStore>

/** Retry: failed shots and lines are submitted again, finished ones kept. */
export function resetForRetry(job: MovieJob): void {
  for (const asset of [
    ...Object.values(job.shots),
    ...Object.values(job.narration),
    ...(job.music ? [job.music] : []),
  ])
    if (asset.status === "failed") {
      asset.status = "pending"
      delete asset.generationId
      delete asset.error
    }
  delete job.error
  job.status = "queued"
}
