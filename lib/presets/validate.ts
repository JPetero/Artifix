import { entryTabs, getModel, parseSettings } from "@/generation/catalog"
import { ROLE_KIND } from "@/generation/catalog/media-inputs"
import type {
  GenerationPlane,
  GeneratorTab,
  MediaRole,
  ModelEntry,
} from "@/generation/catalog/types"
import { resolvePlaneFor } from "@/generation/to-platform"
import { presetSchema, type PresetDocument } from "@/lib/db/schemas"

import { applyPromptTemplate, templateProblem } from "./template"

/**
 * Checks an effect against the model catalog (decision 6.14: an effect only
 * ever calls its documented endpoint with schema-valid parameters). Pure;
 * the seed script, the preset reads and the tests share it. Throws an Error
 * that names the preset and the problem.
 */

const SAMPLE_URL: Record<"image" | "video" | "audio", string> = {
  image: "https://media.example.com/effect-sample.png",
  video: "https://media.example.com/effect-sample.mp4",
  audio: "https://media.example.com/effect-sample.mp3",
}

export type ValidatedPreset = {
  preset: PresetDocument
  model: ModelEntry
  tab: GeneratorTab
}

function fail(slug: string, message: string): never {
  throw new Error(`Preset "${slug}": ${message}`)
}

/** The generator tab an effect opens in. */
export function presetTab(
  model: ModelEntry,
  preset: Pick<PresetDocument, "inputMode" | "inputs">
): GeneratorTab {
  const tabs = entryTabs(model)
  const mode = model.mediaModes?.find((item) => item.id === preset.inputMode)
  if (mode?.tab) return mode.tab
  if (tabs.length === 1) return tabs[0]!
  const editsMedia = (preset.inputs ?? []).some(
    (input) =>
      input.required && (input.role === "reference" || input.role === "source")
  )
  if (editsMedia && tabs.includes("edit")) return "edit"
  return tabs[0]!
}

/** A plane with sample media for every input, as the generator would send it. */
export function samplePresetPlane(
  preset: PresetDocument,
  subject = "a sample subject"
): GenerationPlane {
  const media: GenerationPlane["media"] = {}
  for (const input of preset.inputs ?? []) {
    if (!input.required) continue
    const url = SAMPLE_URL[input.kind]
    ;(media[input.role] ??= []).push({
      id: `${input.role}-${(media[input.role]?.length ?? 0) + 1}`,
      url,
      role: input.role,
      kind: input.kind,
    })
  }
  return {
    model: preset.modelId,
    ...(preset.inputMode ? { inputMode: preset.inputMode } : {}),
    prompt: {
      text: applyPromptTemplate(
        preset.promptTemplate,
        subject,
        preset.subjectHint
      ),
    },
    media,
    settings: { ...preset.settings },
  }
}

export function validatePreset(raw: unknown): ValidatedPreset {
  const parsed = presetSchema.safeParse(raw)
  const slug =
    raw && typeof raw === "object" && "slug" in raw
      ? String((raw as { slug: unknown }).slug)
      : "?"
  if (!parsed.success) {
    const issue = parsed.error.issues[0]
    fail(slug, `${issue?.path.join(".") || "document"} ${issue?.message}`)
  }
  const preset = parsed.data

  let model: ModelEntry
  try {
    model = getModel(preset.modelId)
  } catch {
    fail(preset.slug, `model ${preset.modelId} is not in the catalog.`)
  }
  if (model.surface !== preset.surface)
    fail(preset.slug, `model ${model.id} is a ${model.surface} model.`)

  const templateError = templateProblem(preset.promptTemplate)
  if (templateError) fail(preset.slug, templateError)

  if (preset.inputMode !== undefined) {
    if (!model.mediaModes?.some((mode) => mode.id === preset.inputMode))
      fail(preset.slug, `${model.label} has no input mode ${preset.inputMode}.`)
  }

  const seen = new Set<MediaRole>()
  for (const input of preset.inputs ?? []) {
    if (seen.has(input.role))
      fail(preset.slug, `the ${input.role} input is listed twice.`)
    seen.add(input.role)
    if (!(model.roles[input.role] ?? 0))
      fail(preset.slug, `${model.label} takes no ${input.role} input.`)
    if (ROLE_KIND[input.role] !== input.kind)
      fail(
        preset.slug,
        `the ${input.role} input must be ${ROLE_KIND[input.role]}.`
      )
  }

  // Every stored setting must survive the catalog's parse unchanged.
  let settings: Record<string, unknown>
  try {
    settings = parseSettings(model, preset.settings)
  } catch (caught) {
    fail(preset.slug, caught instanceof Error ? caught.message : "bad settings")
  }
  for (const [key, value] of Object.entries(preset.settings)) {
    if (!(key in model.settings) && !(key in settings))
      fail(preset.slug, `${model.label} has no setting ${key}.`)
    if (settings[key] !== value)
      fail(preset.slug, `setting ${key} is not valid for ${model.label}.`)
  }

  // The request the generator would build: strict routing, media, prompt
  // and settings checks, exactly as submitGeneration runs them.
  try {
    resolvePlaneFor(model, samplePresetPlane(preset))
  } catch (caught) {
    fail(
      preset.slug,
      caught instanceof Error ? caught.message : "the request is invalid"
    )
  }

  return { preset, model, tab: presetTab(model, preset) }
}
