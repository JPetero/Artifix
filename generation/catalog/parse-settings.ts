import {
  decodeShots,
  encodePalette,
  encodeShots,
  isShotLike,
  normalizeHex,
  paletteColors,
  type Shot,
} from "./structured"
import { NONE } from "./types"
import type {
  CatalogEntry,
  ModelEntry,
  PromptRule,
  SettingField,
  SettingValue,
  Workflow,
} from "./types"

/**
 * How a value is checked:
 * - `strict`: anything outside the field throws (server, per workflow);
 * - `lenient`: the template's rule. A value of the wrong type falls back to
 *   the default, an invalid value throws, required values are not checked;
 * - `clamp`: never throws. Values are clamped or reset to the default (the UI
 *   after a mode or model change, model-catalog §4.1 rule 1).
 */
export type ParseMode = "strict" | "lenient" | "clamp"

type Parsed = { value?: SettingValue }

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

/** "aspectRatio" → "Aspect ratio"; a field's own label wins. */
export function fieldLabel(key: string, field?: SettingField): string {
  if (field?.label) return field.label
  return key
    .replace(/([a-z])([A-Z])/g, "$1 $2")
    .replace(/_/g, " ")
    .toLowerCase()
    .replace(/^\w/, (c) => c.toUpperCase())
}

/**
 * True for a Phase 4 contract entry. Every model file uses `defineModel`
 * now, so this holds for every entry; it stays for callers that check.
 */
export function isCatalogEntry(entry: ModelEntry): entry is CatalogEntry {
  return entry.status !== undefined && entry.workflows !== undefined
}

/** Whole numbers only: explicit, else derived from step and min. */
export function rangeIsInteger(
  field: Extract<SettingField, { type: "range" }>
) {
  return (
    field.integer ??
    (Number.isInteger(field.step ?? 1) && Number.isInteger(field.min))
  )
}

/** Single-value enums and `hidden` fields are never rendered. */
export function isHiddenField(field: SettingField): boolean {
  return Boolean(
    field.hidden || (field.type === "enum" && field.values.length === 1)
  )
}

function toNumber(value: unknown): number | undefined {
  if (typeof value === "number") return Number.isFinite(value) ? value : NaN
  if (typeof value === "string" && value.trim() !== "") {
    const n = Number(value)
    return Number.isFinite(n) ? n : NaN
  }
  return undefined
}

function fail(message: string): never {
  throw new Error(message)
}

function missing(field: SettingField, label: string, mode: ParseMode) {
  if (field.required && mode === "strict")
    fail(
      field.type === "enum" || field.type === "lookup"
        ? `Choose a ${label.toLowerCase()}.`
        : field.type === "shots"
          ? `${label}: add at least ${field.minShots} shot${field.minShots === 1 ? "" : "s"}.`
          : field.type === "palette" || field.type === "color"
            ? `Choose a ${label.toLowerCase()}.`
            : `${label} is required.`
    )
  return {}
}

/** Parses one setting value against its field. Omitted values return `{}`. */
export function parseField(
  key: string,
  field: SettingField,
  raw: unknown,
  mode: ParseMode = "strict"
): Parsed {
  const label = fieldLabel(key, field)
  function invalid(detail?: string): never {
    fail(detail ? `${label}: ${detail}` : `Invalid ${label.toLowerCase()}.`)
  }

  switch (field.type) {
    case "enum": {
      const out = (value: string): Parsed => ({
        value: field.integer ? Number(value) : value,
      })
      if (field.values.length === 1) return out(field.values[0]!)
      const fallback = (): Parsed =>
        field.noDefault ? missing(field, label, mode) : out(field.default)
      if (raw === undefined || raw === null || raw === NONE) return fallback()
      const text =
        typeof raw === "string"
          ? raw
          : typeof raw === "number" && field.integer
            ? String(raw)
            : undefined
      if (text === undefined) {
        if (mode === "strict") invalid()
        return fallback()
      }
      if (field.values.includes(text)) return out(text)
      if (mode === "clamp") return fallback()
      return invalid(`choose one of ${field.values.join(", ")}.`)
    }
    case "range": {
      const integer = rangeIsInteger(field)
      const fallback = (): Parsed =>
        field.noDefault ? missing(field, label, mode) : { value: field.default }
      if (raw === undefined || raw === null || raw === "") return fallback()
      const n = typeof raw === "number" ? raw : toNumber(raw)
      if (n === undefined || Number.isNaN(n)) {
        if (mode === "strict") invalid()
        return fallback()
      }
      if (mode === "clamp") {
        const clamped = Math.min(field.max, Math.max(field.min, n))
        return { value: integer ? Math.round(clamped) : clamped }
      }
      if (n < field.min || n > field.max)
        invalid(`must be between ${field.min} and ${field.max}.`)
      if (integer && !Number.isInteger(n)) invalid("must be a whole number.")
      return { value: n }
    }
    case "boolean": {
      if (typeof raw === "boolean") return { value: raw }
      if (raw !== undefined && raw !== null && mode === "strict") invalid()
      return { value: field.default }
    }
    case "text": {
      if (raw !== undefined && raw !== null && typeof raw !== "string") {
        if (mode === "strict") invalid()
        raw = undefined
      }
      const text = typeof raw === "string" ? raw : (field.default ?? "")
      if (!text.trim()) return missing(field, label, mode)
      if (field.maxLength !== undefined && text.length > field.maxLength) {
        if (mode === "clamp") return { value: text.slice(0, field.maxLength) }
        invalid(`at most ${field.maxLength} characters.`)
      }
      if (field.minLength !== undefined && text.length < field.minLength) {
        if (mode === "clamp") return {}
        invalid(`at least ${field.minLength} characters.`)
      }
      return { value: text }
    }
    case "seed": {
      if (raw === undefined || raw === null || raw === "")
        return missing(field, label, mode)
      const n = toNumber(raw)
      if (n === undefined || Number.isNaN(n) || !Number.isInteger(n)) {
        if (mode !== "strict") return {}
        invalid("must be a whole number.")
      }
      let seed = n
      if (seed < field.min || seed > field.max) {
        if (mode === "clamp")
          seed = Math.min(field.max, Math.max(field.min, seed))
        else invalid(`must be between ${field.min} and ${field.max}.`)
      }
      if (field.omitZero && seed === 0) return {}
      return { value: seed }
    }
    case "lookup": {
      if (raw === undefined || raw === null || raw === "")
        return missing(field, label, mode)
      if (typeof raw !== "string") {
        if (mode === "strict") invalid()
        return {}
      }
      if (field.format === "uuid" && !UUID.test(raw)) {
        if (mode === "clamp") return {}
        invalid()
      }
      return { value: raw }
    }
    case "shots":
      return parseShotsField(field, raw, label, mode)
    case "palette": {
      if (raw === undefined || raw === null || raw === "" || raw === NONE)
        return missing(field, label, mode)
      if (typeof raw !== "string" && !Array.isArray(raw)) {
        if (mode === "strict") invalid()
        return missing(field, label, mode)
      }
      const parts = paletteColors(raw)
      const colors = parts.flatMap((part) => normalizeHex(part) ?? [])
      if (mode === "clamp") {
        const kept = colors.slice(0, field.maxColors)
        return kept.length ? { value: encodePalette(kept) } : {}
      }
      if (colors.length !== parts.length) invalid("use colours like #1a2b3c.")
      if (colors.length > field.maxColors)
        invalid(`at most ${field.maxColors} colours.`)
      if (!colors.length) return missing(field, label, mode)
      return { value: encodePalette(colors) }
    }
    case "color": {
      if (raw === undefined || raw === null || raw === "")
        return missing(field, label, mode)
      const hex = normalizeHex(raw)
      if (hex) return { value: hex }
      if (mode === "clamp") return {}
      if (mode === "lenient" && typeof raw !== "string") return {}
      return invalid("use a colour like #1a2b3c.")
    }
  }
}

/** A shot list (`ShotsField`), returned in its canonical JSON form. */
function parseShotsField(
  field: Extract<SettingField, { type: "shots" }>,
  raw: unknown,
  label: string,
  mode: ParseMode
): Parsed {
  if (raw === undefined || raw === null || raw === "" || raw === NONE)
    return missing(field, label, mode)
  const list = decodeShots(raw)
  if (!list) {
    if (mode === "strict") fail(`Invalid ${label.toLowerCase()}.`)
    return missing(field, label, mode)
  }
  if (mode === "clamp") {
    // The editor's view: malformed shots dropped, prompts and durations kept
    // within their limits. Blank prompts stay, so a strict parse names them.
    const shots: Shot[] = list
      .filter(isShotLike)
      .slice(0, field.maxShots)
      .map((shot) => ({
        prompt: shot.prompt.slice(0, field.promptMaxLength),
        duration: Math.min(
          field.maxDuration,
          Math.max(field.minDuration, Math.round(shot.duration))
        ),
      }))
    return shots.length ? { value: encodeShots(shots) } : {}
  }
  if (!list.every(isShotLike)) fail(`Invalid ${label.toLowerCase()}.`)
  if (!list.length) return missing(field, label, mode)
  if (list.length < field.minShots || list.length > field.maxShots)
    fail(
      `${label}: use ${field.minShots}–${field.maxShots} shots (now ${list.length}).`
    )
  const shots = list.map((shot, index) => {
    const prompt = shot.prompt.trim()
    const name = `Shot ${index + 1}`
    if (!prompt) fail(`${name}: describe the shot.`)
    if (prompt.length > field.promptMaxLength)
      fail(
        `${name}: at most ${field.promptMaxLength} characters (now ${prompt.length}).`
      )
    if (
      !Number.isInteger(shot.duration) ||
      shot.duration < field.minDuration ||
      shot.duration > field.maxDuration
    )
      fail(
        `${name}: the duration must be ${field.minDuration}–${field.maxDuration} seconds.`
      )
    return { prompt, duration: shot.duration }
  })
  return { value: encodeShots(shots) }
}

/** The field definition a workflow uses for a key (its override, else the entry's). */
export function fieldFor(
  entry: CatalogEntry,
  workflow: Workflow,
  key: string
): SettingField | undefined {
  return workflow.settings?.[key] ?? entry.settings[key]
}

/** Whether a setting exists in a workflow (model-catalog §4.1 rule 1). */
export function settingApplies(
  entry: CatalogEntry,
  key: string,
  workflow: Workflow
): boolean {
  const field = fieldFor(entry, workflow, key)
  if (!field) return false
  if (field.appliesTo)
    return (
      field.appliesTo.includes(workflow.id) ||
      (workflow.mode !== undefined && field.appliesTo.includes(workflow.mode))
    )
  return (
    key in workflow.params ||
    workflow.when?.[key] !== undefined ||
    Boolean(workflow.uses?.includes(key))
  )
}

/** Every setting that exists in a workflow, with the definition it uses there. */
export function effectiveSettings(
  entry: CatalogEntry,
  workflow: Workflow
): Record<string, SettingField> {
  const out: Record<string, SettingField> = {}
  const keys = new Set([
    ...Object.keys(entry.settings),
    ...Object.keys(workflow.settings ?? {}),
  ])
  for (const key of keys) {
    const field = fieldFor(entry, workflow, key)
    if (field && settingApplies(entry, key, workflow)) out[key] = field
  }
  return out
}

/**
 * Whether a `dependsOn` field exists for these (parsed) values. Fields
 * without one always do.
 */
export function dependencyMet(
  field: SettingField,
  values: Readonly<Record<string, unknown>>
): boolean {
  return (
    !field.dependsOn || values[field.dependsOn.key] === field.dependsOn.value
  )
}

/** Parses the settings of one workflow: only the ones that apply, in the given mode. */
export function parseWorkflowSettings(
  entry: CatalogEntry,
  workflow: Workflow,
  raw: Record<string, unknown>,
  mode: ParseMode = "strict"
): Record<string, SettingValue> {
  const out: Record<string, SettingValue> = {}
  const fields = Object.entries(effectiveSettings(entry, workflow))
  // Dependent fields go second, against the parsed values they depend on: an
  // unmet dependency hides the field (never required, never sent).
  for (const [key, field] of [
    ...fields.filter(([, field]) => !field.dependsOn),
    ...fields.filter(([, field]) => field.dependsOn),
  ]) {
    if (!dependencyMet(field, out)) continue
    const parsed = parseField(key, field, raw[key], mode)
    if (parsed.value !== undefined) out[key] = parsed.value
  }
  return out
}

/**
 * Normalizes raw settings for a model (both the browser and `submitGeneration`
 * call it before `toPlatform`). Unknown keys are dropped and values take their
 * field's type; an invalid value throws. For contract entries a value is
 * accepted when any workflow's definition of the field accepts it; the
 * workflow-specific check (ranges, required values) happens in `toPlatform`.
 */
export function parseSettings(
  model: ModelEntry,
  raw: Record<string, unknown>
): Record<string, SettingValue> {
  const out: Record<string, SettingValue> = {}
  const definitions = new Map<string, SettingField[]>()
  const add = (key: string, field: SettingField) =>
    definitions.set(key, [...(definitions.get(key) ?? []), field])
  for (const [key, field] of Object.entries(model.settings)) add(key, field)
  for (const workflow of model.workflows)
    for (const [key, field] of Object.entries(workflow.settings ?? {}))
      add(key, field)
  for (const [key, fields] of definitions) {
    let error: unknown
    let parsed: Parsed | undefined
    for (const field of fields) {
      try {
        parsed = parseField(key, field, raw[key], "lenient")
        break
      } catch (caught) {
        error = caught
      }
    }
    if (!parsed) throw error
    if (parsed.value !== undefined) out[key] = parsed.value
  }
  return out
}

/** Checks a prompt against a workflow's rule and returns the text to send ("" = omit). */
export function parsePrompt(
  rule: PromptRule | null,
  text: string,
  label: string
): string {
  const prompt = text.trim()
  if (rule === null) {
    if (prompt) fail(`${label} takes no prompt. Clear the prompt to continue.`)
    return ""
  }
  if (!prompt) {
    if (rule.required) fail(`A prompt is required for ${label}.`)
    return ""
  }
  if (rule.minLength !== undefined && prompt.length < rule.minLength)
    fail(`The prompt needs at least ${rule.minLength} characters.`)
  if (rule.maxLength !== undefined && prompt.length > rule.maxLength)
    fail(
      `The prompt can be at most ${rule.maxLength.toLocaleString("en-US")} characters (now ${prompt.length.toLocaleString("en-US")}).`
    )
  return prompt
}
