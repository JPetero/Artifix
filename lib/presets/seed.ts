import type { Collection } from "mongodb"

import type { PresetDocument } from "@/lib/db/schemas"

import { SEED_PRESETS, type SeedPreset } from "./seed-data"
import { validatePreset } from "./validate"

/**
 * Upserts the launch effects by slug (`pnpm db:seed:presets`). Idempotent:
 * a re-run rewrites each seeded preset's fields and keeps its `createdAt`;
 * presets an admin added under other slugs are left alone. Every preset is
 * validated against the catalog first, and nothing is written when one
 * fails.
 */
export async function seedPresets(
  presets: Collection<PresetDocument>,
  seeds: readonly SeedPreset[] = SEED_PRESETS,
  now = new Date()
): Promise<{ inserted: string[]; updated: string[]; unchanged: string[] }> {
  const valid = seeds.map((seed) => validatePreset(seed).preset)
  const slugs = valid.map((preset) => preset.slug)
  const duplicate = slugs.find((slug, n) => slugs.indexOf(slug) !== n)
  if (duplicate) throw new Error(`Preset "${duplicate}" is listed twice.`)

  const inserted: string[] = []
  const updated: string[] = []
  const unchanged: string[] = []
  for (const preset of valid) {
    const fields = { ...preset }
    delete fields.createdAt
    delete fields.updatedAt
    const existing = await presets.findOne(
      { slug: preset.slug },
      { projection: { _id: 0, createdAt: 0, updatedAt: 0 } }
    )
    if (existing && sameFields(existing, fields)) {
      unchanged.push(preset.slug)
      continue
    }
    // Fields a seed no longer sets (an edited preset dropped its hint) go.
    const unset: Record<string, ""> = {}
    for (const key of Object.keys(existing ?? {}))
      if (!(key in fields)) unset[key] = ""
    const result = await presets.updateOne(
      { slug: preset.slug },
      {
        $set: { ...fields, updatedAt: now },
        $setOnInsert: { createdAt: now },
        ...(Object.keys(unset).length > 0 ? { $unset: unset } : {}),
      },
      { upsert: true }
    )
    if (result.upsertedCount > 0) inserted.push(preset.slug)
    else updated.push(preset.slug)
  }
  return { inserted, updated, unchanged }
}

function sameFields(a: object, b: object): boolean {
  return stable(a) === stable(b)
}

function stable(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(stable).join(",")}]`
  if (value && typeof value === "object")
    return `{${Object.entries(value)
      .filter(([, v]) => v !== undefined)
      .sort(([x], [y]) => (x < y ? -1 : 1))
      .map(([k, v]) => `${JSON.stringify(k)}:${stable(v)}`)
      .join(",")}}`
  return JSON.stringify(value)
}
