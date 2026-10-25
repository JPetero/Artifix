/**
 * # Model catalog contract (Phase 4)
 *
 * One file per model family in `generation/catalog/models/`, default-exporting
 * a `ModelEntry` or a `ModelEntry[]` built with `defineModel()` from
 * `../defaults`. `pnpm models` regenerates the barrel. The worked example is
 * `models/seedance-2.5.ts`; copy its shape.
 *
 * ## Ground truth
 * Every path, field, enum value, range, default and limit comes from
 * `docs/higgsfield-model-schemas.json` (docs, status "live") or
 * `docs/console-model-schemas.json` (public console pages, status "console").
 * Where a record's usage notes are stricter than its schema (Seedance edit's
 * 9 extra videos), follow the notes and say so in a comment. Never invent a
 * path, field or value. `sources` lists every docs/console URL the entry's
 * workflows come from (the harness checks this).
 *
 * ## Shape
 * - **Entry** = one picker row (`label`, `description`, `bestFor`, `provider`,
 *   `badges`, `category`, `icon`, `order`) shown in the `tabs` it belongs to.
 * - **Workflows** = the REST endpoints behind the entry. Each declares its
 *   `path`, the media `roles` it takes (`media: { start: { field:
 *   "image_url", max: 1, single: true } }`), `requiredRoles` /
 *   `requireAnyOf` / `maxTotal`, its `prompt` rule, and `params`: the setting
 *   keys it sends, mapped to API field names. Nothing else is ever sent.
 * - **Routing**: the active workflow is the first one, in declaration order,
 *   that belongs to the plane's input mode, matches its `when` settings (tier
 *   or version selects) and accepts every attached role with its required
 *   roles present. Put the more specific workflow first (image-to-video before
 *   text-to-video).
 * - **mediaModes** are the panel's sub-tabs (Frames / References / Extend).
 *   Declare only `id`, `label` (and `tab` when an entry spans tabs);
 *   `defineModel` derives each mode's roles, the entry's `roles`,
 *   `requiredRoles` and `requirePrompt` from the workflows, so the template's
 *   consumers keep working.
 * - **Settings** are UI controls keyed in camelCase. A setting exists only in
 *   the workflows that send it (`params`), that select on it (`when`), that
 *   read it in a custom `body` (`uses`), or that `appliesTo` names (workflow or
 *   mode ids). Outside those it is hidden and never sent (rule 1). A workflow
 *   can override a field's definition (`settings`) when its range or default
 *   differs; values are clamped on mode change in the UI and validated
 *   strictly on the server.
 *
 * ## Setting kinds (model-catalog §4.1 rules 2–6)
 * - `enum`: string values. `integer: true` sends them as JSON numbers (Soul
 *   `batch_size`, Kling `duration`). One value = hidden and always sent.
 *   `noDefault: true` with `default: NONE` = omitted until picked, with an
 *   "Auto" (or `noneLabel`) first option.
 * - `range`: `min`/`max`/`step`; integer unless `step` or `min` is
 *   fractional (or `integer` says otherwise). `noDefault` = omitted until set.
 * - `boolean`: a Switch; `send: ["on", "off"]` sends documented strings.
 * - `text`: Textarea with a counter (`maxLength`); omitted when blank.
 * - `seed`: number input + randomize; omitted when empty, never `null`;
 *   `omitZero` where 0 means random (Wan 3.0).
 * - `lookup`: an id from a documented list endpoint (`source`), rendered only
 *   when the page supplies options; omitted when empty.
 * - `shots`: a list of `{ prompt, duration }` shots (Kling multi-shot), held
 *   as a JSON string and sent as an array of objects (`structured.ts`).
 * - `palette` / `color`: hex colours held as `"#rrggbb[,#rrggbb…]"` and sent
 *   as the documented `{ rgb: [R, G, B] }` objects (Recraft).
 *
 * `dependsOn` makes a setting exist only while another one has a value (the
 * shot list needs Multi-shot on): otherwise it is hidden, never required and
 * never sent.
 *
 * ## Prompt and media rules
 * `prompt: { required, minLength?, maxLength?, field? }`, or `null` when the
 * endpoint has no prompt. Optional prompts are omitted when blank. Empty media
 * arrays are omitted; an end frame needs its start frame (`requiredRoles`);
 * frames and reference arrays never share a workflow.
 *
 * ## Tests
 * Each family adds `tests/catalog-<family>.test.mjs` that calls
 * `checkEntry(entry)` and runs every `samplePlanes(entry)` plane through
 * `assertValidRequest(entry, plane)` (tests/catalog-harness.mjs): ajv against
 * the endpoint's complete schema, no undeclared fields, required media and
 * prompt rules.
 *
 * ## Status
 * `live` (docs), `console` (console-documented, decisions 13.10) or
 * `template-only` (hidden until verified, decisions 13.11). Template-only and
 * `UNVERIFIED_MODEL_IDS` entries never reach the picker or the server.
 */

import type { PlatformId } from "./platforms"

export type { PlatformId } from "./platforms"

export type Surface = "image" | "video" | "audio"
export type MediaKind = "image" | "video" | "audio"
export type MediaRole =
  "start" | "end" | "reference" | "video" | "audio" | "source"

/** Generator tabs (brief §9): Image uses create/edit, Video create/edit/motion. */
export type GeneratorTab = "create" | "edit" | "motion"
export type ModelStatus = "live" | "console" | "template-only"
export type Badge = "NEW" | "TOP" | "FAST" | "4K" | "AUDIO"
export type Category =
  | "GENERAL"
  | "CINEMATIC"
  | "FAST"
  | "EDIT"
  | "MOTION"
  | "DESIGN"
  | "PORTRAIT"
  | "MARKETING"
  | "CHARACTER"

/** Where an entry's paths and schemas come from (one per docs page or console record). */
export type ModelSource = { kind: "docs" | "console" | "template"; url: string }

export type MediaItem = {
  id: string
  url: string
  role: MediaRole
  kind?: MediaKind
  name?: string
}

export type MediaMode = {
  id: string
  label: string
  roles: Partial<Record<MediaRole, number>>
  requireAny?: boolean
  /** Generator tab this mode belongs to, when the entry spans tabs. */
  tab?: GeneratorTab
}

/** Value an optional enum holds while unset ("Auto" / "None"); never sent. */
export const NONE = ""

type FieldBase = {
  /** UI label; defaults to the key in sentence case. */
  label?: string
  description?: string
  /** Workflow or mode ids where the setting exists; derived from `params` when omitted. */
  appliesTo?: readonly string[]
  /** The value must be present (text, seed, lookup, optional enums). */
  required?: boolean
  /** Never rendered; sent at its default (single-value enums hide themselves). */
  hidden?: boolean
  /** Rendered under Advanced. */
  advanced?: boolean
  /**
   * The setting exists only while setting `key` parses to `value` (Kling's
   * shot list while Multi-shot is on). Otherwise it is hidden, not required
   * and never sent.
   */
  dependsOn?: { readonly key: string; readonly value: SettingValue }
}

export type EnumField = FieldBase & {
  type: "enum"
  values: readonly string[]
  /** A documented value, or `NONE` together with `noDefault`. */
  default: string
  /** Display labels per value (tier selects: "std" → "Standard"). */
  labels?: Readonly<Record<string, string>>
  /** Values are integers in the API: parsed and sent as JSON numbers. */
  integer?: boolean
  /** No documented default: omitted until the user picks a value. */
  noDefault?: boolean
  /** Label of the unset option; "Auto" when omitted. */
  noneLabel?: string
}

export type RangeField = FieldBase & {
  type: "range"
  min: number
  max: number
  default: number
  step?: number
  /** Whole numbers only. Derived from `step`/`min` when omitted. */
  integer?: boolean
  /** Omitted until the user sets it; `default` is the slider's start. */
  noDefault?: boolean
  unit?: string
}

export type BooleanField = FieldBase & {
  type: "boolean"
  default: boolean
  /** Sent as documented strings instead of a boolean: [when on, when off]. */
  send?: readonly [string, string]
}

export type TextField = FieldBase & {
  type: "text"
  default?: string
  minLength?: number
  maxLength?: number
  placeholder?: string
}

export type SeedField = FieldBase & {
  type: "seed"
  min: number
  max: number
  /** 0 means random for this endpoint, so it is omitted. */
  omitZero?: boolean
}

export type LookupField = FieldBase & {
  type: "lookup"
  /** Lookup list id the page fills (decision 3.14), e.g. "soul-styles-v2". */
  source: string
  format?: "uuid"
}

/**
 * A shot list (Kling multi-shot `multi_prompt`): 1–`maxShots` shots, each a
 * prompt of at most `promptMaxLength` characters and a whole-second duration.
 * Held as a JSON string (`structured.ts`), sent as `[{ prompt, duration }]`.
 */
export type ShotsField = FieldBase & {
  type: "shots"
  minShots: number
  maxShots: number
  promptMaxLength: number
  minDuration: number
  maxDuration: number
}

/** RGB colours held as `"#rrggbb,…"`, sent as `[{ rgb: [R, G, B] }]`. */
export type PaletteField = FieldBase & {
  type: "palette"
  /** Our UI cap; the schema sets none. */
  maxColors: number
}

/** One RGB colour held as `"#rrggbb"`, sent as `{ rgb: [R, G, B] }`. */
export type ColorField = FieldBase & { type: "color" }

export type SettingField =
  | EnumField
  | RangeField
  | BooleanField
  | TextField
  | SeedField
  | LookupField
  | ShotsField
  | PaletteField
  | ColorField

export type SettingValue = string | number | boolean

/** Platform request: model path (appended to HF_API_BASE_URL) and JSON body. */
export type PlatformRequest = { path: string; body: Record<string, unknown> }

/** One media role of a workflow: the API field and its documented count. */
export type MediaFieldSpec = {
  field: string
  max: number
  /** A single URL string instead of an array (implies max 1). */
  single?: boolean
  /** Accepted file extensions, lowercase, without the dot (checked when the URL has one). */
  formats?: readonly string[]
}

export type PromptRule = {
  required: boolean
  minLength?: number
  maxLength?: number
  /** API field; "prompt" when omitted (Ads Studio's brief is still `prompt`). */
  field?: string
}

/** What a workflow's custom `body` or `validate` receives. */
export type BodyContext = {
  entry: CatalogEntry
  workflow: Workflow
  plane: GenerationPlane
  /** Trimmed prompt text ("" when blank). */
  prompt: string
  /** Parsed settings that apply to this workflow; omitted ones are absent. */
  settings: Readonly<Record<string, SettingValue>>
  /** Attached URLs for a role, in order. */
  urls: (role: MediaRole) => string[]
  /** The generic body: prompt, `params`, `fixed` and media fields. */
  body: Record<string, unknown>
}

export type Workflow = {
  /** Unique within the entry, e.g. "image-to-video". */
  id: string
  /** REST endpoint id from the docs or console record. */
  path: string
  label?: string
  /** The mediaModes id this workflow belongs to (required when the entry has modes). */
  mode?: string
  /** Setting values that select this workflow (tier and version selects, never sent). */
  when?: Readonly<Record<string, string>>
  media: Partial<Record<MediaRole, MediaFieldSpec>>
  requiredRoles?: readonly MediaRole[]
  /** At least one of these roles must be attached. */
  requireAnyOf?: readonly MediaRole[]
  /** Documented cap across every attached item, source included. */
  maxTotal?: number
  /** `null`: the endpoint has no prompt field. */
  prompt: PromptRule | null
  /** Setting key → API field. The only settings that are sent. */
  params: Readonly<Record<string, string>>
  /** Per-workflow field definitions that replace the entry's (ranges, defaults). */
  settings?: Readonly<Record<string, SettingField>>
  /** Documented constant values always sent. */
  fixed?: Readonly<Record<string, SettingValue>>
  /** Setting keys a custom `body` reads besides `params`. */
  uses?: readonly string[]
  /** Cross-field rules; throw an Error with a user-facing message. */
  validate?: (ctx: BodyContext) => void
  /** Custom body; receives the generic one in `ctx.body`. */
  body?: (ctx: BodyContext) => Record<string, unknown>
}

type EntryCore = {
  id: string
  surface: Surface
  label: string
  /** Per-role caps across the entry; derived from workflows by `defineModel`. */
  roles: Partial<Record<MediaRole, number>>
  mediaModes?: MediaMode[]
  /** Roles every workflow requires; derived by `defineModel`. */
  requiredRoles?: MediaRole[]
  /** True when every workflow requires a prompt; derived by `defineModel`. */
  requirePrompt?: boolean
  settings: Record<string, SettingField>
  /** Custom mapper; `defineModel` sets it to the workflow pipeline. */
  toPlatform?: (plane: GenerationPlane) => PlatformRequest
  /** Brand file name in /public/model-icons (without .svg). */
  icon?: string
  /** Picker order, lower first. Unset sorts last. */
  order?: number
}

/** An entry that follows the Phase 4 contract. */
export type CatalogEntry = EntryCore & {
  status: ModelStatus
  /**
   * The API that serves it (decision 13.33): Higgsfield when unset, else a
   * direct provider whose workflow paths are records of
   * docs/provider-model-schemas.json. A provider without its API key hides
   * its models (lib/providers/config.ts).
   */
  platform?: PlatformId
  sources: readonly [ModelSource, ...ModelSource[]]
  /**
   * Who makes the model, for grouping, icons and tests. Internal data: the
   * in-house models say "Higgsfield", which brief §1d keeps out of the UI,
   * so the picker never renders this as text.
   */
  provider: string
  description: string
  bestFor: string
  badges?: readonly Badge[]
  category: Category
  tabs: readonly [GeneratorTab, ...GeneratorTab[]]
  /** Docs family slug, e.g. "seedance-2-5". */
  family: string
  /** Search aliases (live-site and template names, decision 4.7). */
  aliases?: readonly string[]
  workflows: readonly [Workflow, ...Workflow[]]
}

/**
 * Every installed entry. The template's unconverted shape (LegacyEntry) is
 * gone: every model file, Template-only ones included, uses `defineModel`.
 */
export type ModelEntry = CatalogEntry

export type GenerationPlane = {
  model: string
  inputMode?: string
  prompt: { text: string }
  media: Partial<Record<MediaRole, MediaItem[]>>
  settings: Record<string, unknown>
}
