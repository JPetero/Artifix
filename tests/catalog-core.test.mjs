import assert from "node:assert/strict"
import { test } from "node:test"

import {
  CONSOLE_SCHEMAS,
  DOCS_SCHEMAS,
  assertValidRequest,
  checkEntry,
  checkSamples,
  knownEndpointIds,
  samplePlanes,
  uncoveredWorkflows,
  validatorFor,
} from "./catalog-harness.mjs"

const { defineModel } = await import("../generation/catalog/defaults.ts")
const {
  MODELS,
  UNVERIFIED_MODEL_IDS,
  defaultModel,
  getModel,
  isCatalogEntry,
  modelsForSurface,
} = await import("../generation/catalog/index.ts")
const { MODELS: INSTALLED } = await import(
  "../generation/catalog/models.generated.ts"
)
const { parseField, parseSettings, parsePrompt } = await import(
  "../generation/catalog/parse-settings.ts"
)
const { normalizeSettings, resolveWorkflow, settingsFor, findWorkflow } =
  await import("../generation/catalog/mappers.ts")
const { toPlatform, resolvePlane } = await import(
  "../generation/to-platform.ts"
)
const { NONE } = await import("../generation/catalog/types.ts")
const { CONSOLE_IDS } = await import("../scripts/import-console-schemas.mjs")
const { seedance25, seedance25Edit } = await import(
  "../generation/catalog/models/seedance-2.5.ts"
)

// --- Setting kinds -----------------------------------------------------------

test("integer enums parse and send as JSON numbers", () => {
  const field = { type: "enum", values: ["1", "4"], default: "1", integer: true }
  assert.deepEqual(parseField("batchSize", field, undefined), { value: 1 })
  assert.deepEqual(parseField("batchSize", field, "4"), { value: 4 })
  assert.deepEqual(parseField("batchSize", field, 4), { value: 4 })
  assert.throws(() => parseField("batchSize", field, 2), /batch size/i)
})

test("single-value enums are always their documented value", () => {
  const field = { type: "enum", values: ["2K"], default: "2K" }
  assert.deepEqual(parseField("resolution", field, "720p"), { value: "2K" })
})

test("optional enums are omitted until picked and can be required", () => {
  const field = {
    type: "enum",
    values: ["16:9", "9:16"],
    default: NONE,
    noDefault: true,
  }
  assert.deepEqual(parseField("aspectRatio", field, undefined), {})
  assert.deepEqual(parseField("aspectRatio", field, NONE), {})
  assert.deepEqual(parseField("aspectRatio", field, "9:16"), { value: "9:16" })
  assert.throws(
    () => parseField("presetId", { ...field, required: true }, undefined),
    /choose a/i
  )
  assert.deepEqual(
    parseField("presetId", { ...field, required: true }, undefined, "lenient"),
    {}
  )
})

test("ranges: whole numbers stay whole, strict throws, clamp clamps", () => {
  const field = { type: "range", min: 4, max: 30, default: 5 }
  assert.throws(() => parseField("duration", field, 4.5), /whole number/)
  assert.throws(() => parseField("duration", field, 31), /between 4 and 30/)
  assert.deepEqual(parseField("duration", field, 31, "clamp"), { value: 30 })
  assert.deepEqual(parseField("duration", field, 4.6, "clamp"), { value: 5 })
  const cfg = { type: "range", min: 0, max: 1, default: 0.5, step: 0.01 }
  assert.deepEqual(parseField("cfgScale", cfg, 0.37), { value: 0.37 })
  const weight = { type: "range", min: 1, max: 100, default: 50, noDefault: true }
  assert.deepEqual(parseField("imageWeight", weight, undefined), {})
})

test("seeds are omitted when empty, never null, and 0 can mean random", () => {
  const seed = { type: "seed", min: 0, max: 2147483647 }
  for (const empty of [undefined, null, ""])
    assert.deepEqual(parseField("seed", seed, empty), {})
  assert.deepEqual(parseField("seed", seed, "42"), { value: 42 })
  assert.throws(() => parseField("seed", seed, 1.5), /whole number/)
  assert.throws(() => parseField("seed", seed, -1), /between/)
  assert.deepEqual(parseField("seed", { ...seed, omitZero: true }, 0), {})
})

test("text: blank is omitted, maxLength is enforced", () => {
  const niche = { type: "text", maxLength: 10 }
  assert.deepEqual(parseField("niche", niche, "   "), {})
  assert.deepEqual(parseField("niche", niche, "pets"), { value: "pets" })
  assert.throws(() => parseField("niche", niche, "x".repeat(11)), /10 characters/)
  assert.deepEqual(parseField("niche", niche, "x".repeat(11), "clamp"), {
    value: "x".repeat(10),
  })
  assert.throws(
    () => parseField("brief", { type: "text", required: true }, ""),
    /required/
  )
})

test("lookups accept documented ids only", () => {
  const style = { type: "lookup", source: "soul-styles-v2", format: "uuid" }
  assert.deepEqual(parseField("styleId", style, ""), {})
  assert.throws(() => parseField("styleId", style, "not-a-uuid"), /invalid/i)
  const uuid = "3db34ab5-3439-4317-9e03-08dc30852e69"
  assert.deepEqual(parseField("styleId", style, uuid), { value: uuid })
})

test("prompt rules: required, length limits, prompt-less endpoints", () => {
  assert.throws(() => parsePrompt({ required: true }, "  ", "X"), /prompt is required/)
  assert.equal(parsePrompt({ required: false }, "  ", "X"), "")
  assert.throws(
    () => parsePrompt({ required: true, maxLength: 5 }, "abcdef", "X"),
    /at most 5/
  )
  assert.throws(
    () => parsePrompt({ required: true, minLength: 2 }, "a", "X"),
    /at least 2/
  )
  assert.throws(() => parsePrompt(null, "hello", "X"), /takes no prompt/)
})

// --- A synthetic entry exercising tiers, overrides, string switches -----------

const recraftDocs = (page) => ({
  kind: "docs",
  url: `https://docs.higgsfield.ai/docs/models/${page}`,
})
const ASPECT = ["1:1", "2:1", "1:2", "3:2", "2:3", "4:3", "3:4", "5:4", "4:5", "6:10", "14:10", "10:14", "16:9", "9:16"]
function recraftLike(overrides = {}) {
  return defineModel({
    id: "test-recraft",
    surface: "image",
    label: "Test Recraft",
    family: "recraft-v4-1",
    provider: "Recraft",
    status: "live",
    description: "Synthetic test entry.",
    bestFor: "Tests.",
    category: "DESIGN",
    tabs: ["create"],
    sources: [
      recraftDocs("recraft-v4-1/text-to-image"),
      recraftDocs("recraft-v4-1-pro/generate"),
    ],
    settings: {
      size: {
        type: "enum",
        label: "Resolution",
        values: ["1k", "2k"],
        default: "1k",
        labels: { "1k": "1K", "2k": "2K" },
      },
      aspectRatio: { type: "enum", values: ASPECT, default: "1:1" },
      outputFormat: { type: "enum", values: ["jpg", "png", "webp"], default: "jpg" },
    },
    workflows: [
      {
        id: "standard",
        path: "recraft/v4.1/text-to-image",
        when: { size: "1k" },
        media: {},
        prompt: { required: true, maxLength: 10000 },
        params: { aspectRatio: "aspect_ratio", outputFormat: "output_format" },
        fixed: { resolution: "1k" },
      },
      {
        id: "pro",
        path: "recraft/v4.1/pro/text-to-image",
        when: { size: "2k" },
        media: {},
        prompt: { required: true, maxLength: 10000 },
        params: { aspectRatio: "aspect_ratio", outputFormat: "output_format" },
        fixed: { resolution: "2k" },
      },
    ],
    ...overrides,
  })
}

test("a UI-only select picks the path and is never sent", () => {
  const entry = recraftLike()
  checkEntry(entry)
  const base = { model: entry.id, prompt: { text: "A logo" }, media: {} }
  const std = assertValidRequest(entry, { ...base, settings: {} })
  assert.equal(std.path, "recraft/v4.1/text-to-image")
  assert.equal(std.body.resolution, "1k")
  const pro = assertValidRequest(entry, { ...base, settings: { size: "2k" } })
  assert.equal(pro.path, "recraft/v4.1/pro/text-to-image")
  assert.equal(pro.body.resolution, "2k")
  assert.ok(!("size" in pro.body))
  const samples = checkSamples(entry)
  assert.deepEqual(uncoveredWorkflows(entry, samples), [])
})

test("the harness rejects invented fields, values and defaults", () => {
  const bad = (workflowPatch, settingsPatch = {}) => {
    const entry = recraftLike()
    return recraftLike({
      settings: { ...entry.settings, ...settingsPatch },
      workflows: [{ ...entry.workflows[0], ...workflowPatch }, entry.workflows[1]],
    })
  }
  assert.throws(() => checkEntry(bad({ params: { aspectRatio: "ratio" } })), /not in the schema/)
  assert.throws(
    () => checkEntry(bad({}, { aspectRatio: { type: "enum", values: ["1:1", "7:3"], default: "1:1" } })),
    /not a documented value/
  )
  assert.throws(
    () => checkEntry(bad({}, { outputFormat: { type: "enum", values: ["jpg", "png"], default: "png" } })),
    /default must match/
  )
  assert.throws(() => checkEntry(bad({ fixed: { resolution: "4k" } })), /not documented/)
  assert.throws(() => checkEntry(bad({ prompt: { required: false, maxLength: 10000 } })), /requires prompt/)
  assert.throws(() => checkEntry(bad({ prompt: { required: true } })), /maxLength/)
  assert.throws(
    () => checkEntry(recraftLike({ sources: [recraftDocs("recraft-v4-1/text-to-image")] })),
    /sources must include/
  )
  assert.throws(() => checkEntry(bad({ path: "recraft/v9/text-to-image" })), /not a docs or console endpoint/)
  // A setting that applies but is never sent is an inert control.
  assert.throws(
    () => checkEntry(bad({}, { quality: { type: "enum", values: ["low", "high"], default: "high", appliesTo: ["standard"] } })),
    /never sent/
  )
  // A param whose setting does not apply to the workflow.
  assert.throws(
    () => checkEntry(bad({}, { outputFormat: { type: "enum", values: ["jpg"], default: "jpg", appliesTo: ["standard"] } })),
    /pro: params.outputFormat has no setting/
  )
})

test("assertValidRequest catches undeclared fields and schema violations", () => {
  const entry = recraftLike()
  const plane = { model: entry.id, prompt: { text: "A logo" }, media: {}, settings: {} }
  const withExtra = recraftLike({
    workflows: [{ ...entry.workflows[0], body: ({ body }) => ({ ...body, style: "x" }) }, entry.workflows[1]],
  })
  assert.throws(() => assertValidRequest(withExtra, plane), /fails the schema|undeclared/)
  const tooLong = recraftLike({
    workflows: [{ ...entry.workflows[0], prompt: { required: true } }, entry.workflows[1]],
  })
  assert.throws(
    () => assertValidRequest(tooLong, { ...plane, prompt: { text: "x".repeat(10001) } }),
    /fails the schema/
  )
})

// --- Routing and validation -------------------------------------------------------

const item = (role, n, kind) => ({ id: `${role}-${n}`, role, kind, url: `https://cdn.example.com/${role}-${n}.png` })

test("routing follows the input mode and the attachments", () => {
  const plane = (media, inputMode) => ({ inputMode, media, settings: {} })
  assert.equal(resolveWorkflow(seedance25, plane({})).id, "text-to-video")
  assert.equal(resolveWorkflow(seedance25, plane({ start: [item("start", 0)] })).id, "image-to-video")
  assert.equal(resolveWorkflow(seedance25, plane({ reference: [item("reference", 0)] })).id, "reference-to-video")
  assert.equal(resolveWorkflow(seedance25, plane({ source: [item("source", 0)] }, "extend")).id, "video-extend")
  assert.throws(() => resolveWorkflow(seedance25, plane({}, "nope")), /Unknown input mode/)
  assert.throws(() => resolveWorkflow(seedance25, plane({ start: [item("start", 0)] }, "references")), /not supported/)
  assert.throws(
    () => resolveWorkflow(seedance25, plane({ start: [item("start", 0)], audio: [item("audio", 0)] })),
    /frames or references/
  )
  assert.equal(findWorkflow(seedance25, plane({}, "references")).id, "reference-to-video")
  assert.equal(findWorkflow(seedance25Edit, plane({})).id, "video-edit")
})

test("settings exist only in the workflows that send them", () => {
  const keys = (scope) => settingsFor(seedance25, scope).map(([key]) => key)
  assert.deepEqual(keys({ workflow: "image-to-video" }), ["duration", "resolution", "generateAudio", "bitrateMode"])
  assert.ok(keys({ workflow: "text-to-video" }).includes("outputFormat"))
  assert.ok(!keys({ inputMode: "references" }).includes("outputFormat"))
  assert.ok(keys({ inputMode: "references" }).includes("aspectRatio"))
  assert.ok(!keys({ inputMode: "extend" }).includes("aspectRatio"))
  const i2v = seedance25.workflows.find((w) => w.id === "image-to-video")
  assert.deepEqual(normalizeSettings(seedance25, { duration: 99, aspectRatio: "9:16" }, i2v), {
    duration: 30,
    resolution: "720p",
    generateAudio: true,
    bitrateMode: "high",
  })
})

test("parseSettings drops unknown keys and rejects invalid values", () => {
  const parsed = parseSettings(seedance25, { duration: 8, bogus: "x", resolution: "1080p" })
  assert.equal(parsed.duration, 8)
  assert.equal(parsed.resolution, "1080p")
  assert.ok(!("bogus" in parsed))
  assert.throws(() => parseSettings(seedance25, { resolution: "8k" }), /resolution/i)
})

test("toPlatform refuses client paths, unknown and hidden models", () => {
  const plane = { model: "seedance-2.5", prompt: { text: "x" }, media: {}, settings: {} }
  assert.throws(() => toPlatform({ ...plane, path: "bytedance/seedance-2.5/text-to-video" }), /catalog/)
  assert.throws(() => toPlatform({ ...plane, model: "made-up" }), /Unknown model/)
  for (const id of UNVERIFIED_MODEL_IDS) assert.throws(() => toPlatform({ ...plane, model: id }), /Unknown model/)
  const resolved = resolvePlane({ ...plane, settings: { aspectRatio: "9:16", bogus: 1 } })
  assert.equal(resolved.workflow.id, "text-to-video")
  assert.equal(resolved.settings.aspectRatio, "9:16")
  assert.ok(!("bogus" in resolved.settings))
})

// --- Index ---------------------------------------------------------------------------

test("the picker hides Template-only entries and filters by tab", () => {
  assert.ok(MODELS.every((m) => !UNVERIFIED_MODEL_IDS.has(m.id) && m.status !== "template-only"))
  assert.equal(INSTALLED.length - MODELS.length, INSTALLED.filter((m) => UNVERIFIED_MODEL_IDS.has(m.id) || m.status === "template-only").length)
  assert.throws(() => getModel("dop"), /Unknown model/)
  assert.equal(defaultModel()?.id, "seedance-2.5")
  const edit = modelsForSurface("video", "edit").map((m) => m.id)
  assert.ok(edit.includes("seedance-2.5-edit") && !edit.includes("seedance-2.5"))
  assert.ok(modelsForSurface("video", "create").some((m) => m.id === "seedance-2.5"))
  assert.ok(modelsForSurface("image").every((m) => m.surface === "image"))
})

test("every installed contract entry passes the harness", () => {
  for (const entry of MODELS.filter(isCatalogEntry)) {
    const samples = checkSamples(entry)
    assert.deepEqual(uncoveredWorkflows(entry, samples), [], entry.id)
  }
})

test("unconverted template entries are listed until their family agent converts them", (t) => {
  const legacy = INSTALLED.filter((m) => !isCatalogEntry(m)).map((m) => m.id)
  if (legacy.length) t.diagnostic(`unconverted: ${legacy.join(", ")}`)
  for (const entry of INSTALLED.filter(isCatalogEntry))
    if (entry.status === "template-only") assert.ok(!MODELS.includes(entry))
})

// --- Schema files ------------------------------------------------------------------

test("every docs and console schema compiles", () => {
  assert.equal(DOCS_SCHEMAS.records.length, 84)
  const ids = knownEndpointIds()
  assert.ok(ids.size >= 83)
  for (const id of ids) assert.equal(typeof validatorFor(id), "function", id)
})

test("console schemas: the 8 ids are either imported or listed as unavailable", () => {
  const imported = CONSOLE_SCHEMAS.records.map((r) => r.endpointId)
  const unavailable = CONSOLE_SCHEMAS.unavailable.map((u) => u.endpointId)
  assert.deepEqual([...imported, ...unavailable].sort(), [...CONSOLE_IDS].sort())
  for (const record of CONSOLE_SCHEMAS.records) {
    assert.equal(record.docsUrl, `https://open.higgsfield.ai/models/${record.endpointId}/playground`)
    assert.equal(record.endpointUrl, `https://api.higgsfield.ai/${record.endpointId}`)
    assert.deepEqual(record.properties, Object.keys(record.schema.properties))
    assert.ok(!DOCS_SCHEMAS.records.some((r) => r.endpointId === record.endpointId), "console ids are not in the docs")
  }
})

test("samplePlanes covers every enum value and both range ends", () => {
  const samples = samplePlanes(seedance25).filter((s) => s.workflow === "text-to-video")
  const seen = (key) => new Set(samples.map((s) => s.plane.settings[key]).filter((v) => v !== undefined))
  assert.deepEqual([...seen("aspectRatio")].sort(), [...seedance25.settings.aspectRatio.values].sort())
  assert.ok(seen("duration").has(4) && seen("duration").has(30))
  assert.ok(seen("outputFormat").has("mov"))
})

test("no user-visible catalog copy names Higgsfield (brief §1d)", () => {
  for (const entry of INSTALLED) {
    const visible = [
      entry.label,
      entry.description,
      entry.bestFor,
      ...(entry.aliases ?? []),
      ...(entry.badges ?? []),
      ...(entry.mediaModes ?? []).map((mode) => mode.label),
      ...entry.workflows.map((workflow) => workflow.label),
      ...Object.values(entry.settings).flatMap((field) => [
        field.label ?? "",
        field.description ?? "",
        ...Object.values(field.labels ?? {}),
      ]),
    ]
    for (const text of visible)
      assert.doesNotMatch(String(text), /higgsfield/i, `${entry.id}: ${text}`)
  }
})
