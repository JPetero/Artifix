"use client"

import { useEffect, useMemo, useState, useSyncExternalStore } from "react"

import { MODELS } from "@/generation/catalog"
import { costLabel } from "@/lib/billing/price-label"
import type {
  GenerationPlane,
  MediaKind,
  MediaRole,
  ModelEntry,
} from "@/generation/catalog/types"

import {
  fromPrice,
  isModelPriced,
  priceFor,
  type PriceMedia,
  type PriceQuote,
  type PricingRules,
} from "./price"

/**
 * Browser-side prices (brief §9 "Generate ✦ {cost}", decision 13.13): the
 * rules come from GET /api/pricing once per page (refreshed after a minute
 * or on demand), and the same pure `priceFor` the server runs turns them
 * into credits. Video lengths, which some models bill by, are read from the
 * file's metadata in the browser when the media item does not carry them.
 * The server always prices again and refuses a higher price
 * (PRICE_CHANGED), so these numbers are for display only.
 */

const REFRESH_MS = 60_000

type Store = {
  rules: PricingRules | null
  error: string | null
  at: number
}

let store: Store = { rules: null, error: null, at: 0 }
let inflight: Promise<void> | null = null
const listeners = new Set<() => void>()

function emit(next: Store) {
  store = next
  for (const listener of listeners) listener()
}

function subscribe(listener: () => void) {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

const SERVER_SNAPSHOT: Store = { rules: null, error: null, at: 0 }

/** Fetches the rules (deduplicated); `force` ignores the one-minute cache. */
export function loadPricingRules(force = false): Promise<void> {
  if (!force && store.rules && Date.now() - store.at < REFRESH_MS)
    return Promise.resolve()
  inflight ??= fetch("/api/pricing", { cache: "no-store" })
    .then(async (response) => {
      if (!response.ok) throw new Error(`HTTP ${response.status}`)
      const rules = (await response.json()) as PricingRules
      emit({ rules, error: null, at: Date.now() })
    })
    .catch(() => {
      emit({ ...store, error: "Prices are unavailable right now." })
    })
    .finally(() => {
      inflight = null
    })
  return inflight
}

/** Call after a PRICE_CHANGED answer: the next render prices with fresh rules. */
export function refreshPricingRules(): Promise<void> {
  return loadPricingRules(true)
}

/** The pricing rules, or null while they load (or when they failed: see `error`). */
export function usePricingRules(): {
  rules: PricingRules | null
  error: string | null
} {
  const snapshot = useSyncExternalStore(
    subscribe,
    () => store,
    () => SERVER_SNAPSHOT
  )
  useEffect(() => {
    void loadPricingRules()
  }, [])
  return { rules: snapshot.rules, error: snapshot.error }
}

// Video lengths ----------------------------------------------------------------

const durations = new Map<string, number | null>()
const pending = new Map<string, Promise<number | null>>()

/** The length of a video URL from its metadata (browser only), cached per URL. */
export function readVideoDuration(url: string): Promise<number | null> {
  if (durations.has(url)) return Promise.resolve(durations.get(url) ?? null)
  const existing = pending.get(url)
  if (existing) return existing
  const probe = new Promise<number | null>((resolve) => {
    const video = document.createElement("video")
    const done = (value: number | null) => {
      video.removeAttribute("src")
      video.load()
      durations.set(url, value)
      pending.delete(url)
      resolve(value)
    }
    const timer = window.setTimeout(() => done(null), 15_000)
    video.preload = "metadata"
    video.muted = true
    video.onloadedmetadata = () => {
      window.clearTimeout(timer)
      const seconds = video.duration
      done(Number.isFinite(seconds) && seconds > 0 ? seconds : null)
    }
    video.onerror = () => {
      window.clearTimeout(timer)
      done(null)
    }
    video.src = url
  })
  pending.set(url, probe)
  return probe
}

/** A media item as the generator holds it: a role, maybe a kind, URL and length. */
export type PricedMediaItem = {
  role: MediaRole
  kind?: MediaKind
  url?: string
  durationSec?: number
}

function flatten(
  media: readonly PricedMediaItem[] | GenerationPlane["media"] | undefined
): PricedMediaItem[] {
  if (!media) return []
  if (Array.isArray(media)) return [...(media as readonly PricedMediaItem[])]
  return Object.values(media as GenerationPlane["media"]).flatMap((items) =>
    (items ?? []).map((item) => ({
      role: item.role,
      ...(item.kind ? { kind: item.kind } : {}),
      url: item.url,
      ...durationOf(item),
    }))
  )
}

const VIDEO_ROLES: readonly MediaRole[] = ["video", "source"]

function durationOf(item: object): { durationSec?: number } {
  const value = (item as { durationSec?: unknown }).durationSec
  return typeof value === "number" && value > 0 ? { durationSec: value } : {}
}

/** Media with `durationSec` filled in for videos, as their metadata loads. */
function useWithDurations(items: PricedMediaItem[]): PriceMedia[] {
  const [, setVersion] = useState(0)
  const key = items.map((item) => `${item.role}:${item.url ?? ""}`).join("|")
  useEffect(() => {
    let live = true
    const urls = items
      .filter(
        (item) =>
          item.url &&
          item.durationSec === undefined &&
          (item.kind === "video" ||
            (!item.kind && VIDEO_ROLES.includes(item.role)))
      )
      .map((item) => item.url!)
      .filter((url) => !durations.has(url))
    if (urls.length === 0) return
    void Promise.all(urls.map(readVideoDuration)).then(() => {
      if (live) setVersion((v) => v + 1)
    })
    return () => {
      live = false
    }
    // `key` stands for the items.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key])
  return items.map((item) => {
    const known =
      item.durationSec ??
      (item.url ? (durations.get(item.url) ?? undefined) : undefined)
    return {
      role: item.role,
      ...(item.kind ? { kind: item.kind } : {}),
      ...(known ? { durationSec: known } : {}),
    }
  })
}

// Generate button -----------------------------------------------------------------

export { costLabel } from "@/lib/billing/price-label"

export type GenerationPriceState = {
  /** "loading" until the rules arrive; "unavailable" when there is no price. */
  status: "loading" | "ready" | "unavailable"
  quote: PriceQuote | null
  /** What the run costs; null while loading or unavailable. 0 when waived. */
  credits: number | null
  /** The run's price before any waiver (admins see what it would cost). */
  listCredits: number | null
  /** True for admins: the run is free for them (decision 13.28). */
  waived: boolean
  /** A video length is still loading: `credits` is the shortest-source price. */
  estimated: boolean
  /**
   * A token reserve (decision 13.36): `credits` is the most the run costs
   * ("✦ up to N"); the unused part comes back once it finishes.
   */
  upTo: boolean
  /** Button text after "Generate": "✦ 60", "Free (admin)", or "" while loading. */
  label: string
}

/**
 * The Generate button's price for the current entry, settings and media.
 * Pass `isAdmin` (the viewer's role is "admin") to show the waiver instead
 * of a cost; pass `inputMode` (the panel's sub-tab) so the right workflow
 * is priced.
 */
export function useGenerationPrice(
  entry: ModelEntry | null | undefined,
  settings: Readonly<Record<string, unknown>>,
  media: readonly PricedMediaItem[] | GenerationPlane["media"] | undefined,
  options: { inputMode?: string; isAdmin?: boolean; textLength?: number } = {}
): GenerationPriceState {
  const { rules } = usePricingRules()
  const items = useWithDurations(flatten(media))
  // Settings and media are compared by value: the panel rebuilds them often.
  const settingsKey = JSON.stringify(settings)
  const itemsKey = JSON.stringify(items)
  const inputMode = options.inputMode
  const textLength = options.textLength
  const quote = useMemo(
    () =>
      entry && rules
        ? priceFor(
            entry,
            JSON.parse(settingsKey) as Record<string, unknown>,
            JSON.parse(itemsKey) as PriceMedia[],
            rules,
            {
              ...(inputMode ? { inputMode } : {}),
              ...(textLength !== undefined ? { textLength } : {}),
            }
          )
        : null,
    [entry, rules, settingsKey, itemsKey, inputMode, textLength]
  )
  const waived = Boolean(options.isAdmin)
  const status: GenerationPriceState["status"] = !rules
    ? "loading"
    : quote
      ? "ready"
      : "unavailable"
  const state = {
    status,
    quote,
    credits: quote ? (waived ? 0 : quote.credits) : null,
    listCredits: quote?.credits ?? null,
    waived: waived && quote !== null,
    estimated: (quote?.missingDurations ?? 0) > 0,
    upTo: quote?.upTo === true,
  }
  return { ...state, label: costLabel(state) }
}

/** The picker's "from ✦N" for a model, or null (loading, or no price: hidden). */
export function useModelPriceFrom(
  model: string | ModelEntry
): { credits: number; usd: number } | null {
  const { rules } = usePricingRules()
  return useMemo(() => (rules ? fromPrice(model, rules) : null), [model, rules])
}

/**
 * Catalog models without an enabled price (hidden by the rules, or never
 * priced): filter them out of the picker. Null while the rules load.
 */
export function useUnpricedModelIds(): ReadonlySet<string> | null {
  const { rules } = usePricingRules()
  return useMemo(() => {
    if (!rules) return null
    return new Set(
      MODELS.filter((model) => !isModelPriced(model.id, rules)).map(
        (model) => model.id
      )
    )
  }, [rules])
}
