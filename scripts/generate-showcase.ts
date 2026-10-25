/**
 * `pnpm media:showcase` makes the site's showcase media with the app itself
 * (brief Phase 7, decisions 13.16 and 13.34): the Explore hero and sign-up
 * art, a model card preview per catalog family, a cover per effect, studio
 * art, the empty states and the sign-in story.
 *
 * Every shot goes through the app's own pipeline as an admin account
 * (`submitForUser`, then `finalizeGeneration`, which copies the output into
 * our storage), so it is free in credits (the admin waiver) but billed to
 * the Higgsfield account at its API price. Each result is recorded in
 * `site_media` (slot key → URL, kind, alt text); the site prefers those
 * entries over its SVG art. The runs land in the admin's library, in the
 * project "Showcase media": deleting them there breaks their slots, and the
 * next run regenerates exactly those.
 *
 *   pnpm media:showcase --dry-run              the shot list and its cost
 *   pnpm media:showcase --max-usd 15           generate, stop before $15
 *
 * Options:
 *   --dry-run            print the shot list, the estimated credits and the
 *                        Higgsfield API cost; writes nothing, calls nothing
 *   --max-usd <n>        spend cap in USD (estimated API cost, default 20);
 *                        a shot that would cross it is skipped
 *   --email <address>    the admin account (default: the first ADMIN_EMAILS)
 *   --only <prefix,...>  only slots whose key starts with a prefix
 *                        (e.g. "effect.,auth.")
 *   --force              regenerate slots that already have media
 *   --concurrency <n>    shots in flight at once (default 3)
 *
 * Idempotent: a slot whose media still exists in storage is skipped.
 * Runs like db:init: reads `.env.local`, needs MONGODB_URI, and (without
 * --dry-run) HF_CREDENTIALS and storage. Point HF_API_BASE_URL at the mock
 * (README "Mock Higgsfield API") to try it without spending anything.
 */
import { randomUUID } from "node:crypto"
import { registerHooks } from "node:module"
import { parseArgs } from "node:util"

import type {
  GenerationPlane,
  MediaKind,
  MediaRole,
  ModelEntry,
  SettingField,
  Workflow,
} from "../generation/catalog/types"
import type { PriceMedia, PricingRules } from "../lib/billing/price"
import type { SiteMediaKind } from "../lib/site/media-keys"

const root = new URL("../", import.meta.url)
registerHooks({
  resolve(specifier, context, nextResolve) {
    const target = specifier.startsWith("@/")
      ? new URL(specifier.slice(2), root).href
      : specifier
    try {
      return nextResolve(target, context)
    } catch (error) {
      const local = target.startsWith(".") || target.startsWith("file:")
      const code = (error as NodeJS.ErrnoException).code
      // `next` has no exports map: Node needs "next/server.js".
      if (code === "ERR_MODULE_NOT_FOUND" && /^next\/[a-z-]+$/.test(target))
        return nextResolve(`${target}.js`, context)
      if (!local) throw error
      if (code === "ERR_UNSUPPORTED_DIR_IMPORT") {
        return nextResolve(`${target}/index.ts`, context)
      }
      if (code === "ERR_MODULE_NOT_FOUND") {
        return nextResolve(`${target}.ts`, context)
      }
      throw error
    }
  },
})

const { ConfigError, getEnv, requireEnv } = await import("../lib/env")
const { closeMongoClient } = await import("../lib/db/mongo")
const { getCollections } = await import("../lib/db/collections")
const { MODELS } = await import("../generation/catalog")
const { ROLE_KIND } = await import("../generation/catalog/media-inputs")
const { resolvePlane } = await import("../generation/to-platform")
const { isModelPriced, priceFor } = await import("../lib/billing/price")
const { getPricingTable } = await import("../lib/billing/pricing-table")
const { submitForUser } = await import("../lib/generations/submit")
const { finalizeGeneration } = await import("../lib/generations/finalize")
const { GENERATION_MESSAGES } = await import("../lib/generations/messages")
const { getStorage } = await import("../lib/storage")
const { STUDIOS } = await import("../lib/studios/registry")
const { siteMediaKey } = await import("../lib/site/media-keys")
const { TERMINAL_STATUSES } = await import("../lib/db/schemas")

const PROJECT_NAME = "Showcase media"
const SHOT_TIMEOUT_MS = 20 * 60_000
const POLL_MS = 2_000
const DEFAULT_MAX_USD = 20

// The shot list --------------------------------------------------------------

type Need = "frame-wide" | "frame-tall" | "clip"

/** One slot to fill. `models` are tried in order; the first that is priced and buildable wins. */
type Shot = {
  key: string
  models: readonly string[]
  prompt: string
  alt: string
  /** Wanted aspect ratio, applied when the model has such a setting. */
  aspect?: string
  /** Fixed settings (an effect's own). */
  settings?: Record<string, unknown>
  inputMode?: string
  /** Base media this shot builds on, by the role it fills. */
  base?: Partial<Record<MediaRole, Need>>
  /** Keep the model's settings as given (an effect's recipe). */
  exact?: boolean
  /** Use this slot's media when it has some, instead of a new run. */
  reuse?: string
  /** Roles the shot must attach (an effect's required inputs). */
  requires?: readonly MediaRole[]
}

/** Base media other shots use as start frames, references and source clips. */
const BASE_KEYS: Readonly<Record<Need, string>> = {
  "frame-wide": "base.frame-wide",
  "frame-tall": "base.frame-tall",
  clip: "base.clip",
}

const IMAGE_MODELS = [
  "soul-2",
  "flux-2",
  "z-image-turbo",
  "qwen-image-3",
  "ideogram-4",
] as const
const VIDEO_MODELS = [
  "seedance-2.5",
  "kling-3",
  "ltx-2.5-fast",
  "wan-3",
  "minimax-hailuo-2.3",
] as const
/** The source clip is only an input: the cheapest priced video models. */
const CLIP_MODELS = [
  "minimax-hailuo-2.3",
  "kling-3",
  "wan-2.7",
  ...VIDEO_MODELS,
] as const

const CATEGORY_PROMPTS: Readonly<Record<string, string>> = {
  GENERAL:
    "A sunlit greenhouse café at morning, hanging ferns, steam rising from two cups on a wooden table, soft natural light, 35mm photograph",
  CINEMATIC:
    "A lone traveller in a long coat crossing a rain-soaked neon street at night, reflections in puddles, anamorphic lens flare, cinematic colour grade",
  FAST: "A paper boat drifting down a sunlit stream through moss-covered stones, crisp detail, bright colours",
  EDIT: "The same scene restyled as a warm watercolour painting with soft paper texture",
  MOTION:
    "A dancer in a flowing red dress spinning in an empty studio with tall windows, fabric trailing the motion",
  DESIGN:
    "A bold poster of a mountain sunrise in flat geometric shapes, warm orange and deep teal, clean layout with room for a title",
  PORTRAIT:
    "Close portrait of a woman with freckles and windswept hair at golden hour, shallow depth of field, natural skin texture",
  MARKETING:
    "A glass bottle of cold brew coffee on a stone plinth with ice and coffee beans, studio lighting, premium product shot",
  CHARACTER:
    "A friendly explorer character with a yellow raincoat and a backpack, standing on a cliff above the sea, full body, consistent design",
}

const STUDIO_PROMPTS: Readonly<Record<string, string>> = {
  "shot-director":
    "A film crew's view of a dusk rooftop scene: a woman in a trench coat looks over the city as the camera dollies in, warm practical lights, cinematic",
  "ad-lab":
    "A sleek pair of running shoes floating above a splash of water against a bright gradient backdrop, dynamic advertising photo",
  "persona-builder":
    "A consistent original character, a young inventor with goggles and a tool belt, front view in a softly lit studio",
  "photo-roll":
    "A set of lifestyle photos of a cyclist in a sunny coastal town, candid moments, warm film look",
  recast:
    "A stage performer mid-jump under a single spotlight, motion blur in the coat tails, dark theatre background",
}

/** Effect category → a concrete subject for prompt-only effects. */
const EFFECT_SUBJECTS: Readonly<Record<string, string>> = {
  "Camera moves": "a lighthouse on a rocky coast at dusk",
  Cinematic: "a lone rider on a desert road at sunset",
  Product: "a ceramic coffee mug with steam rising",
  Portrait: "a smiling woman with freckles in soft window light",
  Stylize: "a red fox sitting in a snowy forest",
}

function staticShots(): Shot[] {
  const shots: Shot[] = [
    // Bases first: later shots attach them as frames and clips.
    {
      key: BASE_KEYS["frame-wide"],
      models: IMAGE_MODELS,
      prompt:
        "A woman in a yellow raincoat on a quiet harbour pier at dawn, fishing boats and soft mist behind her, natural light, photograph",
      alt: "A woman in a yellow raincoat on a harbour pier at dawn.",
      aspect: "16:9",
    },
    {
      key: BASE_KEYS["frame-tall"],
      models: IMAGE_MODELS,
      prompt:
        "Portrait of a man with a short beard in a knitted sweater by a café window, soft daylight, shallow depth of field, photograph",
      alt: "A man in a knitted sweater by a café window.",
      aspect: "3:4",
    },
    {
      key: BASE_KEYS.clip,
      models: CLIP_MODELS,
      prompt:
        "A slow pan across a misty pine forest at sunrise, light rays through the trees, calm and steady camera",
      alt: "A slow pan across a misty pine forest at sunrise.",
      aspect: "16:9",
    },
    // Explore
    {
      key: siteMediaKey.hero("backdrop"),
      models: VIDEO_MODELS,
      prompt:
        "A slow, steady drift over a calm mountain lake at night under a sky full of stars, soft blue aurora light glowing on the horizon and reflecting in the water, cinematic, no people, no text",
      alt: "A mountain lake at night under stars and a blue aurora.",
      aspect: "16:9",
    },
    {
      key: siteMediaKey.hero("left"),
      models: IMAGE_MODELS,
      prompt: CATEGORY_PROMPTS.PORTRAIT!,
      alt: "A portrait at golden hour.",
      aspect: "3:4",
    },
    {
      key: siteMediaKey.hero("centre"),
      models: VIDEO_MODELS,
      prompt: CATEGORY_PROMPTS.CINEMATIC!,
      alt: "A traveller crossing a neon street in the rain.",
      aspect: "16:9",
    },
    {
      key: siteMediaKey.hero("right"),
      models: ["marketing-studio-image", ...IMAGE_MODELS],
      prompt: CATEGORY_PROMPTS.MARKETING!,
      alt: "A cold brew bottle in a studio product shot.",
      aspect: "3:4",
    },
    {
      key: siteMediaKey.signUp(),
      models: IMAGE_MODELS,
      prompt:
        "A wide view of a creator's desk at night: a camera, prints of photos and a glowing monitor, warm lamp light, cinematic",
      alt: "A creator's desk at night.",
      aspect: "16:9",
    },
    // Sign-in story
    {
      key: siteMediaKey.auth("video"),
      models: VIDEO_MODELS,
      prompt:
        "A paper lantern rising into a starry sky over a quiet lake, gentle upward camera move",
      alt: "A paper lantern rising over a lake at night.",
      aspect: "9:16",
    },
    {
      key: siteMediaKey.auth("image"),
      models: IMAGE_MODELS,
      prompt:
        "A surreal still life of a floating orange slice casting a long shadow on a pastel wall, studio light",
      alt: "A floating orange slice against a pastel wall.",
      aspect: "3:4",
    },
    {
      key: siteMediaKey.auth("library"),
      models: IMAGE_MODELS,
      prompt:
        "A neat wall of small framed photographs and film strips in a bright studio, organised and colourful",
      alt: "A wall of framed photographs in a bright studio.",
      aspect: "3:4",
    },
    // Empty states
    {
      key: siteMediaKey.empty(1),
      models: IMAGE_MODELS,
      prompt: CATEGORY_PROMPTS.CINEMATIC!,
      alt: "",
      aspect: "4:3",
    },
    {
      key: siteMediaKey.empty(2),
      models: IMAGE_MODELS,
      prompt:
        "An aerial view of a winding mountain road through autumn forest, soft morning haze",
      alt: "",
      aspect: "4:3",
    },
    {
      key: siteMediaKey.empty(3),
      models: IMAGE_MODELS,
      prompt:
        "A minimal flat lay of a watch, sunglasses and a notebook on warm linen, top-down studio light",
      alt: "",
      aspect: "4:3",
    },
  ]
  return shots
}

/**
 * A card per studio. It reuses the preview of the studio's lead model's
 * family when that exists (the same media, no second run).
 */
function studioShots(): Shot[] {
  return STUDIOS.map((studio) => {
    const lead = MODELS.find((model) => model.id === studio.models[0])
    return {
      key: siteMediaKey.studio(studio.slug),
      models: [...studio.models, ...IMAGE_MODELS],
      prompt: STUDIO_PROMPTS[studio.slug] ?? CATEGORY_PROMPTS.GENERAL!,
      alt: `${studio.name}: ${studio.tagline}`,
      aspect: "16:9",
      ...(lead ? { reuse: siteMediaKey.model(lead.family) } : {}),
      base: {
        start: "frame-wide",
        reference: "frame-wide",
        source: "clip",
        video: "clip",
      },
    }
  })
}

/** One preview per catalog family: its first public model. */
function familyShots(): Shot[] {
  const seen = new Set<string>()
  const shots: Shot[] = []
  // Audio previews have no picture: audio cards keep their art.
  for (const model of MODELS.filter((entry) => entry.surface !== "audio")) {
    if (seen.has(model.family)) continue
    seen.add(model.family)
    shots.push({
      key: siteMediaKey.model(model.family),
      models: MODELS.filter((entry) => entry.family === model.family).map(
        (entry) => entry.id
      ),
      prompt: CATEGORY_PROMPTS[model.category] ?? CATEGORY_PROMPTS.GENERAL!,
      alt: `A sample made with ${model.label}.`,
      aspect: "16:9",
      base: {
        start: "frame-wide",
        reference: "frame-wide",
        source: "clip",
        video: "clip",
      },
    })
  }
  return shots
}

type PresetRow = {
  slug: string
  title: string
  category: string
  modelId: string
  promptTemplate: string
  settings: Record<string, unknown>
  inputMode?: string
  subjectHint?: string
  inputs?: { role: MediaRole; required: boolean }[]
}

function effectShots(presets: readonly PresetRow[]): Shot[] {
  return presets.map((preset) => {
    const needsFrame = preset.inputs?.some((input) => input.required)
    const subject = needsFrame
      ? (preset.subjectHint ?? "the subject of the photo")
      : (EFFECT_SUBJECTS[preset.category] ??
        preset.subjectHint ??
        "a still life")
    const tall = /^(3:4|9:16|2:3|4:5)$/.test(
      String(preset.settings.aspectRatio ?? preset.settings.aspect_ratio ?? "")
    )
    return {
      key: siteMediaKey.effect(preset.slug),
      models: [preset.modelId],
      prompt: preset.promptTemplate.replaceAll("{subject}", subject),
      alt: `${preset.title} effect sample.`,
      settings: preset.settings,
      ...(preset.inputMode ? { inputMode: preset.inputMode } : {}),
      exact: true,
      requires: (preset.inputs ?? [])
        .filter((input) => input.required)
        .map((input) => input.role),
      base: {
        start: tall ? "frame-tall" : "frame-wide",
        end: tall ? "frame-tall" : "frame-wide",
        reference: tall ? "frame-tall" : "frame-wide",
        source: "clip",
        video: "clip",
      },
    }
  })
}

// Building a plane -----------------------------------------------------------

type Asset = {
  id: string
  url: string
  kind: SiteMediaKind
  durationSec?: number
}

type Planned = {
  shot: Shot
  model: ModelEntry
  workflow: Workflow
  plane: GenerationPlane
  credits: number
  usd: number
  /** Candidates tried before this one, and why they did not fit. */
  notes: string[]
}

function fieldsFor(model: ModelEntry, workflow: Workflow) {
  return { ...model.settings, ...workflow.settings } as Record<
    string,
    SettingField
  >
}

/** The shortest duration the field allows: a showcase loop needs no more. */
function shortest(field: SettingField): unknown {
  if (field.type === "range") return field.min
  if (field.type === "enum") {
    const numbers = field.values.map(Number).filter((n) => Number.isFinite(n))
    if (numbers.length === 0) return undefined
    const min = Math.min(...numbers)
    return field.integer ? min : String(min)
  }
  return undefined
}

function settingsFor(shot: Shot, model: ModelEntry, workflow: Workflow) {
  const settings: Record<string, unknown> = {
    ...workflow.when,
    ...shot.settings,
  }
  if (shot.exact) return settings
  for (const [key, field] of Object.entries(fieldsFor(model, workflow))) {
    if (settings[key] !== undefined) continue
    if (/aspect/i.test(key) && field.type === "enum" && shot.aspect)
      if (field.values.includes(shot.aspect)) settings[key] = shot.aspect
    if (/^duration$/i.test(key)) {
      const value = shortest(field)
      if (value !== undefined) settings[key] = value
    }
  }
  return settings
}

/** Roles this workflow cannot run without. */
function neededRoles(model: ModelEntry, workflow: Workflow): MediaRole[] {
  const roles = new Set<MediaRole>(workflow.requiredRoles ?? [])
  for (const role of model.requiredRoles ?? [])
    if (workflow.media[role]) roles.add(role)
  const anyOf = workflow.requireAnyOf ?? []
  if (anyOf.length && !anyOf.some((role) => roles.has(role)))
    roles.add(anyOf[0]!)
  return [...roles]
}

const PREVIEW_ASSET = (kind: MediaKind): Asset => ({
  id: `dry-run-${kind}`,
  url: `https://example.invalid/showcase-dry-run.${kind === "video" ? "mp4" : "png"}`,
  kind: kind === "video" ? "video" : "image",
  ...(kind === "video" ? { durationSec: 5 } : {}),
})

function plan(
  shot: Shot,
  rules: PricingRules,
  assets: (need: Need) => Asset | undefined
): Planned | string {
  const reasons: string[] = []
  for (const id of shot.models) {
    const model = MODELS.find((entry) => entry.id === id)
    if (!model) {
      reasons.push(`${id}: not in the catalog`)
      continue
    }
    if (!isModelPriced(model.id, rules)) {
      reasons.push(`${id}: no price`)
      continue
    }
    const roles = (workflow: Workflow) => [
      ...new Set([...neededRoles(model, workflow), ...(shot.requires ?? [])]),
    ]
    const workflows = [...model.workflows]
      .filter((workflow) => !shot.inputMode || workflow.mode === shot.inputMode)
      .filter((workflow) =>
        (shot.requires ?? []).every((role) => workflow.media[role])
      )
      .sort((a, b) => roles(a).length - roles(b).length)
    for (const workflow of workflows) {
      const media: GenerationPlane["media"] = {}
      const priced: PriceMedia[] = []
      let missing = ""
      for (const role of roles(workflow)) {
        const kind = ROLE_KIND[role]
        const need =
          shot.base?.[role] ?? (kind === "video" ? "clip" : "frame-wide")
        const asset = kind === "audio" ? undefined : assets(need)
        if (!asset || asset.kind !== kind) {
          missing = `${role} (${kind})`
          break
        }
        media[role] = [{ id: asset.id, url: asset.url, role, kind }]
        priced.push({
          role,
          kind,
          ...(asset.durationSec ? { durationSec: asset.durationSec } : {}),
        })
      }
      if (missing) {
        reasons.push(`${id}/${workflow.id}: needs ${missing}`)
        continue
      }
      const plane: GenerationPlane = {
        model: model.id,
        ...((shot.inputMode ?? workflow.mode)
          ? { inputMode: shot.inputMode ?? workflow.mode }
          : {}),
        prompt: { text: workflow.prompt ? shot.prompt : "" },
        media,
        settings: settingsFor(shot, model, workflow),
      }
      try {
        const resolved = resolvePlane(plane)
        const quote = priceFor(model, resolved.settings, priced, rules, {
          workflowId: resolved.workflow.id,
        })
        if (!quote) {
          reasons.push(`${id}/${workflow.id}: no price for these settings`)
          continue
        }
        return {
          shot,
          model,
          workflow: resolved.workflow,
          plane,
          credits: quote.credits,
          usd: quote.usd,
          notes: reasons,
        }
      } catch (caught) {
        reasons.push(
          `${id}/${workflow.id}: ${caught instanceof Error ? caught.message : "invalid"}`
        )
      }
    }
  }
  return reasons.join("; ") || "no model"
}

// Running --------------------------------------------------------------------

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))
const usd = (value: number) => `$${value.toFixed(value < 1 ? 3 : 2)}`

type Existing = Map<string, Asset & { alt: string }>

async function existingMedia(
  force: (key: string) => boolean
): Promise<Existing> {
  const { siteMedia } = await getCollections()
  const map: Existing = new Map()
  let storage: ReturnType<typeof getStorage> | null = null
  try {
    storage = getStorage()
  } catch {
    storage = null
  }
  for (const doc of await siteMedia.find({}).toArray()) {
    if (force(doc._id)) continue
    // A slot whose stored object is gone (its run was deleted) is made again.
    const key = storage?.keyFromUrl(doc.url) ?? null
    if (storage && key && !(await storage.statObject(key))) continue
    map.set(doc._id, {
      id: doc.generationId ?? doc._id,
      url: doc.url,
      kind: doc.kind,
      alt: doc.alt,
    })
  }
  return map
}

async function showcaseProject(userId: string): Promise<string> {
  const { projects } = await getCollections()
  const found = await projects.findOne({ userId, name: PROJECT_NAME })
  if (found) return found._id
  const now = new Date()
  const id = randomUUID()
  await projects.insertOne({
    _id: id,
    userId,
    name: PROJECT_NAME,
    createdAt: now,
    updatedAt: now,
  })
  return id
}

async function submitWithRetry(
  userId: string,
  planned: Planned,
  projectId: string
): Promise<string> {
  for (let attempt = 0; ; attempt++) {
    try {
      const result = await submitForUser(userId, planned.plane, { projectId })
      return result.generationId
    } catch (caught) {
      const message = caught instanceof Error ? caught.message : String(caught)
      const busy =
        message === GENERATION_MESSAGES.tooFast ||
        /at a time|in progress|too many/i.test(message)
      if (!busy || attempt >= 30) throw caught
      // The per-user submit limit (10 a minute) or the plan's concurrency cap.
      await sleep(attempt === 0 ? 7_000 : 15_000)
    }
  }
}

async function waitFor(generationId: string): Promise<Asset> {
  const { generations } = await getCollections()
  const deadline = Date.now() + SHOT_TIMEOUT_MS
  while (Date.now() < deadline) {
    await finalizeGeneration({ generationId }, { copy: "inline" }).catch(
      () => undefined
    )
    const doc = await generations.findOne(
      { _id: generationId },
      { projection: { status: 1, outputs: 1, error: 1 } }
    )
    if (doc && (TERMINAL_STATUSES as readonly string[]).includes(doc.status)) {
      if (doc.status !== "completed")
        throw new Error(`${doc.status}${doc.error ? `: ${doc.error}` : ""}`)
      const output = doc.outputs.find(
        (item) => item.r2Key && (item.kind === "image" || item.kind === "video")
      )
      if (output)
        return {
          id: generationId,
          url: output.url,
          kind: output.kind as SiteMediaKind,
          ...(output.durationSec ? { durationSec: output.durationSec } : {}),
        }
      if (!doc.outputs.some((item) => !item.r2Key))
        throw new Error("completed without image or video output")
    }
    await sleep(POLL_MS)
  }
  throw new Error("timed out")
}

async function record(planned: Planned, asset: Asset): Promise<void> {
  const { siteMedia } = await getCollections()
  const now = new Date()
  await siteMedia.updateOne(
    { _id: planned.shot.key },
    {
      $set: {
        url: asset.url,
        kind: asset.kind,
        alt: planned.shot.alt,
        generationId: asset.id,
        modelId: planned.model.id,
        prompt: planned.plane.prompt.text,
        apiUsd: planned.usd,
        updatedAt: now,
      },
      $setOnInsert: { createdAt: now },
    },
    { upsert: true }
  )
}

async function recordReuse(shot: Shot, asset: Asset): Promise<void> {
  const { siteMedia } = await getCollections()
  const now = new Date()
  await siteMedia.updateOne(
    { _id: shot.key },
    {
      $set: {
        url: asset.url,
        kind: asset.kind,
        alt: shot.alt,
        generationId: asset.id,
        updatedAt: now,
      },
      $setOnInsert: { createdAt: now },
    },
    { upsert: true }
  )
}

async function pool<T>(
  items: readonly T[],
  size: number,
  run: (item: T) => Promise<void>
) {
  const queue = [...items]
  await Promise.all(
    Array.from({ length: Math.max(1, size) }, async () => {
      for (let item = queue.shift(); item !== undefined; item = queue.shift())
        await run(item)
    })
  )
}

async function main(): Promise<number> {
  const { values } = parseArgs({
    options: {
      "dry-run": { type: "boolean", default: false },
      "max-usd": { type: "string" },
      email: { type: "string" },
      only: { type: "string" },
      force: { type: "boolean", default: false },
      concurrency: { type: "string", default: "3" },
      verbose: { type: "boolean", default: false },
    },
  })
  const dryRun = values["dry-run"]
  // The platform client logs every request; keep the shot lines readable.
  const info = console.info.bind(console)
  console.info = (...args: unknown[]) => {
    if (!values.verbose && args[0] === "[higgsfield]") return
    info(...args)
  }
  const maxUsd =
    values["max-usd"] === undefined
      ? DEFAULT_MAX_USD
      : Number(values["max-usd"])
  const concurrency = Number(values.concurrency)
  if (
    !Number.isFinite(maxUsd) ||
    maxUsd < 0 ||
    !Number.isInteger(concurrency) ||
    concurrency < 1
  ) {
    console.error(
      "media:showcase: --max-usd takes a number ≥ 0, --concurrency a whole number ≥ 1."
    )
    return 1
  }
  const prefixes = (values.only ?? "")
    .split(",")
    .map((p) => p.trim())
    .filter(Boolean)
  const wanted = (key: string) =>
    prefixes.length === 0 ||
    key.startsWith("base.") ||
    prefixes.some((prefix) => key.startsWith(prefix))
  const forced = (key: string) =>
    values.force &&
    !key.startsWith("base.") &&
    (prefixes.length === 0 || prefixes.some((prefix) => key.startsWith(prefix)))

  try {
    requireEnv("MONGODB_URI")
    if (!dryRun) requireEnv("HF_CREDENTIALS")
  } catch (error) {
    if (error instanceof ConfigError) {
      console.error(`media:showcase: ${error.message}`)
      return 1
    }
    throw error
  }

  try {
    const { presets, users } = await getCollections()
    const rules = await getPricingTable()
    const presetRows = (await presets
      .find({ active: true })
      .sort({ order: 1, slug: 1 })
      .toArray()) as unknown as PresetRow[]
    // Studios last: they reuse the family previews made before them.
    const shots = [
      ...staticShots(),
      ...familyShots(),
      ...effectShots(presetRows),
      ...studioShots(),
    ].filter((shot) => wanted(shot.key))
    const existing = await existingMedia(forced)

    let adminId = ""
    if (!dryRun) {
      const email = (values.email ?? getEnv().ADMIN_EMAILS?.[0] ?? "")
        .trim()
        .toLowerCase()
      const admin = email ? await users.findOne({ email }) : null
      if (!admin || admin.role !== "admin") {
        console.error(
          "media:showcase: needs an admin account (--email, or the first ADMIN_EMAILS) that has signed in once. Admin runs are free in credits; they still bill the Higgsfield account."
        )
        return 1
      }
      adminId = admin._id.toHexString()
    }

    // Base media resolves from what exists, then from what this run makes.
    const made = new Map<string, Asset>()
    const assetFor = (need: Need): Asset | undefined =>
      made.get(BASE_KEYS[need]) ??
      existing.get(BASE_KEYS[need]) ??
      (dryRun ? PREVIEW_ASSET(need === "clip" ? "video" : "image") : undefined)

    const todo = shots.filter((shot) => !existing.has(shot.key))
    const skipped = shots.length - todo.length
    console.log(
      `media:showcase: ${shots.length} slots, ${skipped} already have media, ${todo.length} to make${dryRun ? " (dry run)" : ""}. Cap ${usd(maxUsd)}.`
    )

    let spent = 0
    let made_ = 0
    const failures: string[] = []
    const rows: string[] = []
    const runShot = async (shot: Shot) => {
      const reused = shot.reuse
        ? (made.get(shot.reuse) ?? existing.get(shot.reuse))
        : undefined
      if (reused) {
        if (!dryRun) await recordReuse(shot, reused)
        rows.push(`${shot.key.padEnd(34)} reuses ${shot.reuse}`)
        if (!dryRun) console.log(`  made ${shot.key} (reuses ${shot.reuse})`)
        return
      }
      if (
        dryRun &&
        shot.reuse &&
        todo.some((item) => item.key === shot.reuse)
      ) {
        rows.push(`${shot.key.padEnd(34)} reuses ${shot.reuse}`)
        return
      }
      const planned = plan(shot, rules, assetFor)
      if (typeof planned === "string") {
        failures.push(`${shot.key}: skipped (${planned})`)
        return
      }
      const over = spent + planned.usd > maxUsd + 1e-9
      const line = `${shot.key.padEnd(34)} ${`${planned.model.id}/${planned.workflow.id}`.padEnd(44)} ${String(planned.credits).padStart(6)} cr  ${usd(planned.usd).padStart(7)}`
      if (values.verbose)
        for (const note of planned.notes) console.log(`  ${shot.key}: ${note}`)
      if (dryRun) {
        // The dry run lists every shot; the cap only marks where it bites.
        spent += planned.usd
        rows.push(over ? `${line}  over the cap` : line)
        return
      }
      if (over) {
        failures.push(
          `${shot.key}: skipped (would pass the ${usd(maxUsd)} cap)`
        )
        return
      }
      spent += planned.usd
      try {
        const projectId = await showcaseProject(adminId)
        const generationId = await submitWithRetry(adminId, planned, projectId)
        const asset = await waitFor(generationId)
        await record(planned, asset)
        made.set(shot.key, asset)
        made_++
        console.log(`  made ${line}`)
      } catch (caught) {
        spent -= planned.usd
        failures.push(
          `${shot.key}: failed (${caught instanceof Error ? caught.message : String(caught)})`
        )
      }
    }

    // Bases first, one by one; then the rest in parallel.
    const bases = todo.filter((shot) => shot.key.startsWith("base."))
    const rest = todo.filter((shot) => !shot.key.startsWith("base."))
    for (const shot of bases) await runShot(shot)
    await pool(rest, dryRun ? 1 : concurrency, runShot)

    if (dryRun) {
      console.log(
        `\n${"slot".padEnd(34)} ${"model/workflow".padEnd(44)} ${"list".padStart(9)}  ${"API".padStart(7)}`
      )
      for (const row of rows) console.log(row)
      console.log(
        `\n${rows.length} slots: estimated Higgsfield API cost ${usd(spent)} (admin runs cost 0 credits; "list" is what a member would pay). ${spent > maxUsd ? `Over the ${usd(maxUsd)} cap: pass --max-usd ${Math.ceil(spent)} to make them all.` : "Within the cap."}`
      )
    } else {
      console.log(
        `\nmedia:showcase: made ${made_}, estimated API cost ${usd(spent)}.`
      )
    }
    for (const failure of failures) console.log(`  ${failure}`)
    return failures.some((line) => line.includes("failed (")) ? 2 : 0
  } catch (error) {
    console.error(
      `media:showcase: failed: ${error instanceof Error ? `${error.name}: ${error.message}` : typeof error}`
    )
    return 1
  } finally {
    await closeMongoClient()
  }
}

process.exitCode = await main()
