import {
  presentRoles,
  unsupportedRole,
  validateWorkflowMedia,
} from "./media-inputs"
import {
  effectiveSettings,
  fieldFor,
  isHiddenField,
  parseField,
  parsePrompt,
  parseSettings,
  parseWorkflowSettings,
} from "./parse-settings"
import { hexToRgbObject, paletteColors, shotsOf } from "./structured"
import { NONE } from "./types"
import type {
  BodyContext,
  CatalogEntry,
  GenerationPlane,
  MediaFieldSpec,
  MediaRole,
  ModelEntry,
  PlatformRequest,
  SettingField,
  SettingValue,
  Workflow,
} from "./types"

export function urls(plane: GenerationPlane, role: MediaRole): string[] {
  return (plane.media[role] ?? []).map((item) => item.url)
}

// --- Helpers for family files -------------------------------------------

/** One URL string field, e.g. `single("image_url")`. */
export function single(
  field: string,
  formats?: readonly string[]
): MediaFieldSpec {
  return { field, max: 1, single: true, ...(formats ? { formats } : {}) }
}

/** An array field with its documented `maxItems`, e.g. `list("image_urls", 30)`. */
export function list(
  field: string,
  max: number,
  formats?: readonly string[]
): MediaFieldSpec {
  return { field, max, ...(formats ? { formats } : {}) }
}

/**
 * Start frame plus optional end frame. The end-frame field is per family
 * (model-catalog §4.1 rule 8): `last_image_url` (Kling 3.0), `last_frame_url`
 * (Kling O3 / Omni), `end_image_url` (Seedance, Wan 2.7 / 3.0, MiniMax H3,
 * LTX-2.5, PixVerse V6). Pair it with `requiredRoles: ["start"]`.
 */
export function frames(
  startField: string,
  endField?: string
): Partial<Record<MediaRole, MediaFieldSpec>> {
  return {
    start: single(startField),
    ...(endField ? { end: single(endField) } : {}),
  }
}

/** `params` for keys whose API field is the snake_case of the key. */
export function snakeParams(...keys: string[]): Record<string, string> {
  return Object.fromEntries(
    keys.map((key) => [
      key,
      key.replace(/[A-Z]/g, (c) => `_${c.toLowerCase()}`),
    ])
  )
}

/** Documented string switches (rule 6): `send: ON_OFF` → "on" | "off". */
export const ON_OFF = ["on", "off"] as const
/** `keep_original_sound`: "yes" | "no". */
export const YES_NO = ["yes", "no"] as const

// --- Workflow routing ----------------------------------------------------

/** Workflows of an input mode (all of them when the plane names none). */
export function workflowsForMode(
  entry: CatalogEntry,
  inputMode?: string
): Workflow[] {
  if (inputMode === undefined) return [...entry.workflows]
  if (!entry.mediaModes?.some((mode) => mode.id === inputMode))
    throw new Error(`Unknown input mode for ${entry.label}.`)
  return entry.workflows.filter((workflow) => workflow.mode === inputMode)
}

function whenMatches(
  entry: CatalogEntry,
  workflow: Workflow,
  raw: Record<string, unknown>
): boolean {
  for (const [key, expected] of Object.entries(workflow.when ?? {})) {
    const field = fieldFor(entry, workflow, key)
    if (!field) return false
    const value = parseField(key, field, raw[key], "clamp").value
    if (String(value ?? NONE) !== expected) return false
  }
  return true
}

/**
 * The workflow a plane goes to: the first, in declaration order, of its input
 * mode whose `when` settings match, that accepts every attached role and has
 * its required roles. When none is ready, the first one that accepts the
 * attachments is returned so validation can say what is missing.
 */
export function resolveWorkflow(
  entry: CatalogEntry,
  plane: Pick<GenerationPlane, "inputMode" | "media" | "settings">
): Workflow {
  const present = presentRoles(plane.media)
  const candidates = workflowsForMode(entry, plane.inputMode).filter(
    (workflow) => whenMatches(entry, workflow, plane.settings)
  )
  if (!candidates.length)
    throw new Error(`${entry.label} has no workflow for these settings.`)
  const accepting = candidates.filter((workflow) =>
    present.every((role) => workflow.media[role])
  )
  const ready = accepting.find(
    (workflow) =>
      (workflow.requiredRoles ?? []).every((role) => present.includes(role)) &&
      (!workflow.requireAnyOf?.length ||
        workflow.requireAnyOf.some((role) => present.includes(role)))
  )
  if (ready) return ready
  if (accepting[0]) return accepting[0]
  const unsupported = present.find(
    (role) => !candidates.some((workflow) => workflow.media[role])
  )
  if (unsupported) throw new Error(unsupportedRole(unsupported))
  throw new Error(
    present.some((role) => role === "start" || role === "end")
      ? "Use either frames or references, not both. Remove incompatible attachments."
      : `These attachments can't be combined in one ${entry.label} request. Remove some of them.`
  )
}

/** The workflow the UI should show settings for; never throws. */
export function findWorkflow(
  entry: ModelEntry,
  plane: Pick<GenerationPlane, "inputMode" | "media" | "settings">
): Workflow | undefined {
  try {
    return resolveWorkflow(entry, plane)
  } catch {
    try {
      return workflowsForMode(entry, plane.inputMode)[0]
    } catch {
      return entry.workflows[0]
    }
  }
}

/**
 * The settings to render: those of the given workflow, else of every workflow
 * in the input mode (else the entry), first definition winning. Hidden fields
 * (`hidden`, single-value enums) are left out.
 */
export function settingsFor(
  entry: ModelEntry,
  scope: { workflow?: string; inputMode?: string } = {}
): [string, SettingField][] {
  const chosen = entry.workflows.find((w) => w.id === scope.workflow)
  let workflows: Workflow[]
  try {
    workflows = chosen ? [chosen] : workflowsForMode(entry, scope.inputMode)
  } catch {
    workflows = [...entry.workflows]
  }
  const out = new Map<string, SettingField>()
  for (const workflow of workflows)
    for (const [key, field] of Object.entries(
      effectiveSettings(entry, workflow)
    ))
      if (!out.has(key) && !isHiddenField(field)) out.set(key, field)
  const order = Object.keys(entry.settings)
  return [...out].sort(
    ([a], [b]) =>
      (order.indexOf(a) + 1 || order.length + 1) -
      (order.indexOf(b) + 1 || order.length + 1)
  )
}

// --- Bodies --------------------------------------------------------------

function sendValue(
  entry: CatalogEntry,
  workflow: Workflow,
  key: string,
  value: SettingValue
): unknown {
  const field = fieldFor(entry, workflow, key)
  if (field?.type === "boolean" && field.send && typeof value === "boolean")
    return value ? field.send[0] : field.send[1]
  // Structured kinds travel as strings and expand here (structured.ts).
  if (field?.type === "shots") return shotsOf(value)
  if (field?.type === "palette") return paletteColors(value).map(hexToRgbObject)
  if (field?.type === "color" && typeof value === "string")
    return hexToRgbObject(value)
  return value
}

/** The generic body: prompt (when not blank), `params`, `fixed` and media fields. */
export function buildBody(
  entry: CatalogEntry,
  workflow: Workflow,
  prompt: string,
  settings: Readonly<Record<string, SettingValue>>,
  plane: GenerationPlane
): Record<string, unknown> {
  const body: Record<string, unknown> = {}
  if (prompt && workflow.prompt)
    body[workflow.prompt.field ?? "prompt"] = prompt
  for (const [key, field] of Object.entries(workflow.params)) {
    const value = settings[key]
    if (value !== undefined)
      body[field] = sendValue(entry, workflow, key, value)
  }
  Object.assign(body, workflow.fixed)
  for (const [role, spec] of Object.entries(workflow.media) as [
    MediaRole,
    MediaFieldSpec,
  ][]) {
    const attached = urls(plane, role)
    // Empty arrays are omitted (rule 9).
    if (!attached.length) continue
    body[spec.field] = spec.single ? attached[0] : attached
  }
  return body
}

export type MappedPlane = {
  workflow: Workflow
  /** The parsed settings that apply to the workflow (store these). */
  settings: Record<string, SettingValue>
  request: PlatformRequest
}

/**
 * The full pipeline for a contract entry, shared by the browser and the
 * server: route, validate media, check the prompt, parse settings strictly,
 * run cross-field rules, then build the body from declared fields only.
 */
export function mapPlane(
  entry: CatalogEntry,
  plane: GenerationPlane
): MappedPlane {
  if ("path" in plane || "endpoint" in plane)
    throw new Error("Model paths come from the catalog, never the request.")
  const workflow = resolveWorkflow(entry, plane)
  validateWorkflowMedia(entry, workflow, plane.media)
  const prompt = parsePrompt(workflow.prompt, plane.prompt.text, entry.label)
  const settings = parseWorkflowSettings(
    entry,
    workflow,
    plane.settings,
    "strict"
  )
  const body = buildBody(entry, workflow, prompt, settings, plane)
  const ctx: BodyContext = {
    entry,
    workflow,
    plane,
    prompt,
    settings,
    urls: (role) => urls(plane, role),
    body,
  }
  workflow.validate?.(ctx)
  return {
    workflow,
    settings,
    request: { path: workflow.path, body: workflow.body?.(ctx) ?? body },
  }
}

/**
 * Settings for display and for building a plane in the browser: clamped to
 * the active workflow (rule 1), so a mode or tier change never leaves an
 * out-of-range value behind. Without a workflow, the entry-wide parse.
 */
export function normalizeSettings(
  entry: ModelEntry,
  raw: Record<string, unknown>,
  workflow?: Workflow
): Record<string, SettingValue> {
  if (!workflow) return parseSettings(entry, raw)
  return parseWorkflowSettings(entry, workflow, raw, "clamp")
}
