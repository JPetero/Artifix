import type { Surface } from "@/generation/catalog/types"
import type { ReportReason } from "@/lib/db/schemas"

/**
 * Community shapes shared by the server reads, the actions and the browser
 * (brief §9 /community, /g/[id]; brief §10 Community). Plain data only.
 */

/** What every community action answers. */
export type CommunityResult = { ok: true } | { ok: false; error: string }

/** An anonymized author: never an email or a name (brief §10). */
export type PublicAuthor = {
  /** Stable per user, not reversible: "creator-4f2a9c". */
  handle: string
  /** One letter for the avatar. */
  initial: string
}

export type PublicOutput = {
  kind: "image" | "video"
  url: string
  width?: number
  height?: number
  durationSec?: number
}

/** One tile of the public feed. */
export type CommunityItem = {
  id: string
  surface: Extract<Surface, "image" | "video">
  /** The first output, which the tile shows. */
  cover: PublicOutput
  /** Outputs in the run (an image batch shows a count). */
  outputCount: number
  /** Width / height of the cover; 1 when unknown. */
  aspect: number
  modelLabel: string
  /** The published prompt (prompts are public only once published). */
  prompt: string
  author: PublicAuthor
  publishedAt: number
}

/** A published generation in full, for `/g/[id]`. */
export type PublicGeneration = CommunityItem & {
  modelId: string
  outputs: PublicOutput[]
  /** Settings as stored, for the Details list. */
  settings: Record<string, string | number | boolean>
  createdAt: number
  /** The effect it was made with, when it is still active. */
  preset?: { slug: string; title: string }
  /** True when the viewer owns it (shows Unpublish). */
  isOwner: boolean
  /** The generator link that recreates it (see recreateHref). */
  recreateHref: string
}

export type CommunityKind = "all" | "image" | "video"

export type CommunityPage = {
  items: CommunityItem[]
  /** Pass back as `cursor`; null on the last page. */
  nextCursor: string | null
}

export type CommunityPageResult =
  { ok: true; data: CommunityPage } | { ok: false; error: string }

export type ReportInput = { id: string; reason: ReportReason; note?: string }

/**
 * The Recreate contract (decision 6.14, ui-inventory §4.5 Artifix notes):
 * `/<surface>?model=<modelId>&recreate=<generationId>`. The generator page
 * calls `getRecreateSource(generationId, viewerId)` (lib/community/read.ts)
 * on the server and prefills the prompt and settings from it; `model`
 * keeps the right model selected even before that read.
 */
export function recreateHref(
  surface: Surface,
  modelId: string,
  generationId: string
): string {
  const params = new URLSearchParams({ model: modelId, recreate: generationId })
  return `/${surface}?${params.toString()}`
}
