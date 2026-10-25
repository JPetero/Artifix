import "server-only"

import { getCollections } from "@/lib/db/collections"
import type { GenerationMedia } from "@/lib/db/schemas"

import {
  mvhdDurationSeconds,
  readBoxHeader,
  scanTopLevelBoxes,
} from "./mp4-duration"
import type { PriceMedia } from "./price"

/**
 * Video lengths for pricing (decision 13.28). A price that bills per
 * source second needs the length of every attached video:
 *
 * - an upload: `uploads.durationSec`, probed from the file's `mvhd` box the
 *   first time it is needed and stored on the upload;
 * - one of the user's outputs: the duration recorded when it was copied.
 *
 * Only media `requireOwnedMedia` already accepted reaches this, so every
 * URL is one of our own storage URLs.
 */

const HEAD_BYTES = 64 * 1024
const MOOV_BYTES = 256 * 1024
const PROBE_TIMEOUT_MS = 5000
const MAX_HOPS = 8

type Fetch = typeof fetch

async function readRange(
  url: string,
  start: number,
  length: number,
  fetchImpl: Fetch,
  signal: AbortSignal
): Promise<Uint8Array | null> {
  const response = await fetchImpl(url, {
    headers: { Range: `bytes=${start}-${start + length - 1}` },
    redirect: "error",
    signal,
  })
  if (response.status !== 206 && response.status !== 200) {
    await response.body?.cancel().catch(() => undefined)
    return null
  }
  // A server that ignores Range answers 200 with the whole file: read only
  // what we asked for, skipping to `start`.
  const skip = response.status === 200 ? start : 0
  const reader = response.body?.getReader()
  if (!reader) return null
  const out = new Uint8Array(length)
  let filled = 0
  let skipped = 0
  try {
    while (filled < length) {
      const { done, value } = await reader.read()
      if (done) break
      let chunk = value
      if (skipped < skip) {
        const drop = Math.min(skip - skipped, chunk.length)
        skipped += drop
        chunk = chunk.subarray(drop)
      }
      const take = Math.min(chunk.length, length - filled)
      out.set(chunk.subarray(0, take), filled)
      filled += take
    }
  } finally {
    await reader.cancel().catch(() => undefined)
  }
  return out.subarray(0, filled)
}

/**
 * The length in seconds of the MP4 at `url`, read with at most a few small
 * range requests, or null when it cannot be read.
 */
export async function probeVideoDuration(
  url: string,
  options: { fetch?: Fetch; timeoutMs?: number } = {}
): Promise<number | null> {
  const fetchImpl = options.fetch ?? fetch
  const signal = AbortSignal.timeout(options.timeoutMs ?? PROBE_TIMEOUT_MS)
  try {
    const head = await readRange(url, 0, HEAD_BYTES, fetchImpl, signal)
    if (!head) return null
    const scan = scanTopLevelBoxes(head)
    if (scan.moov) {
      const end = scan.moov.start + Math.min(scan.moov.size, MOOV_BYTES)
      if (end <= head.length)
        return mvhdDurationSeconds(head.subarray(scan.moov.start, end))
      const moov = await readRange(
        url,
        scan.moov.start,
        MOOV_BYTES,
        fetchImpl,
        signal
      )
      return moov ? mvhdDurationSeconds(moov) : null
    }
    // `moov` after `mdat`: hop from box header to box header.
    let offset = scan.next
    for (let hop = 0; offset !== undefined && hop < MAX_HOPS; hop++) {
      const header = await readRange(url, offset, 16, fetchImpl, signal)
      if (!header) return null
      const box = readBoxHeader(header, 0, offset)
      if (!box) return null
      if (box.type === "moov") {
        const moov = await readRange(url, offset, MOOV_BYTES, fetchImpl, signal)
        return moov ? mvhdDurationSeconds(moov) : null
      }
      if (!Number.isFinite(box.size)) return null
      offset += box.size
    }
    return null
  } catch {
    return null
  }
}

/**
 * The media list with `durationSec` on every video we can measure. Uploads
 * get their probed length stored, so each file is probed once.
 */
export async function withVideoDurations(
  userId: string,
  media: readonly GenerationMedia[],
  options: { fetch?: Fetch } = {}
): Promise<PriceMedia[]> {
  const videos = [
    ...new Set(
      media.filter((item) => item.kind === "video").map((item) => item.url)
    ),
  ]
  const known = new Map<string, number>()
  if (videos.length > 0) {
    const { uploads, generations } = await getCollections()
    const ups = await uploads
      .find(
        { userId, publicUrl: { $in: videos }, status: "complete" },
        { projection: { _id: 1, publicUrl: 1, durationSec: 1 } }
      )
      .toArray()
    for (const upload of ups) {
      let seconds = upload.durationSec
      if (!seconds) {
        seconds =
          (await probeVideoDuration(upload.publicUrl, options)) ?? undefined
        if (seconds)
          await uploads
            .updateOne(
              { _id: upload._id, userId },
              { $set: { durationSec: seconds } }
            )
            .catch(() => undefined)
      }
      if (seconds) known.set(upload.publicUrl, seconds)
    }
    const rest = videos.filter((url) => !known.has(url))
    if (rest.length > 0) {
      const runs = await generations
        .find(
          { userId, "outputs.url": { $in: rest } },
          { projection: { outputs: 1 } }
        )
        .toArray()
      for (const run of runs)
        for (const output of run.outputs ?? [])
          if (rest.includes(output.url) && output.durationSec)
            known.set(output.url, output.durationSec)
    }
    for (const url of videos) {
      if (known.has(url)) continue
      const seconds = await probeVideoDuration(url, options)
      if (seconds) known.set(url, seconds)
    }
  }
  return media.map((item) => {
    const seconds = known.get(item.url)
    return {
      role: item.role,
      kind: item.kind,
      ...(item.kind === "video" && seconds ? { durationSec: seconds } : {}),
    }
  })
}
