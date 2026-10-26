import { priceFor, type PricingRules } from "@/lib/billing/price"
import type { CatalogEntry, MediaRole } from "@/generation/catalog/types"

import {
  shotRoles,
  shotSettings,
  type ShotInputs,
  type ShotModel,
} from "./models"
import { totalSeconds, type Scene } from "./plan"

/**
 * The cost preview (decision 13.43): the list price of every shot from
 * priceFor over the live pricing rules, plus narration and music. Admin
 * runs are waived (13.28), so this is the provider-bill estimate, not a
 * charge. Pure.
 */

/**
 * Rough wall-clock minutes per shot (queue + render), for the estimate.
 * Local figures were measured on an RTX 4060 8 GB (2026-10-26): Wan 2.1
 * 1.3B ≈ 10 min per 5 s shot; Wan 2.2 5B at 720p ≈ 20 min at 30 steps,
 * so ≈ 35 min at the 50-step quality default (decision 13.50), plus the
 * 1080p frame upscale: 121 frames in 1047 s measured (13.52), so ≈ 55 min.
 */
export const SHOT_MINUTES = { cloud: 2, local: 10, localHq: 55 } as const
export const ASSEMBLY_MINUTES_PER_MOVIE_MINUTE = 0.5
/** ElevenLabs music is capped at 300 s; longer movies loop it. */
export const MUSIC_MAX_SECONDS = 300

export type CostPreview = {
  clips: number
  seconds: number
  credits: number
  usd: number
  /** Items with no price (unpriced model or configuration). */
  unpriced: number
  narrationLines: number
  estimatedMinutes: number
}

export type CostInput = {
  entry: CatalogEntry | null
  model: ShotModel
  scenes: Scene[]
  inputs: ShotInputs[]
  resolution?: string
  aspect: string
  narration: { on: boolean; ttsModel?: string }
  music: boolean
  rules: PricingRules
}

const roleMedia = (roles: MediaRole[]) =>
  roles.map((role) => ({ role, kind: "image" as const }))

export function costPreview(input: CostInput): CostPreview {
  let credits = 0
  let usd = 0
  let unpriced = 0
  const add = (quote: { credits: number; usd: number } | null) => {
    if (!quote) return void (unpriced += 1)
    credits += quote.credits
    usd += quote.usd
  }
  if (!input.model.local)
    input.scenes.forEach((scene, index) => {
      const inputs = input.inputs[index] ?? { start: "none", references: false }
      add(
        input.entry
          ? priceFor(
              input.entry,
              shotSettings(input.model, {
                duration: scene.duration,
                resolution: input.resolution,
                aspect: input.aspect,
              }),
              roleMedia(shotRoles(inputs)),
              input.rules
            )
          : null
      )
    })
  const lines = input.narration.on
    ? input.scenes.filter((s) => s.narration.trim())
    : []
  for (const scene of lines)
    add(
      priceFor(
        "elevenlabs-tts",
        { model: input.narration.ttsModel ?? "eleven_v4" },
        [],
        input.rules,
        { textLength: scene.narration.trim().length }
      )
    )
  const seconds = totalSeconds(input.scenes)
  if (input.music)
    add(
      priceFor(
        "elevenlabs-music",
        {
          duration: Math.max(
            3,
            Math.min(MUSIC_MAX_SECONDS, Math.ceil(seconds))
          ),
          instrumental: true,
        },
        [],
        input.rules
      )
    )
  const perShot = !input.model.local
    ? SHOT_MINUTES.cloud
    : input.model.id === "local-wan22"
      ? SHOT_MINUTES.localHq
      : SHOT_MINUTES.local
  return {
    clips: input.scenes.length,
    seconds,
    credits,
    usd: Math.round(usd * 100) / 100,
    unpriced,
    narrationLines: lines.length,
    estimatedMinutes: Math.ceil(
      input.scenes.length * perShot +
        (seconds / 60) * ASSEMBLY_MINUTES_PER_MOVIE_MINUTE +
        (lines.length ? 1 : 0) +
        (input.music ? 1 : 0)
    ),
  }
}
