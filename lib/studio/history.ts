import type { Surface } from "@/generation/catalog"
import type { GenerationDocument } from "@/lib/db/schemas"

export type RunStatus = "running" | "completed" | "failed"

/**
 * Where a running run is, when the tile says more than "Generating":
 * "sending" while its submit outcome is unclear (`pending_submit`, the
 * reconciler resubmits it), "finishing" once Higgsfield is done and the
 * outputs are being copied to our storage.
 */
export type RunPhase = "sending" | "finishing"

/** One generation request and everything the studio shows about it. */
export interface RunRecord {
  /** Our generation id: the MongoDB `_id`, also sent as the Idempotency-Key (decision 3.3). */
  id: string
  /** Higgsfield request id; empty until Higgsfield accepts the job. Informational: runs are polled by `id`. */
  requestId: string
  surface: Surface
  modelId: string
  modelLabel: string
  prompt: string
  settings: Record<string, unknown>
  /** Owning project, when generated from a project view. */
  projectId?: string
  /** Aspect ratio as width / height, used by the justified feed before media loads. */
  aspect: number
  status: RunStatus
  /** Running runs only: sending or finishing up (absent while generating). */
  phase?: RunPhase
  /** Result URLs: one video or N images. */
  urls: string[]
  error?: string
  createdAt: number
  /** Credits charged, when the run cost any (the lightbox shows it). */
  cost?: number
  /** Published to Community (set only when true). */
  isPublic?: boolean
  /** The media the run was made from, for Reuse prompt & settings. */
  inputs?: RunInput[]
}

/** One input of a stored run: a media role and its URL. */
export type RunInput = {
  role: GenerationDocument["media"][number]["role"]
  kind: GenerationDocument["media"][number]["kind"]
  url: string
}

/** Tile messages for runs that end without media. */
export const RUN_MESSAGES = {
  blocked: "Blocked by the content filter",
  canceled: "Canceled",
  noMedia: "The generation did not produce media",
  expired: "This result expired and is no longer available",
} as const

/** The fields of a generation document the feed needs; its surface is one the catalog renders. */
export type RunSource = Pick<
  GenerationDocument,
  | "_id"
  | "hfRequestId"
  | "modelId"
  | "prompt"
  | "settings"
  | "projectId"
  | "status"
  | "outputs"
  | "error"
  | "createdAt"
> &
  Partial<
    Pick<GenerationDocument, "cost" | "isPublic" | "media" | "hfCompletedAt">
  > & {
    surface: Surface
  }

/** Maps a stored generation onto the feed's record. Pure: no clock, no I/O. */
export function toRunRecord(doc: RunSource, modelLabel: string): RunRecord {
  const base = {
    id: doc._id,
    requestId: doc.hfRequestId ?? "",
    surface: doc.surface,
    modelId: doc.modelId,
    modelLabel,
    prompt: doc.prompt,
    settings: { ...doc.settings },
    ...(doc.projectId ? { projectId: doc.projectId } : {}),
    aspect: aspectFromSettings(doc.settings),
    createdAt: doc.createdAt.getTime(),
    ...(doc.cost ? { cost: doc.cost } : {}),
    ...(doc.isPublic ? { isPublic: true } : {}),
    ...(doc.media?.length
      ? {
          inputs: doc.media.map((item) => ({
            role: item.role,
            kind: item.kind,
            url: item.url,
          })),
        }
      : {}),
  }
  switch (doc.status) {
    case "pending_submit":
    case "queued":
    case "in_progress": {
      const phase = runPhase(doc)
      return {
        ...base,
        status: "running",
        ...(phase ? { phase } : {}),
        urls: [],
      }
    }
    case "completed": {
      // An output whose copy was given up points at an expired platform URL
      // (decision 13.26): it is left out, and a run with none left reads as
      // expired instead of showing broken media.
      const live = doc.outputs.filter((output) => !output.unavailable)
      const urls = [
        ...live.filter((o) => o.kind === "image"),
        ...live.filter((o) => o.kind !== "image"),
      ].map((output) => output.url)
      if (urls.length > 0) return { ...base, status: "completed", urls }
      return {
        ...base,
        status: "failed",
        urls: [],
        error:
          doc.outputs.length > 0
            ? RUN_MESSAGES.expired
            : // The platform's reason, as the live tile showed it (recordStatus stores it).
              doc.error || RUN_MESSAGES.noMedia,
      }
    }
    // The stored message wins: it says whether credits were refunded.
    case "nsfw":
      return {
        ...base,
        status: "failed",
        urls: [],
        error: doc.error || RUN_MESSAGES.blocked,
      }
    case "canceled":
      return {
        ...base,
        status: "failed",
        urls: [],
        error: doc.error || RUN_MESSAGES.canceled,
      }
    case "failed":
      return {
        ...base,
        status: "failed",
        urls: [],
        error: doc.error || RUN_MESSAGES.noMedia,
      }
  }
}

/** The phase of a run in flight (RunRecord.phase), or undefined. */
export function runPhase(
  doc: Pick<GenerationDocument, "status"> &
    Partial<Pick<GenerationDocument, "hfCompletedAt">>
): RunPhase | undefined {
  if (doc.status === "pending_submit") return "sending"
  if (
    (doc.status === "queued" || doc.status === "in_progress") &&
    doc.hfCompletedAt
  )
    return "finishing"
  return undefined
}

/** A platform `error` field (string, `{detail}` or `{message}`) as text. */
export function describeRunError(error: unknown): string | undefined {
  if (typeof error === "string") return error || undefined
  if (error && typeof error === "object") {
    const detail =
      (error as { detail?: unknown; message?: unknown }).detail ??
      (error as { message?: unknown }).message
    if (typeof detail === "string" && detail) return detail
  }
  return undefined
}

/** Parses "16:9" / "9:16" / "1:1" style enum values; 1 when unknown. */
export function aspectFromSettings(settings: Record<string, unknown>): number {
  const raw = settings.aspect_ratio ?? settings.aspectRatio ?? settings.ratio
  if (typeof raw !== "string") return 1
  const [w, h] = raw.split(/[:x/]/).map(Number)
  return w && h ? w / h : 1
}
