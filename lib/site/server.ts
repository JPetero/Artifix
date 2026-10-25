import "server-only"

import { unstable_rethrow } from "next/navigation"
import { cache } from "react"

import { MODELS } from "@/generation/catalog"
import type { Surface } from "@/generation/catalog"
import { getCurrentUser, type CurrentUser } from "@/lib/auth/current-user"
import { getBalance } from "@/lib/billing/ledger"
import { BRAND_NAME } from "@/lib/brand"
import { getCollections } from "@/lib/db/collections"
import { isDatabaseConfigured } from "@/lib/db/mongo"

import type { HeaderAccount } from "./account"

/**
 * Server reads for the site chrome and Explore. Each one degrades instead of
 * failing the page: a database that is down or slow renders the page signed
 * out, without the credit pill, or without the Effects and Community strips,
 * after at most the timeout below (the driver itself would wait 30 s).
 */

const VIEWER_TIMEOUT_MS = 5_000
const BALANCE_TIMEOUT_MS = 2_500
const STRIP_TIMEOUT_MS = 3_000

/**
 * `promise`'s value, or `fallback` when it rejects or takes longer than `ms`.
 * Next's own control-flow errors (the dynamic-rendering bail-out that
 * `headers()` throws while prerendering, redirect, notFound) are rethrown so
 * Next still sees them. Failures are logged by name only (no addresses, ids
 * or URLs, decision 8.4).
 */
export async function settleWithin<T>(
  promise: Promise<T>,
  ms: number,
  fallback: T,
  label: string
): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined
  const timeout = new Promise<T>((resolve) => {
    timer = setTimeout(() => {
      console.warn(`[site] ${label} timed out after ${ms} ms`)
      resolve(fallback)
    }, ms)
  })
  const guarded = promise.catch((error: unknown) => {
    unstable_rethrow(error)
    console.error(
      `[site] ${label} failed: ${error instanceof Error ? error.name : typeof error}`
    )
    return fallback
  })
  try {
    return await Promise.race([guarded, timeout])
  } finally {
    clearTimeout(timer)
  }
}

/** The signed-in viewer (id, email, role), or null; never throws. Once per request. */
export const getViewer = cache((): Promise<CurrentUser | null> =>
  settleWithin(getCurrentUser(), VIEWER_TIMEOUT_MS, null, "viewer read")
)

/** The viewer's total credits, or null when it cannot be read right now. */
export const getCreditTotal = cache(
  async (userId: string): Promise<number | null> => {
    const balance = await settleWithin(
      getBalance(userId),
      BALANCE_TIMEOUT_MS,
      null,
      "balance read"
    )
    return balance ? balance.total : null
  }
)

/** The header's account model: null when signed out. */
export async function getHeaderAccount(): Promise<HeaderAccount | null> {
  const viewer = await getViewer()
  if (!viewer) return null
  return {
    email: viewer.email,
    role: viewer.role,
    credits: await getCreditTotal(viewer.id),
  }
}

export type MediaKind = "image" | "video"

const VIDEO_URL = /\.(mp4|webm|mov|m4v)(?:[?#]|$)/i

/** Image or video, judged by the URL's extension. */
export function mediaKindOf(url: string): MediaKind {
  return VIDEO_URL.test(url) ? "video" : "image"
}

export type EffectStripItem = {
  slug: string
  title: string
  category: string
  surface: Surface
  coverUrl: string
  coverKind: MediaKind
}

/** Active presets (Effects), in their admin order; [] when there are none. */
export const getEffectsStrip = cache(
  async (limit = 12): Promise<EffectStripItem[]> => {
    if (!isDatabaseConfigured()) return []
    const read = async () => {
      const { presets } = await getCollections()
      const docs = await presets
        .find(
          { active: true },
          {
            projection: {
              _id: 0,
              slug: 1,
              title: 1,
              category: 1,
              surface: 1,
              coverUrl: 1,
            },
          }
        )
        .sort({ order: 1, slug: 1 })
        .limit(limit)
        .toArray()
      return docs
        .filter((doc) => doc.slug && doc.title && doc.coverUrl)
        .map((doc) => ({
          slug: doc.slug,
          title: doc.title,
          category: doc.category,
          surface: doc.surface,
          coverUrl: doc.coverUrl,
          coverKind: mediaKindOf(doc.coverUrl),
        }))
    }
    return settleWithin(read(), STRIP_TIMEOUT_MS, [], "effects strip read")
  }
)

export type CommunityTeaserItem = {
  id: string
  kind: MediaKind
  url: string
  width?: number
  height?: number
  /** The published prompt, shortened, for the alt text. */
  caption: string
  modelLabel: string
}

const CAPTION_LENGTH = 120

function caption(prompt: string, modelLabel: string): string {
  const text = prompt.replace(/\s+/g, " ").trim()
  if (!text) return `Made with ${modelLabel}`
  return text.length > CAPTION_LENGTH
    ? `${text.slice(0, CAPTION_LENGTH - 1).trimEnd()}…`
    : text
}

/**
 * The newest published generations (owners chose to publish them, decision
 * 6.14): completed, not deleted, with an image or video output. [] when
 * there are none.
 */
export const getCommunityTeaser = cache(
  async (limit = 12): Promise<CommunityTeaserItem[]> => {
    if (!isDatabaseConfigured()) return []
    const read = async () => {
      const { generations } = await getCollections()
      const docs = await generations
        .find(
          {
            isPublic: true,
            status: "completed",
            deletedAt: { $exists: false },
          },
          {
            projection: {
              _id: 1,
              modelId: 1,
              prompt: 1,
              outputs: 1,
            },
          }
        )
        .sort({ publishedAt: -1, createdAt: -1 })
        .limit(limit)
        .toArray()
      const items: CommunityTeaserItem[] = []
      for (const doc of docs) {
        const output = doc.outputs?.find(
          (o) => (o.kind === "image" || o.kind === "video") && o.url
        )
        if (!output || output.kind === "audio") continue
        const modelLabel =
          MODELS.find((model) => model.id === doc.modelId)?.label ?? BRAND_NAME
        items.push({
          id: String(doc._id),
          kind: output.kind,
          url: output.url,
          ...(output.width ? { width: output.width } : {}),
          ...(output.height ? { height: output.height } : {}),
          caption: caption(doc.prompt ?? "", modelLabel),
          modelLabel,
        })
      }
      return items
    }
    return settleWithin(read(), STRIP_TIMEOUT_MS, [], "community teaser read")
  }
)
