import { resolveWorkflow } from "@/generation/catalog/mappers"
import { effectiveSettings } from "@/generation/catalog/parse-settings"
import type {
  CatalogEntry,
  GenerationPlane,
  MediaRole,
  SettingField,
  Workflow,
} from "@/generation/catalog/types"

import type { DurationRange } from "./plan"

/**
 * Which models can shoot a movie and how (decision 13.43), read from the
 * catalog: the duration range of the text-to-video workflow, the
 * resolutions, and the media roles the workflows take. A model with a
 * `start` role continues each shot from the previous shot's last frame; a
 * model with a `reference` role gets the same reference images every shot.
 * Pure (no server-only), so the continuation rules are unit-tested.
 */

export const LOCAL_WAN_ID = "local-wan"
/** Local refs cap: we pass at most this many reference images per shot. */
export const MAX_REFERENCES = 4

export type ShotModel = {
  id: string
  label: string
  local: boolean
  range: DurationRange
  resolutions: string[]
  defaultResolution: string | null
  aspects: string[]
  /** A workflow takes a start frame (image to video). */
  startFrame: boolean
  /** Reference images a workflow takes (0 = none). */
  references: number
  /** One workflow takes a start frame and references together. */
  startWithReferences: boolean
}

/** Wan 2.2 5B via Local GPU mode (13.47): 121 frames at 24 fps ≈ 5 s, 720p. */
export const LOCAL_WAN22_ID = "local-wan22"

export const LOCAL_WAN22: ShotModel = {
  id: LOCAL_WAN22_ID,
  label: "Local GPU (Wan 2.2 5B, 720p, best quality)",
  local: true,
  range: { min: 5, max: 5, step: 1, fixed: true },
  resolutions: ["720p"],
  defaultResolution: "720p",
  aspects: ["16:9", "9:16"],
  startFrame: true,
  references: 0,
  startWithReferences: false,
}

/** True for the shot models rendered by Local GPU mode. */
export const isLocalShotModel = (id: string) =>
  id === LOCAL_WAN_ID || id === LOCAL_WAN22_ID

/** Wan 2.1 1.3B via Local GPU mode (13.41): 81 frames at 16 fps ≈ 5 s. */
export const LOCAL_WAN: ShotModel = {
  id: LOCAL_WAN_ID,
  label: "Local GPU (Wan 2.1 1.3B, 480p)",
  local: true,
  range: { min: 5, max: 5, step: 1, fixed: true },
  resolutions: ["480p"],
  defaultResolution: "480p",
  aspects: ["16:9"],
  startFrame: true,
  references: 0,
  startWithReferences: false,
}

const media = (roles: MediaRole[]): GenerationPlane["media"] =>
  Object.fromEntries(
    roles.map((role) => [role, [{ id: role, url: "", role }]])
  ) as GenerationPlane["media"]

/** The workflow a shot with these roles routes to, or null when none takes them. */
export function shotWorkflow(
  entry: CatalogEntry,
  roles: MediaRole[]
): Workflow | null {
  try {
    const workflow = resolveWorkflow(entry, {
      media: media(roles),
      settings: {},
    })
    const required = workflow.requiredRoles ?? []
    if (!roles.every((role) => workflow.media[role])) return null
    if (!required.every((role) => roles.includes(role))) return null
    if (
      workflow.requireAnyOf?.length &&
      !workflow.requireAnyOf.some((role) => roles.includes(role))
    )
      return null
    return workflow
  } catch {
    return null
  }
}

function rangeOf(field: SettingField | undefined): DurationRange {
  if (field?.type === "range")
    return { min: field.min, max: field.max, step: field.step ?? 1 }
  if (field?.type === "enum") {
    const values = field.values.map(Number).filter((n) => n > 0)
    if (values.length)
      return {
        min: Math.min(...values),
        max: Math.max(...values),
        step: 1,
        values,
      }
  }
  return { min: 5, max: 5, step: 1, fixed: true }
}

function enumValues(field: SettingField | undefined): string[] {
  return field?.type === "enum" ? [...field.values].filter(Boolean) : []
}

/** A movie-capable video model, or null (edit-only, motion control, …). */
export function shotModelInfo(entry: CatalogEntry): ShotModel | null {
  if (entry.surface !== "video" || !entry.tabs.includes("create")) return null
  const text = shotWorkflow(entry, [])
  const start = shotWorkflow(entry, ["start"])
  if (!text && !start) return null
  const reference = shotWorkflow(entry, ["reference"])
  const both = shotWorkflow(entry, ["start", "reference"])
  const base = text ?? start!
  const settings = effectiveSettings(entry, base)
  const resolutions = enumValues(settings.resolution)
  const aspects = enumValues(settings.aspectRatio)
  return {
    id: entry.id,
    label: entry.label,
    local: false,
    range: rangeOf(settings.duration),
    resolutions,
    defaultResolution:
      settings.resolution?.type === "enum"
        ? settings.resolution.default || resolutions[0] || null
        : null,
    aspects,
    startFrame: Boolean(start),
    references: reference?.media.reference?.max ?? 0,
    startWithReferences: Boolean(both),
  }
}

export type ShotInputs = {
  /** none, the previous shot's last frame, or the first reference image. */
  start: "none" | "previous" | "reference"
  references: boolean
}

/**
 * Per shot: where its start frame comes from and whether it gets the
 * shared references. Shot 1 uses the references (or the first one as the
 * start frame); later shots continue from the previous last frame when the
 * model takes a start frame and continuation is on, keeping the references
 * only when one workflow accepts both.
 */
export function continuityPlan(
  model: ShotModel,
  count: number,
  options: { references: number; lastFrame: boolean }
): ShotInputs[] {
  const refs = options.references > 0 && !model.local
  return Array.from({ length: count }, (_, index): ShotInputs => {
    if (index > 0 && options.lastFrame && model.startFrame)
      return {
        start: "previous",
        references: refs && model.startWithReferences,
      }
    if (refs && model.references > 0) return { start: "none", references: true }
    if (index === 0 && refs && model.startFrame)
      return { start: "reference", references: model.startWithReferences }
    return { start: "none", references: false }
  })
}

/** The roles a shot's plane carries. */
export function shotRoles(inputs: ShotInputs): MediaRole[] {
  const roles: MediaRole[] = []
  if (inputs.start !== "none") roles.push("start")
  if (inputs.references) roles.push("reference")
  return roles
}

/** The raw settings a shot asks for; the workflow's clamp keeps what applies. */
export function shotSettings(
  model: ShotModel,
  options: { duration: number; resolution?: string; aspect: string }
): Record<string, unknown> {
  return {
    ...(model.range.fixed ? {} : { duration: options.duration }),
    ...(options.resolution && model.resolutions.includes(options.resolution)
      ? { resolution: options.resolution }
      : {}),
    ...(model.aspects.includes(options.aspect)
      ? { aspectRatio: options.aspect }
      : {}),
    // Narration and music are mixed in later; shot audio is dropped.
    generateAudio: false,
  }
}

/** The generation plane of one cloud shot. */
export function shotPlane(
  entry: CatalogEntry,
  model: ShotModel,
  shot: {
    prompt: string
    duration: number
    inputs: ShotInputs
    startUrl?: string
    referenceUrls: string[]
    resolution?: string
    aspect: string
  }
): GenerationPlane {
  const roles = shotRoles(shot.inputs)
  const workflow = shotWorkflow(entry, roles)
  if (!workflow) throw new Error(`${entry.label} cannot take these inputs.`)
  const planeMedia: GenerationPlane["media"] = {}
  if (shot.inputs.start !== "none" && shot.startUrl)
    planeMedia.start = [
      { id: "start", url: shot.startUrl, role: "start", kind: "image" },
    ]
  if (shot.inputs.references) {
    const max = Math.min(MAX_REFERENCES, workflow.media.reference?.max ?? 0)
    planeMedia.reference = shot.referenceUrls.slice(0, max).map((url, i) => ({
      id: `ref${i}`,
      url,
      role: "reference",
      kind: "image",
    }))
  }
  const raw = shotSettings(model, shot)
  const fields = effectiveSettings(entry, workflow)
  const settings = Object.fromEntries(
    Object.entries(raw).filter(([key]) => key in fields)
  )
  return {
    model: entry.id,
    ...(workflow.mode ? { inputMode: workflow.mode } : {}),
    prompt: {
      text: workflow.prompt?.maxLength
        ? shot.prompt.slice(0, workflow.prompt.maxLength)
        : shot.prompt,
    },
    media: planeMedia,
    settings,
  }
}
