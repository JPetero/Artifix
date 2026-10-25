import { MODELS as INSTALLED } from "./models.generated"
import { isCatalogEntry, parseSettings } from "./parse-settings"
import type { GeneratorTab, MediaRole, ModelEntry, Surface } from "./types"

/**
 * Template-only entries (decisions 4.3, 13.11): their REST paths appear only in
 * the template's model files, with no docs or console page. They stay out of
 * the picker, and getModel refuses them, so the server never submits them,
 * until Phase 4 confirms each path with `POST /estimate` and a schema source.
 * The files stay installed as evidence (docs/model-catalog.md §6.1). An entry
 * whose `status` is "template-only" is hidden the same way.
 */
export const UNVERIFIED_MODEL_IDS: ReadonlySet<string> = new Set([
  "seedance-2-fast",
  "seedance-2-mini",
  "flux-2",
  "flux-3",
  "dop",
])

function isPublic(entry: ModelEntry): boolean {
  return !UNVERIFIED_MODEL_IDS.has(entry.id) && entry.status !== "template-only"
}

/** The models users can pick and submit. */
export const MODELS: readonly ModelEntry[] = INSTALLED.filter(isPublic)

/** Throws for unknown and hidden (Template-only, unverified) ids. */
export function getModel(id: string): ModelEntry {
  const model = MODELS.find((entry) => entry.id === id)
  if (!model) throw new Error(`Unknown model: ${id}`)
  return model
}

/** First video model, else the first model; undefined when no model files are installed. */
export function defaultModel(): ModelEntry | undefined {
  return MODELS.find((entry) => entry.surface === "video") ?? MODELS[0]
}

/** Generator tabs an entry appears in. Unconverted template entries show under Create. */
export function entryTabs(entry: ModelEntry): readonly GeneratorTab[] {
  return entry.tabs ?? ["create"]
}

/** The picker list for a surface, optionally one generator tab, in picker order. */
export function modelsForSurface(
  surface: Surface,
  tab?: GeneratorTab
): ModelEntry[] {
  return MODELS.filter(
    (entry) =>
      entry.surface === surface &&
      (tab === undefined || entryTabs(entry).includes(tab))
  )
}

/** Generator tabs in display order (decisions 13.7). */
const TAB_ORDER: readonly GeneratorTab[] = ["create", "edit", "motion"]

/** The tabs a surface's picker has, in display order (only tabs with entries). */
export function generatorTabs(surface: Surface): GeneratorTab[] {
  const models = modelsForSurface(surface)
  return TAB_ORDER.filter((tab) =>
    models.some((entry) => entryTabs(entry).includes(tab))
  )
}

/**
 * Template and pre-Phase-4 ids folded into another entry. Saved runs, the
 * last-model preference and Recreate map through this so they keep
 * resolving: `settings` and `inputMode` restore the tier or mode the old id
 * stood for, and `roles` renames media roles the new entry calls otherwise.
 */
export type RenamedModel = {
  model: string
  settings?: Readonly<Record<string, string>>
  inputMode?: string
  roles?: Readonly<Partial<Record<MediaRole, MediaRole>>>
}

export const RENAMED_MODEL_IDS: Readonly<Record<string, RenamedModel>> = {
  "seedance-2.5-extend": { model: "seedance-2.5", inputMode: "extend" },
  "kling-3-std": { model: "kling-3", settings: { tier: "std" } },
  "kling-3-pro": { model: "kling-3", settings: { tier: "pro" } },
  "kling-3-4k": { model: "kling-3", settings: { tier: "4k" } },
  "kling-3-motion-std": {
    model: "kling-3-motion-control",
    settings: { tier: "std" },
    roles: { video: "source" },
  },
  "kling-3-motion-pro": {
    model: "kling-3-motion-control",
    settings: { tier: "pro" },
    roles: { video: "source" },
  },
  "kling-o1": { model: "kling-omni" },
}

/**
 * The current entry for a model id: the id itself when it is installed and
 * public, else its renamed target, else undefined (unknown or hidden).
 */
export function resolveModelId(id: string): RenamedModel | undefined {
  if (MODELS.some((entry) => entry.id === id)) return { model: id }
  const renamed = RENAMED_MODEL_IDS[id]
  return renamed && MODELS.some((entry) => entry.id === renamed.model)
    ? renamed
    : undefined
}

export type {
  Badge,
  CatalogEntry,
  ColorField,
  EnumField,
  PaletteField,
  RangeField,
  ShotsField,
  Category,
  GenerationPlane,
  GeneratorTab,
  MediaItem,
  MediaKind,
  MediaMode,
  MediaRole,
  ModelEntry,
  ModelSource,
  ModelStatus,
  PlatformRequest,
  SettingField,
  SettingValue,
  Surface,
  Workflow,
} from "./types"
export { NONE } from "./types"
export { isCatalogEntry, parseSettings }
