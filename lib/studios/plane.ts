import type {
  GenerationPlane,
  MediaItem,
  MediaKind,
  MediaRole,
} from "@/generation/catalog"
import { resolvePlane } from "@/generation/to-platform"

/**
 * The shared plumbing of the studios (decision 13.32): every studio turns its
 * guided form into ordinary generation planes over catalog models, which the
 * catalog validates exactly as it validates the generator's (the same
 * `resolvePlane` the server runs in `submitGeneration`). Pure: safe in client
 * components, server components and tests.
 */

/** A media input a studio collected: an upload, or a result of this studio. */
export type StudioAsset = {
  id: string
  url: string
  kind: MediaKind
  name?: string
}

/** One generation a studio will submit, with a short label for its results. */
export type StudioRun = { plane: GenerationPlane; label: string }

/** What a form builds: the runs, or why it cannot run yet. */
export type StudioBuild = { runs: StudioRun[]; error: string | null }

/** Assets as the media items of one role. */
export function mediaFor(
  role: MediaRole,
  assets: readonly StudioAsset[]
): MediaItem[] {
  return assets.map((asset) => ({
    id: asset.id,
    url: asset.url,
    role,
    kind: asset.kind,
    ...(asset.name ? { name: asset.name } : {}),
  }))
}

/** Drops unset values (undefined, null, ""): the catalog applies defaults. */
export function compact(
  values: Readonly<Record<string, unknown>>
): Record<string, unknown> {
  return Object.fromEntries(
    Object.entries(values).filter(
      ([, value]) => value !== undefined && value !== null && value !== ""
    )
  )
}

type PlaneInput = {
  model: string
  prompt: string
  settings: Readonly<Record<string, unknown>>
  media?: Partial<Record<MediaRole, readonly StudioAsset[]>>
  inputMode?: string
}

/** A plane with empty media roles left out and the prompt trimmed. */
export function makePlane(input: PlaneInput): GenerationPlane {
  const media: GenerationPlane["media"] = {}
  for (const [role, assets] of Object.entries(input.media ?? {}) as [
    MediaRole,
    readonly StudioAsset[],
  ][])
    if (assets.length) media[role] = mediaFor(role, assets)
  return {
    model: input.model,
    ...(input.inputMode ? { inputMode: input.inputMode } : {}),
    prompt: { text: input.prompt.trim() },
    media,
    settings: compact(input.settings),
  }
}

function message(caught: unknown): string {
  return caught instanceof Error ? caught.message : String(caught)
}

/**
 * Checks a plane against the catalog. A valid plane comes back with the
 * parsed settings the request is built from (defaults filled in), which is
 * what the price is computed from and what the server stores.
 */
export function checkPlane(plane: GenerationPlane): {
  plane: GenerationPlane
  error: string | null
} {
  try {
    const resolved = resolvePlane(plane)
    return { plane: { ...plane, settings: resolved.settings }, error: null }
  } catch (caught) {
    return { plane, error: message(caught) }
  }
}

/** Validates each run; the first problem becomes the build's error. */
export function finish(runs: readonly StudioRun[]): StudioBuild {
  if (!runs.length) return { runs: [], error: "Nothing to generate yet." }
  const checked: StudioRun[] = []
  for (const run of runs) {
    const { plane, error } = checkPlane(run.plane)
    if (error) return { runs: [], error }
    checked.push({ ...run, plane })
  }
  return { runs: checked, error: null }
}

/** A build that cannot run, with the reason Generate shows. */
export function blocked(error: string): StudioBuild {
  return { runs: [], error }
}

/** A random seed in 1–1,000,000 (valid for Soul and Z-Image alike). */
export function randomSeed(random: () => number = Math.random): number {
  return 1 + Math.floor(random() * 1_000_000)
}
