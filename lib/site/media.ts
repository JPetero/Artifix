import "server-only"

import { getCollections } from "@/lib/db/collections"
import { isFeatureConfigured } from "@/lib/env"

import {
  siteMediaKey,
  type SiteMediaEntry,
  type SiteMediaMap,
} from "./media-keys"
import { settleWithin } from "./server"

/**
 * The showcase media map (decision 13.34), read once a minute per server
 * instance: the slots change only when `pnpm media:showcase` runs, and the
 * root layout asks on every request. A failed or slow read is an empty map,
 * so the site shows its SVG art instead of an error.
 */

/**
 * Owner-picked photos shipped in `public/showcase` (decision 13.76): Maya,
 * Artifix's own AI character, made on our engine. They fill these slots
 * until `site_media` has media for them, so the site never looks empty.
 * The hero's centre card is the video card and waits for a real clip.
 */
const MAYA_ALT = "Maya, an AI character made with Artifix"
const BUNDLED: SiteMediaMap = {
  [siteMediaKey.hero("left")]: {
    url: "/showcase/maya-gym.webp",
    kind: "image",
    alt: MAYA_ALT,
  },
  [siteMediaKey.hero("right")]: {
    url: "/showcase/maya-market.webp",
    kind: "image",
    alt: MAYA_ALT,
  },
  [siteMediaKey.signUp()]: {
    url: "/showcase/maya-car.webp",
    kind: "image",
    alt: MAYA_ALT,
  },
  [siteMediaKey.auth("image")]: {
    url: "/showcase/maya-car.webp",
    kind: "image",
    alt: MAYA_ALT,
  },
}

const TTL_MS = 60_000
const TIMEOUT_MS = 2_000

type CacheState = {
  at: number
  value: SiteMediaMap
  pending?: Promise<SiteMediaMap>
}
const globalState = globalThis as typeof globalThis & {
  __artifixSiteMedia?: CacheState
}

async function readAll(): Promise<SiteMediaMap> {
  const { siteMedia } = await getCollections()
  const docs = await siteMedia
    .find({}, { projection: { url: 1, kind: 1, alt: 1 } })
    .limit(500)
    .toArray()
  const map: Record<string, SiteMediaEntry> = {}
  for (const doc of docs)
    map[doc._id] = { url: doc.url, kind: doc.kind, alt: doc.alt }
  return map
}

export async function getSiteMedia(): Promise<SiteMediaMap> {
  if (!isFeatureConfigured("database")) return BUNDLED
  return { ...BUNDLED, ...(await readCached()) }
}

async function readCached(): Promise<SiteMediaMap> {
  const state = (globalState.__artifixSiteMedia ??= { at: 0, value: {} })
  if (Date.now() - state.at < TTL_MS) return state.value
  state.pending ??= settleWithin(
    readAll(),
    TIMEOUT_MS,
    state.value,
    "site media"
  )
    .then((value) => {
      state.value = value
      state.at = Date.now()
      return value
    })
    .finally(() => {
      state.pending = undefined
    })
  return state.pending
}
