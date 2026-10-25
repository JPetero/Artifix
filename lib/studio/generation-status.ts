import type { GenerationStatus } from "@/lib/db/schemas"

import { RUN_MESSAGES, type RunPhase, type RunRecord } from "./history"

/**
 * The shape of `GET /api/generations/status` (brief §7 Client status),
 * shared by the route and the browser poller. Safe to import from client
 * code: types and pure helpers only.
 */

export type StatusOutput = {
  kind: "image" | "video" | "audio"
  /** Our storage URL (completed runs only). */
  url: string
  width?: number
  height?: number
  durationSec?: number
}

export type GenerationStatusItem = {
  id: string
  status: GenerationStatus
  /** Empty until the run is completed. */
  outputs: StatusOutput[]
  error: string | null
  /** A run in flight that is sending or finishing up (RunRecord.phase). */
  phase?: RunPhase
}

export type GenerationStatusResponse = {
  items: GenerationStatusItem[]
  /** Requested ids that are not the caller's (or no longer exist). */
  notFound: string[]
}

const TERMINAL: ReadonlySet<GenerationStatus> = new Set([
  "completed",
  "failed",
  "nsfw",
  "canceled",
])

export function isTerminalItem(item: GenerationStatusItem): boolean {
  return TERMINAL.has(item.status)
}

/** The tile update for a terminal status item, mirroring toRunRecord. */
export function settleRun(item: GenerationStatusItem): Partial<RunRecord> {
  const urls = [
    ...item.outputs.filter((output) => output.kind === "image"),
    ...item.outputs.filter((output) => output.kind !== "image"),
  ].map((output) => output.url)
  if (item.status === "completed" && urls.length > 0)
    return { status: "completed", urls }
  const reason =
    item.error ||
    (item.status === "nsfw"
      ? RUN_MESSAGES.blocked
      : item.status === "canceled"
        ? RUN_MESSAGES.canceled
        : RUN_MESSAGES.noMedia)
  return { status: "failed", urls: [], error: reason }
}
