/**
 * The generator page's pure rules (decision 13.7): tabs and sub-tabs, URL
 * parameters, the panel's inline settings, the Generate label, the hover
 * rail per tile state, Reuse and Animate hand-offs and the picker's search.
 * No React and no browser APIs, so tests import it directly.
 */
import {
  MODELS,
  entryTabs,
  generatorTabs,
  getModel,
  modelsForSurface,
  resolveModelId,
} from "@/generation/catalog"
import type {
  GeneratorTab,
  MediaItem,
  MediaKind,
  MediaMode,
  MediaRole,
  ModelEntry,
  SettingField,
  SettingValue,
  Surface,
  Workflow,
} from "@/generation/catalog"
import { settingsFor } from "@/generation/catalog/mappers"
import {
  ROLE_KIND,
  inferInputMode,
  resolveInputMode,
  tabModes,
} from "@/generation/catalog/media-inputs"
import { fieldLabel } from "@/generation/catalog/parse-settings"
import {
  paletteColors,
  shotsDuration,
  shotsOf,
} from "@/generation/catalog/structured"
import { NONE } from "@/generation/catalog/types"
import { BILLING_MESSAGES } from "@/lib/billing/errors"
import { GENERATION_MESSAGES } from "@/lib/generations/messages"

export const GENERATOR_TABS: readonly GeneratorTab[] = [
  "create",
  "edit",
  "motion",
]

/** Tab names (decision 13.7): Create Video / Edit Video / Motion Control, Create / Edit. */
export function tabLabel(surface: Surface, tab: GeneratorTab): string {
  if (tab === "motion") return "Motion Control"
  const verb = tab === "edit" ? "Edit" : "Create"
  return surface === "video" ? `${verb} Video` : verb
}

/** The surface's tabs with their labels, in display order. */
export function surfaceTabs(
  surface: Surface
): { value: GeneratorTab; label: string }[] {
  return generatorTabs(surface).map((value) => ({
    value,
    label: tabLabel(surface, value),
  }))
}

// --- URL parameters -------------------------------------------------------

export type GeneratorParams = {
  /** `?model=`: a catalog id (renamed ids resolve later). */
  model?: string
  /** `?tab=create|edit|motion`. */
  tab?: GeneratorTab
  /** `?preset=`: an effect slug. */
  preset?: string
  /** `?animate=1`: an image handed over by Animate (sessionStorage). */
  animate: boolean
  /** `?recreate=<generation id>`: prefill from a generation (Community Recreate, Reuse). */
  recreate?: string
}

type RawParams = Readonly<Record<string, string | string[] | undefined>>

const MODEL_ID = /^[a-z0-9][a-z0-9._-]{0,79}$/i
const UUID_V4 =
  /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i
const SLUG = /^[a-z0-9]+(?:-[a-z0-9]+)*$/

function first(value: string | string[] | undefined): string | undefined {
  const raw = Array.isArray(value) ? value[0] : value
  const text = raw?.trim()
  return text ? text : undefined
}

/** Reads the generator's query parameters; anything malformed is dropped. */
export function parseGeneratorParams(params: RawParams): GeneratorParams {
  const model = first(params.model)
  const tab = first(params.tab)
  const preset = first(params.preset)
  const recreate = first(params.recreate)
  return {
    ...(model && MODEL_ID.test(model) ? { model } : {}),
    ...(tab && (GENERATOR_TABS as readonly string[]).includes(tab)
      ? { tab: tab as GeneratorTab }
      : {}),
    ...(preset && preset.length <= 80 && SLUG.test(preset) ? { preset } : {}),
    animate: first(params.animate) === "1",
    ...(recreate && UUID_V4.test(recreate)
      ? { recreate: recreate.toLowerCase() }
      : {}),
  }
}

/** A public entry of this surface for an id (renamed ids follow their target). */
export function surfaceEntry(
  surface: Surface,
  id: string | undefined
): ModelEntry | undefined {
  if (!id) return undefined
  const resolved = resolveModelId(id)?.model
  const entry = resolved
    ? MODELS.find((model) => model.id === resolved)
    : undefined
  return entry?.surface === surface ? entry : undefined
}

/** The tab an entry opens in: the requested one when it is in it, else its first. */
export function tabFor(
  entry: ModelEntry,
  requested?: GeneratorTab
): GeneratorTab {
  const tabs = entryTabs(entry)
  return requested && tabs.includes(requested) ? requested : tabs[0]!
}

/** The surface's default entry: its first Create model, else its first. */
export function defaultEntry(surface: Surface): ModelEntry | undefined {
  return modelsForSurface(surface, "create")[0] ?? modelsForSurface(surface)[0]
}

export type InitialSelection = {
  modelId: string
  tab: GeneratorTab
  /** Shown once when `?model=` named something this page can't open. */
  notice?: string
}

/**
 * The model and tab a page opens with: `?model=` (with `?tab=` when the
 * entry is in that tab), else the first model of `?tab=`, else the viewer's
 * remembered model for this surface, else the surface's default.
 */
export function initialSelection(
  surface: Surface,
  {
    model,
    tab,
    remembered,
  }: { model?: string; tab?: GeneratorTab; remembered?: string }
): InitialSelection | null {
  const requested = surfaceEntry(surface, model)
  if (requested) return { modelId: requested.id, tab: tabFor(requested, tab) }
  const notice = model
    ? "That model isn't available here, so the default is selected."
    : undefined
  if (tab) {
    const inTab = modelsForSurface(surface, tab)
    const kept = surfaceEntry(surface, remembered)
    const pick = kept && entryTabs(kept).includes(tab) ? kept : inTab[0]
    if (pick) return { modelId: pick.id, tab, ...(notice ? { notice } : {}) }
  }
  const fallback = surfaceEntry(surface, remembered) ?? defaultEntry(surface)
  if (!fallback) return null
  return {
    modelId: fallback.id,
    tab: tabFor(
      fallback,
      entryTabs(fallback).includes("create") ? "create" : undefined
    ),
    ...(notice ? { notice } : {}),
  }
}

/** The page URL for a selection (the address bar follows the panel). */
export function generatorUrl(
  surface: Surface,
  modelId: string,
  tab: GeneratorTab
): string {
  const entry = MODELS.find((model) => model.id === modelId)
  const tabPart =
    entry && entryTabs(entry)[0] !== tab
      ? `&tab=${encodeURIComponent(tab)}`
      : ""
  return `/${surface}?model=${encodeURIComponent(modelId)}${tabPart}`
}

// --- Sub-tabs and input modes ----------------------------------------------

/** The panel's sub-tabs (Frames / References / Extend Video): the tab's modes, when ≥2. */
export function subTabs(entry: ModelEntry, tab: GeneratorTab): MediaMode[] {
  const modes = tabModes(entry, tab)
  return modes.length > 1 ? modes : []
}

/**
 * The input mode the panel sends. With sub-tabs, the chosen one (else the
 * one the attachments imply, else the first); a single mode in the tab is
 * always used; an entry without modes routes on its attachments alone.
 */
export function panelInputMode(
  entry: ModelEntry,
  tab: GeneratorTab,
  chosen: string | undefined,
  media: readonly MediaItem[]
): string | undefined {
  const modes = tabModes(entry, tab)
  if (!modes.length) return undefined
  if (modes.length === 1) return modes[0]!.id
  if (chosen && modes.some((mode) => mode.id === chosen)) return chosen
  if (media.length) {
    const inferred = resolveInputMode(entry, [...media], { tab })
    if (inferred) return inferred
  }
  return modes[0]!.id
}

/** The mode that holds a role in this tab (Animate's start frame → Frames). */
export function modeForRole(
  entry: ModelEntry,
  tab: GeneratorTab,
  role: MediaRole
): string | undefined {
  return tabModes(entry, tab).find((mode) => (mode.roles[role] ?? 0) > 0)?.id
}

/** Slot roles the panel draws as tiles (frames, source clip, single clips). */
export function slotRoles(
  roles: Partial<Record<MediaRole, number>>
): MediaRole[] {
  return (["source", "start", "end", "video", "audio"] as const).filter(
    (role) =>
      (roles[role] ?? 0) > 0 &&
      (role === "start" ||
        role === "end" ||
        role === "source" ||
        roles[role] === 1)
  )
}

/** Reference kinds the drop zone takes (the rest of the roles), with their limits. */
export function referenceKinds(
  roles: Partial<Record<MediaRole, number>>
): { kind: MediaKind; role: MediaRole; max: number }[] {
  const slots = slotRoles(roles)
  return (
    [
      ["image", "reference"],
      ["video", "video"],
      ["audio", "audio"],
    ] as const
  ).flatMap(([kind, role]) =>
    (roles[role] ?? 0) > 0 && !slots.includes(role)
      ? [{ kind, role, max: roles[role]! }]
      : []
  )
}

/** "Image, Video or Audio" for the drop zone caption. */
export function kindsCaption(kinds: readonly MediaKind[]): string {
  const names = kinds.map((kind) => kind[0]!.toUpperCase() + kind.slice(1))
  if (names.length <= 1) return names.join("")
  return `${names.slice(0, -1).join(", ")} or ${names[names.length - 1]}`
}

/** "Up to 30 images, 10 videos and 10 audio clips". */
export function limitsCaption(
  kinds: readonly { kind: MediaKind; max: number }[]
): string {
  const parts = kinds.map(({ kind, max }) => {
    const noun =
      kind === "audio"
        ? max === 1
          ? "audio clip"
          : "audio clips"
        : `${kind}${max === 1 ? "" : "s"}`
    return `${max} ${noun}`
  })
  if (!parts.length) return ""
  const list =
    parts.length === 1
      ? parts[0]!
      : `${parts.slice(0, -1).join(", ")} and ${parts[parts.length - 1]}`
  return `Up to ${list}`
}

// --- Settings in the panel ---------------------------------------------------

type Scope = { workflow?: string; inputMode?: string }

const RESOLUTION_KEY = /resolution|quality|tier/i

/**
 * The settings row's inline pills: duration, aspect ratio and a
 * resolution-like select (resolution, quality or tier), in that order, when
 * the active workflow has them. Everything else lives behind More.
 */
export function inlineSettingKeys(entry: ModelEntry, scope: Scope): string[] {
  const fields = settingsFor(entry, scope).filter(
    ([, field]) =>
      !field.dependsOn && (field.type === "enum" || field.type === "range")
  )
  const find = (test: (key: string, field: SettingField) => boolean) =>
    fields.find(([key, field]) => test(key, field))?.[0]
  const duration = find((key) => key === "duration")
  const aspect = find(
    (key, field) => field.type === "enum" && /aspect|ratio/i.test(key)
  )
  const resolution = find(
    (key, field) => field.type === "enum" && RESOLUTION_KEY.test(key)
  )
  return [duration, aspect, resolution].filter(
    (key): key is string => key !== undefined
  )
}

/** Setting keys that toggle prompt enhancement (reused as the prompt card's switch). */
export const ENHANCE_KEYS = [
  "enhancePrompt",
  "promptExtend",
  "promptOptimizer",
] as const

/** The active workflow's prompt-enhance switch, if it has one. */
export function enhanceSettingKey(
  entry: ModelEntry,
  scope: Scope
): string | undefined {
  return settingsFor(entry, scope).find(
    ([key, field]) =>
      field.type === "boolean" &&
      (ENHANCE_KEYS as readonly string[]).includes(key)
  )?.[0]
}

/** The Multi-shot switch and its shot list, when the active workflow has them. */
export function multiShotKeys(
  entry: ModelEntry,
  scope: Scope
): { toggle?: string; shots?: string } {
  const fields = settingsFor(entry, scope)
  const toggle = fields.find(
    ([key, field]) => key === "multiShots" && field.type === "boolean"
  )?.[0]
  const shots = fields.find(([, field]) => field.type === "shots")?.[0]
  return {
    ...(toggle ? { toggle } : {}),
    ...(shots ? { shots } : {}),
  }
}

/** The documented prompt limit of the active workflow, if any. */
export function promptLimit(
  workflow: Workflow | undefined
): number | undefined {
  return workflow?.prompt?.maxLength
}

/** Example placeholder per surface and tab (our copy). */
export function promptPlaceholder(
  surface: Surface,
  tab: GeneratorTab,
  hasPrompt: boolean
): string {
  if (!hasPrompt) return "This model works from your media alone."
  if (surface === "image")
    return tab === "edit"
      ? "Describe the change, e.g. “swap the sky for a stormy sunset” or “make it a watercolour”."
      : "Describe the image, e.g. “a ceramic mug on a marble counter, soft morning light”."
  if (surface === "audio")
    return "Type the words to speak, or describe the sound or song, e.g. “a calm lo-fi beat with soft rain”."
  if (tab === "edit")
    return "Describe the change, e.g. “make it snow” or “turn day into night”."
  if (tab === "motion")
    return "Optional direction, e.g. “keep the camera steady”."
  return "Describe the shot, e.g. “a slow dolly through a neon-lit street at night, light rain”."
}

/** How a stored setting value reads in the lightbox. */
export function settingDisplay(
  field: SettingField | undefined,
  value: unknown
): string {
  if (value === undefined || value === null || value === NONE) return "Auto"
  if (!field) return String(value)
  switch (field.type) {
    case "enum": {
      const text = String(value)
      return field.labels?.[text] ?? text
    }
    case "boolean":
      return value === true || value === field.send?.[0] ? "On" : "Off"
    case "range":
      return `${String(value)}${field.unit ?? ""}`
    case "shots": {
      const shots = shotsOf(value)
      return `${shots.length} shot${shots.length === 1 ? "" : "s"} · ${shotsDuration(shots)} s`
    }
    case "palette":
      return paletteColors(value).join(", ")
    default:
      return String(value)
  }
}

/** Lightbox rows for a run's stored settings, labelled from the catalog. */
export function settingRows(
  modelId: string,
  settings: Readonly<Record<string, unknown>>
): { id: string; label: string; value: string }[] {
  let entry: ModelEntry | undefined
  try {
    entry = getModel(resolveModelId(modelId)?.model ?? modelId)
  } catch {
    entry = undefined
  }
  const fieldOf = (key: string): SettingField | undefined =>
    entry?.settings[key] ??
    entry?.workflows.find((w) => w.settings?.[key])?.settings?.[key]
  return Object.entries(settings)
    .filter(
      ([, value]) => value !== undefined && value !== null && value !== ""
    )
    .map(([key, value]) => {
      const field = fieldOf(key)
      return {
        id: `setting-${key}`,
        label: fieldLabel(key, field),
        value: settingDisplay(field, value),
      }
    })
}

// --- Generate ----------------------------------------------------------------

/** "1,250": the credit number on Generate, or null when the cost is unknown. */
export function costLabel(cost: number | null | undefined): string | null {
  if (cost === null || cost === undefined || !Number.isFinite(cost) || cost < 0)
    return null
  return cost.toLocaleString("en-US", { maximumFractionDigits: 2 })
}

/** The browser price as Generate needs it (lib/billing/use-pricing.ts). */
export type GeneratePrice = {
  status: "loading" | "ready" | "unavailable"
  credits: number | null
  /** Admins generate free (decision 13.28). */
  waived: boolean
  /** A video length is still loading: the price is a lower bound. */
  estimated: boolean
  /** A token reserve: the price is an upper bound ("up to N", decision 13.36). */
  upTo?: boolean
}

/**
 * Generate's price text: "60", "from 96" (after the ✦), "Free (admin)"
 * (no ✦), or null while the rules load or when there is no price.
 */
export function priceText(price: GeneratePrice): string | null {
  if (price.status !== "ready") return null
  if (price.waived) return "Free (admin)"
  const credits = costLabel(price.credits)
  if (credits === null) return null
  if (price.estimated) return `from ${credits}`
  return price.upTo ? `up to ${credits}` : credits
}

/**
 * The cost the browser showed, sent as `expectedCost` so the server never
 * charges more (PRICE_CHANGED). Omitted while it is a lower bound ("from"),
 * for admins (nothing is charged) and when there is no price.
 */
export function expectedCostOf(price: GeneratePrice): number | undefined {
  return price.status === "ready" &&
    !price.waived &&
    !price.estimated &&
    price.credits !== null
    ? price.credits
    : undefined
}

export type GenerateButton = {
  label: "Generate" | "Cancel" | "Cancelling…"
  /** The cost after the ✦, or null (unknown, or not a Generate press). */
  cost: string | null
  /** The cost is the admin waiver ("Free (admin)"): no ✦ before it. */
  free?: boolean
  action: "generate" | "cancel" | "none"
  /** Pressing does nothing; `reason` says why (title + description). */
  disabled: boolean
  reason?: string
}

/**
 * The CTA: Cancel while a run of this surface is in flight (Cancelling…
 * while that is being sent), else Generate with its cost, disabled with a
 * reason when the inputs are invalid, the configuration has no price
 * (`price.status` "unavailable") or a submit is being sent. The cost is
 * hidden while Generate is disabled (decision 6.10). `price` (the browser
 * price) takes precedence over the plain `cost` number.
 */
export function generateButton({
  running,
  canceling,
  submitting,
  invalidReason,
  cost,
  price,
}: {
  running: boolean
  canceling: boolean
  submitting: boolean
  invalidReason?: string | null
  cost?: number | null
  price?: GeneratePrice | null
}): GenerateButton {
  if (canceling)
    return { label: "Cancelling…", cost: null, action: "none", disabled: true }
  if (running)
    return { label: "Cancel", cost: null, action: "cancel", disabled: false }
  if (submitting)
    return {
      label: "Generate",
      cost: null,
      action: "none",
      disabled: true,
      reason: "Sending your generation…",
    }
  if (price?.status === "unavailable")
    return {
      label: "Generate",
      cost: null,
      action: "none",
      disabled: true,
      reason: BILLING_MESSAGES.priceUnavailable,
    }
  if (invalidReason)
    return {
      label: "Generate",
      cost: null,
      action: "none",
      disabled: true,
      reason: invalidReason,
    }
  return {
    label: "Generate",
    cost: price ? priceText(price) : costLabel(cost),
    ...(price?.waived && price.status === "ready" ? { free: true } : {}),
    action: "generate",
    disabled: false,
  }
}

/**
 * The server's "not enough credits" refusal, by its message: a fallback for
 * callers without the action's code. The generator checks the code
 * (`useRuns().lastErrorCode === "INSUFFICIENT_CREDITS"`).
 */
export function isInsufficientCredits(
  message: string | null | undefined
): boolean {
  return (
    !!message &&
    (message === GENERATION_MESSAGES.insufficient ||
      /not enough credits|insufficient credits/i.test(message))
  )
}

/** "0:07", "1:02:03": elapsed time since `since` (ms epoch). */
export function formatElapsed(ms: number): string {
  const total = Math.max(0, Math.floor(ms / 1000))
  const hours = Math.floor(total / 3600)
  const minutes = Math.floor((total % 3600) / 60)
  const seconds = total % 60
  const ss = String(seconds).padStart(2, "0")
  return hours > 0
    ? `${hours}:${String(minutes).padStart(2, "0")}:${ss}`
    : `${minutes}:${ss}`
}

// --- Hover rail ---------------------------------------------------------------

export type RailActionId =
  | "download"
  | "reuse"
  | "animate"
  | "publish"
  | "unpublish"
  | "project"
  | "delete"

export type RailTile = {
  status: "ready" | "generating" | "failed"
  kind: MediaKind
  isPublic?: boolean
}

export type RailCapabilities = {
  /** Publish / Unpublish (lib/community/actions). */
  publish: boolean
  /** Add to project (lib/library/actions). */
  projects: boolean
  /** Animate (an image to the video generator). */
  animate: boolean
}

/**
 * The hover rail per tile state (brief §9; ≤3 visible, the rest behind ⋯):
 * nothing while generating; Reuse and Delete on a failed, blocked or
 * canceled run (never publishable); Download, Reuse, Animate (images),
 * Publish/Unpublish (images and videos), Add to project and Delete when
 * ready. No Upscale: the API has none.
 */
export function railActionIds(
  tile: RailTile,
  caps: RailCapabilities
): RailActionId[] {
  if (tile.status === "generating") return []
  if (tile.status === "failed") return ["reuse", "delete"]
  const ids: RailActionId[] = ["download", "reuse"]
  if (tile.kind === "image" && caps.animate) ids.push("animate")
  if (caps.publish && tile.kind !== "audio")
    ids.push(tile.isPublic ? "unpublish" : "publish")
  if (caps.projects) ids.push("project")
  ids.push("delete")
  return ids
}

// --- Reuse, presets and Animate ----------------------------------------------

export type PanelFill = {
  modelId: string
  tab: GeneratorTab
  prompt: string
  settings: Record<string, SettingValue>
  media: MediaItem[]
  /** The sub-tab the media belongs to, when the entry has sub-tabs. */
  mode?: string
}

export type StoredInput = { role: MediaRole; kind?: MediaKind; url: string }

/**
 * What Reuse prompt & settings puts in the panel: the run's model (renamed
 * ids follow their target), prompt, settings and inputs, or an error when
 * the model is gone or belongs to another surface.
 */
export function reuseFill(
  surface: Surface,
  run: {
    modelId: string
    prompt: string
    settings: Readonly<Record<string, unknown>>
    inputs?: readonly StoredInput[]
  }
): PanelFill | { error: string } {
  const resolved = resolveModelId(run.modelId)
  const entry = resolved
    ? MODELS.find((model) => model.id === resolved.model)
    : undefined
  if (!entry || entry.surface !== surface)
    return { error: "This run's model is no longer available here." }
  const settings: Record<string, SettingValue> = { ...resolved?.settings }
  for (const [key, value] of Object.entries(run.settings))
    if (
      typeof value === "string" ||
      typeof value === "number" ||
      typeof value === "boolean"
    )
      settings[key] = value
  const roles = resolved?.roles ?? {}
  const media: MediaItem[] = (run.inputs ?? []).map((input, index) => {
    const role = roles[input.role] ?? input.role
    return {
      id: `reuse-${index}-${input.url}`,
      url: input.url,
      role,
      kind: input.kind ?? ROLE_KIND[role],
    }
  })
  const tab = media.some((item) => item.role === "source")
    ? tabFor(entry, entryTabs(entry).includes("edit") ? "edit" : undefined)
    : tabFor(entry)
  const mode = resolved?.inputMode ?? inferInputMode(entry, media)
  return {
    modelId: entry.id,
    tab,
    prompt: run.prompt,
    settings,
    media,
    ...(mode ? { mode } : {}),
  }
}

/** An effect as the page passes it (lib/presets PresetView). */
export type PresetSeed = {
  slug: string
  title: string
  surface: Surface
  modelId: string
  tab: GeneratorTab
  inputMode?: string
  promptTemplate: string
  subjectHint?: string
  settings: Readonly<Record<string, SettingValue>>
  /** The media the effect asks for, shown as slot names and hints. */
  inputs?: readonly PresetInputHint[]
}

export type PresetInputHint = {
  role: MediaRole
  kind: MediaKind
  label: string
  required: boolean
  hint?: string
}

/** A generation to recreate (lib/community/read.ts getRecreateSource). */
export type RecreateSeed = {
  generationId: string
  surface: Surface
  modelId: string
  settings: Readonly<Record<string, SettingValue>>
  prompt: string
  presetId?: string
  inputMode?: string
  /** Only for the viewer's own generation. */
  media: readonly StoredInput[]
}

/** What `?preset=` applies, or why it is ignored. */
export function presetFill(
  surface: Surface,
  preset: PresetSeed | null | undefined
):
  | {
      modelId: string
      tab: GeneratorTab
      mode?: string
      settings: Record<string, SettingValue>
    }
  | { error: string } {
  if (!preset)
    return { error: "That effect isn't available, so it wasn't applied." }
  const entry = surfaceEntry(surface, preset.modelId)
  if (preset.surface !== surface || !entry)
    return { error: "That effect isn't available here, so it wasn't applied." }
  const tab = tabFor(entry, preset.tab)
  const mode =
    preset.inputMode &&
    tabModes(entry, tab).some((m) => m.id === preset.inputMode)
      ? preset.inputMode
      : undefined
  return {
    modelId: entry.id,
    tab,
    ...(mode ? { mode } : {}),
    settings: { ...preset.settings },
  }
}

/** Animate (an image → the video generator as its start frame), via sessionStorage. */
export const ANIMATE_STORAGE_KEY = "artifix.animate.v1"
const ANIMATE_TTL_MS = 10 * 60 * 1000

export type AnimateHandoff = { url: string; prompt: string; at: number }

export function encodeAnimate(handoff: AnimateHandoff): string {
  return JSON.stringify(handoff)
}

/** The stored hand-off, or null when missing, malformed or older than 10 minutes. */
export function parseAnimate(
  raw: string | null | undefined,
  now: number
): AnimateHandoff | null {
  if (!raw) return null
  try {
    const value = JSON.parse(raw) as Partial<AnimateHandoff>
    if (
      typeof value.url !== "string" ||
      !/^https?:\/\//.test(value.url) ||
      typeof value.at !== "number" ||
      now - value.at > ANIMATE_TTL_MS ||
      value.at > now + 60_000
    )
      return null
    return {
      url: value.url,
      prompt: typeof value.prompt === "string" ? value.prompt : "",
      at: value.at,
    }
  } catch {
    return null
  }
}

/**
 * The video model Animate opens: the viewer's current Create model when it
 * takes a start frame, else the first Create model that does.
 */
export function animateTarget(current?: string): {
  modelId: string
  mode?: string
} | null {
  const accepts = (entry: ModelEntry) =>
    entryTabs(entry).includes("create") && tabModes(entry, "create").length > 0
      ? tabModes(entry, "create").some((mode) => (mode.roles.start ?? 0) > 0)
      : (entry.roles.start ?? 0) > 0
  const kept = surfaceEntry("video", current)
  const entry =
    kept && accepts(kept)
      ? kept
      : modelsForSurface("video", "create").find(accepts)
  if (!entry) return null
  const mode = modeForRole(entry, "create", "start")
  return { modelId: entry.id, ...(mode ? { mode } : {}) }
}

// --- Opening state ----------------------------------------------------------------

export type OpeningState = {
  modelId: string
  tab: GeneratorTab
  /** Sub-tab per model (an effect's mode, Animate's Frames). */
  modes: Record<string, string>
  /** The active effect (`?preset=`). */
  effect: PresetSeed | null
  /** Settings to store for the model (the effect's). */
  settings: Record<string, SettingValue> | null
  media: MediaItem[]
  prompt: string
  /**
   * The effect slug of the run being recreated (kept for submit, so the
   * run can record its effect once submit takes it).
   */
  sourcePreset: string | null
  notice: string | null
}

/**
 * The panel a page opens with, from its parameters: `?model=` / `?tab=`
 * (else the remembered model), then `?preset=` (an effect's model, tab,
 * mode and settings; an unknown or inactive one is ignored with a notice),
 * then `?recreate=` (a generation's model, prompt, settings and, for the
 * viewer's own, its inputs; ignored with a notice when unavailable), then
 * `?animate=1` (the handed-over image as the start frame of a video
 * model that takes one). Null when the surface has no models.
 */
export function openingState(
  surface: Surface,
  {
    model,
    tab,
    remembered,
    presetSlug,
    preset,
    recreate,
    animate,
  }: {
    model?: string
    tab?: GeneratorTab
    remembered?: string
    presetSlug?: string
    preset?: PresetSeed | null
    /** Undefined when not requested; null when requested but unavailable. */
    recreate?: RecreateSeed | null
    /** Undefined when not requested; null when requested but missing or expired. */
    animate?: AnimateHandoff | null
  }
): OpeningState | null {
  const base = initialSelection(surface, { model, tab, remembered })
  if (!base) return null
  const state: OpeningState = {
    modelId: base.modelId,
    tab: base.tab,
    modes: {},
    effect: null,
    settings: null,
    media: [],
    prompt: "",
    sourcePreset: null,
    notice: base.notice ?? null,
  }
  if (presetSlug) {
    const fill = presetFill(
      surface,
      preset?.slug === presetSlug ? preset : null
    )
    if ("error" in fill) state.notice = fill.error
    else {
      state.modelId = fill.modelId
      state.tab = fill.tab
      if (fill.mode) state.modes[fill.modelId] = fill.mode
      state.effect = preset ?? null
      state.settings = Object.keys(fill.settings).length ? fill.settings : null
    }
  }
  if (recreate !== undefined) {
    const fill =
      recreate && recreate.surface === surface
        ? reuseFill(surface, {
            modelId: recreate.modelId,
            prompt: recreate.prompt,
            settings: recreate.settings,
            inputs: recreate.media,
          })
        : null
    if (!fill || "error" in fill) {
      state.notice = "That generation can't be recreated here."
    } else {
      state.modelId = fill.modelId
      state.tab = fill.tab
      const mode = recreate?.inputMode ?? fill.mode
      if (mode) state.modes[fill.modelId] = mode
      state.effect = null
      state.settings = fill.settings
      state.media = fill.media
      state.prompt = fill.prompt
      state.sourcePreset = recreate?.presetId ?? null
      state.notice = "Prompt and settings are filled in from that generation."
    }
  }
  if (animate !== undefined && surface === "video") {
    const target = animate
      ? animateTarget(surfaceEntry(surface, model)?.id ?? remembered)
      : null
    if (!animate || !target) {
      state.notice = "Open Animate from an image again to use it here."
    } else {
      state.modelId = target.modelId
      state.tab = "create"
      if (target.mode) state.modes[target.modelId] = target.mode
      state.effect = null
      state.settings = null
      state.media = [
        {
          id: `animate-${animate.at}`,
          url: animate.url,
          role: "start",
          kind: "image",
          name: "Animate",
        },
      ]
      state.notice = "Your image is the start frame. Describe the motion."
    }
  }
  return state
}

// --- Sign-in resume ---------------------------------------------------------------

/** The panel state kept across sign-in (decision 6.7). */
export type PanelSnapshot = {
  prompt: string
  modelId: string
  settings: Record<string, unknown>
  media: MediaItem[]
  tab?: GeneratorTab
  /** The chosen sub-tab (input mode). */
  mode?: string
  /** An applied effect's slug (re-applied from the page after sign-in). */
  preset?: string
}

/** The control a gated click came from, re-opened after sign-in. */
export type GateTrigger = { label: string }

export type ResumeState = { panel: PanelSnapshot; trigger?: GateTrigger }

const MEDIA_ROLE_SET: ReadonlySet<string> = new Set([
  "source",
  "start",
  "end",
  "reference",
  "video",
  "audio",
])

function isMediaItem(value: unknown): value is MediaItem {
  if (!value || typeof value !== "object") return false
  const item = value as Partial<MediaItem>
  return (
    typeof item.id === "string" &&
    typeof item.url === "string" &&
    /^https?:\/\//.test(item.url) &&
    typeof item.role === "string" &&
    MEDIA_ROLE_SET.has(item.role) &&
    (item.kind === undefined || ["image", "video", "audio"].includes(item.kind))
  )
}

/** The saved panel state (from localStorage, so untrusted), or null when it does not parse. */
export function parseResumeState(state: unknown): ResumeState | null {
  if (!state || typeof state !== "object") return null
  const { panel, trigger } = state as { panel?: unknown; trigger?: unknown }
  if (!panel || typeof panel !== "object") return null
  const raw = panel as Record<string, unknown>
  const label =
    trigger && typeof trigger === "object"
      ? (trigger as { label?: unknown }).label
      : undefined
  return {
    panel: {
      prompt: typeof raw.prompt === "string" ? raw.prompt.slice(0, 20000) : "",
      modelId: typeof raw.modelId === "string" ? raw.modelId : "",
      settings:
        raw.settings &&
        typeof raw.settings === "object" &&
        !Array.isArray(raw.settings)
          ? (raw.settings as Record<string, unknown>)
          : {},
      media: Array.isArray(raw.media) ? raw.media.filter(isMediaItem) : [],
      ...((GENERATOR_TABS as readonly unknown[]).includes(raw.tab)
        ? { tab: raw.tab as GeneratorTab }
        : {}),
      ...(typeof raw.mode === "string" ? { mode: raw.mode } : {}),
      ...(typeof raw.preset === "string" && SLUG.test(raw.preset)
        ? { preset: raw.preset }
        : {}),
    },
    ...(typeof label === "string" && label.length <= 120
      ? { trigger: { label } }
      : {}),
  }
}

// --- Model picker -------------------------------------------------------------

/**
 * Picker group headings. Third-party models group under their maker; the
 * in-house models group as "Studio" (brief §1d: the provider name never
 * shows).
 */
const GROUP_LABEL: Readonly<Record<string, string>> = {
  Higgsfield: "Studio",
  ByteDance: "Seedance",
  xAI: "Grok",
}

export function pickerGroup(entry: ModelEntry): string {
  return GROUP_LABEL[entry.provider] ?? entry.provider
}

/** Entries matching every word of the query (name, aliases, copy, family, badges). */
export function filterModels(
  models: readonly ModelEntry[],
  query: string
): ModelEntry[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean)
  if (!words.length) return [...models]
  return models.filter((entry) => {
    const haystack = [
      entry.label,
      ...(entry.aliases ?? []),
      entry.description,
      entry.bestFor,
      entry.family,
      entry.category,
      pickerGroup(entry),
      ...(entry.badges ?? []),
    ]
      .join(" ")
      .toLowerCase()
    return words.every((word) => haystack.includes(word))
  })
}

/** Entries grouped by `pickerGroup`, groups in order of their first entry. */
export function groupModels(
  models: readonly ModelEntry[]
): { label: string; models: ModelEntry[] }[] {
  const groups = new Map<string, ModelEntry[]>()
  for (const entry of models) {
    const label = pickerGroup(entry)
    groups.set(label, [...(groups.get(label) ?? []), entry])
  }
  return [...groups].map(([label, entries]) => ({ label, models: entries }))
}
