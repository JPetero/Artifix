import { randomInt } from "node:crypto"
import { copyFile, mkdir, statfs } from "node:fs/promises"
import { join } from "node:path"

import type { LocalGpuJob } from "./jobs"

/**
 * Batch production (decision 13.60): variations of one submission become
 * independent jobs (one failed job never reruns its finished siblings),
 * a disk-space check before queueing, and export under unique names.
 */

export const MAX_BATCH = 48

export type BatchItem = { prompt: string; seed: number; variation: number }

/**
 * Every variation line (appended to the base prompt) × `perPrompt` seeds.
 * Fixed seeds count up from `seed`, so every variation is compared at the
 * same seeds; random seeds are drawn per job.
 */
export function planBatch(input: {
  prompt: string
  variations: string[]
  perPrompt: number
  seed: number
  seedMode: "increment" | "random"
  pick?: () => number
}): BatchItem[] {
  const pick = input.pick ?? (() => randomInt(0, 2 ** 47))
  const lines = input.variations.map((v) => v.trim()).filter(Boolean)
  const prompts = lines.length
    ? lines.map((line) =>
        [input.prompt.trim(), line].filter(Boolean).join(", ")
      )
    : [input.prompt]
  const per = Math.max(1, Math.floor(input.perPrompt))
  const items: BatchItem[] = []
  for (const [variation, prompt] of prompts.entries())
    for (let i = 0; i < per; i += 1)
      items.push({
        prompt,
        variation,
        seed: input.seedMode === "random" ? pick() : input.seed + i,
      })
  return items.slice(0, MAX_BATCH)
}

/** Disk per job, generous: raw + labeled + 1080p video, or one image. */
export const BYTES_PER_JOB = { video: 400 * 1024 ** 2, image: 40 * 1024 ** 2 }
/** Always left free for the system and ComfyUI's own outputs. */
export const DISK_RESERVE = 2 * 1024 ** 3

export async function freeBytes(dir: string): Promise<number | null> {
  try {
    await mkdir(dir, { recursive: true })
    const stats = await statfs(dir)
    return stats.bavail * stats.bsize
  } catch {
    return null
  }
}

/** An error message when `jobs` would not fit, else null. */
export function diskShortfall(
  free: number | null,
  jobs: number,
  output: "image" | "video"
): string | null {
  if (free === null) return null
  const need = jobs * BYTES_PER_JOB[output] + DISK_RESERVE
  if (free >= need) return null
  const gb = (n: number) => (n / 1024 ** 3).toFixed(1)
  return `Not enough disk space: ${jobs} ${output} job(s) need about ${gb(need)} GB free (with a ${gb(DISK_RESERVE)} GB reserve); ${gb(free)} GB is free. Free space or set LOCAL_GPU_DATA_DIR to a larger drive.`
}

/** artifix-<workflow>-<seed>-<job8>-<file>: unique across jobs and batches. */
export function exportName(job: LocalGpuJob, file: string): string {
  return `artifix-${job.workflow}-${job.params.seed}-${job.id.slice(0, 8)}-${file}`
}

/**
 * Copies a finished job's outputs into the export folder. Never overwrites:
 * a name already there is the same output exported before.
 */
export async function exportJob(
  job: LocalGpuJob,
  jobDir: string,
  exportDir: string
): Promise<{ exported: string[]; skipped: string[] }> {
  await mkdir(exportDir, { recursive: true })
  const result = { exported: [] as string[], skipped: [] as string[] }
  for (const file of job.outputs) {
    const name = exportName(job, file)
    try {
      // COPYFILE_EXCL (1): fail instead of overwriting.
      await copyFile(join(jobDir, file), join(exportDir, name), 1)
      result.exported.push(name)
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "EEXIST")
        result.skipped.push(name)
      else throw error
    }
  }
  return result
}
