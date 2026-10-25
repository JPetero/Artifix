import "server-only"

import {
  createHiggsfieldClient,
  type HiggsfieldClient,
} from "@/lib/higgsfield/client"
import { getHiggsfieldConfig } from "@/lib/higgsfield/config"
import { HiggsfieldError } from "@/lib/higgsfield/errors"
import { getProviderSettings } from "@/lib/providers/config"
import { listElevenLabsVoices } from "@/lib/providers/elevenlabs"
import { ProviderError } from "@/lib/providers/http"

import { parseLookupItems, type LookupOption } from "./lookup-items"

/**
 * Lookup lists behind `lookup` settings (decision 3.14): our server calls the
 * documented supporting GET endpoint with the platform key, caches the answer
 * and returns display fields only. Keyed by the field's `source`. Only the
 * lists a model file uses are proxied.
 */
export const LOOKUP_ENDPOINTS: Readonly<Record<string, string>> = {
  // https://docs.higgsfield.ai/docs/models/soul-2/generate ("style_id")
  "soul-styles-v2": "/v1/text2image/soul-styles/v2",
  // https://docs.higgsfield.ai/docs/models/soul-standard/generate ("List SOUL styles")
  "soul-styles": "/v1/text2image/soul-styles",
  // https://docs.higgsfield.ai/docs/models/genjutsu/restyle ("Available styles")
  "genjutsu-restyle-presets":
    "/models/higgsfield/genjutsu/restyle/v1.0/presets",
  // https://docs.higgsfield.ai/docs/models/marketing-studio-image/generate-and-edit
  // ("Discover presets with GET /marketing-studio/image/presets")
  "marketing-studio-presets": "/marketing-studio/image/presets",
}

/**
 * Lists that page by cursor (model-catalog §3.5): `?size=&cursor=` (size
 * 1–100, cursor from 0) answers `{ total, cursor, items }`, and `cursor` is
 * null on the last page. Pages are joined, up to MAX_PAGES.
 */
const CURSOR_PAGED: ReadonlySet<string> = new Set(["marketing-studio-presets"])
const PAGE_SIZE = 100
const MAX_PAGES = 20

/** Lists change rarely; a saved id that disappears is refused by the API. */
const TTL_MS = 10 * 60_000

const cache = new Map<string, { at: number; options: LookupOption[] }>()

export class LookupError extends Error {
  readonly status: number
  constructor(status: number, message: string) {
    super(message)
    this.name = "LookupError"
    this.status = status
  }
}

const UNAVAILABLE = "These options are unavailable right now."

/**
 * Lists from a direct provider (decision 13.33), loaded with that
 * provider's server-side key: ElevenLabs' voices (GET /v2/voices) for the
 * Speech model's voice picker.
 */
const PROVIDER_LOOKUPS: Readonly<
  Record<string, () => Promise<LookupOption[]>>
> = {
  "elevenlabs-voices": () =>
    listElevenLabsVoices(getProviderSettings("elevenlabs")),
}

export function isLookupSource(source: string): boolean {
  return (
    Object.hasOwn(LOOKUP_ENDPOINTS, source) ||
    Object.hasOwn(PROVIDER_LOOKUPS, source)
  )
}

/** The options of one lookup list. Throws a LookupError with a user-facing message. */
export async function loadLookup(
  source: string,
  { now = Date.now() }: { now?: number } = {}
): Promise<LookupOption[]> {
  if (!isLookupSource(source))
    throw new LookupError(404, "Unknown option list.")
  const hit = cache.get(source)
  if (hit && now - hit.at < TTL_MS) return hit.options
  const fromProvider = PROVIDER_LOOKUPS[source]
  if (fromProvider) {
    let options: LookupOption[]
    try {
      options = await fromProvider()
    } catch (error) {
      console.error("[lookups] Could not load a provider option list", {
        source,
        status: error instanceof ProviderError ? error.status : 0,
      })
      throw new LookupError(503, UNAVAILABLE)
    }
    cache.set(source, { at: now, options })
    return options
  }
  const path = LOOKUP_ENDPOINTS[source]
  if (!path) throw new LookupError(404, "Unknown option list.")

  let client: HiggsfieldClient
  try {
    client = createHiggsfieldClient(getHiggsfieldConfig())
  } catch {
    throw new LookupError(503, UNAVAILABLE)
  }
  let options: LookupOption[]
  try {
    options = CURSOR_PAGED.has(source)
      ? await loadPages((cursor) =>
          client.lookup(path, { size: PAGE_SIZE, cursor })
        )
      : parseLookupItems(await client.lookup(path))
  } catch (error) {
    const status = error instanceof HiggsfieldError ? error.status : 502
    console.error("[lookups] Could not load an option list", {
      source,
      status,
      ...(error instanceof HiggsfieldError && error.correlationId
        ? { correlationId: error.correlationId }
        : {}),
    })
    throw new LookupError(503, UNAVAILABLE)
  }
  cache.set(source, { at: now, options })
  return options
}

/** Follows `cursor` until it is null (or stops moving), joining the items. */
async function loadPages(
  fetchPage: (cursor: number) => Promise<unknown>
): Promise<LookupOption[]> {
  const out: LookupOption[] = []
  const seen = new Set<string>()
  let cursor = 0
  for (let page = 0; page < MAX_PAGES; page++) {
    const payload = await fetchPage(cursor)
    for (const option of parseLookupItems(payload)) {
      if (seen.has(option.value)) continue
      seen.add(option.value)
      out.push(option)
    }
    const next =
      payload && typeof payload === "object" && "cursor" in payload
        ? (payload as { cursor: unknown }).cursor
        : null
    if (typeof next !== "number" || !Number.isInteger(next) || next <= cursor)
      break
    cursor = next
  }
  return out
}
