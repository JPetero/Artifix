// Catalog coverage (Phase 4): the picker reaches every documented v1 workflow
// (84 docs workflows minus Soul ID training, decisions 13.9) plus the
// console-documented ids we imported (decisions 13.10), each from exactly one
// entry, and every request the entries can build validates against its schema.
import assert from "node:assert/strict"
import test from "node:test"

import {
  CONSOLE_SCHEMAS,
  DOCS_SCHEMAS,
  checkSamples,
  enumerateWorkflows,
  isProviderEntry,
  providerRecord,
  uncoveredWorkflows,
} from "./catalog-harness.mjs"

const {
  MODELS,
  RENAMED_MODEL_IDS,
  UNVERIFIED_MODEL_IDS,
  defaultModel,
  entryTabs,
  generatorTabs,
  getModel,
  isCatalogEntry,
  modelsForSurface,
  resolveModelId,
} = await import("../generation/catalog/index.ts")
const { MODELS: INSTALLED } = await import(
  "../generation/catalog/models.generated.ts"
)
const { findWorkflow, settingsFor } = await import(
  "../generation/catalog/mappers.ts"
)
const {
  explicitTabModes,
  groupMedia,
  missingTabInput,
  resolveInputMode,
  tabModes,
} = await import("../generation/catalog/media-inputs.ts")
const { resolvePlane } = await import("../generation/to-platform.ts")
const { LOOKUP_ENDPOINTS } = await import("../generation/lookups.ts")
const { parseLookupItems } = await import("../generation/lookup-items.ts")

const DOCUMENTED = new Set(
  DOCS_SCHEMAS.records.flatMap((r) => (r.endpointId ? [r.endpointId] : []))
)
const IMPORTED = new Set(CONSOLE_SCHEMAS.records.map((r) => r.endpointId))
const UNAVAILABLE = CONSOLE_SCHEMAS.unavailable.map((u) => u.endpointId)

/**
 * endpointId → ids of the public Higgsfield entries that can send it.
 * Direct-provider entries (decision 13.33) have their own records and
 * tests (tests/catalog-providers.test.mjs).
 */
function producedBy() {
  const out = new Map()
  for (const entry of MODELS.filter((e) => !isProviderEntry(e)))
    for (const { path } of enumerateWorkflows(entry)) {
      const ids = out.get(path) ?? new Set()
      ids.add(entry.id)
      out.set(path, ids)
    }
  return out
}

const sorted = (set) => [...set].sort()

test("the documented v1 set is the 84 docs workflows minus Soul ID training", () => {
  assert.equal(DOCS_SCHEMAS.records.length, 84)
  const training = DOCS_SCHEMAS.records.filter((r) => !r.endpointId)
  assert.deepEqual(
    training.map((r) => r.docsUrl),
    ["https://docs.higgsfield.ai/docs/models/soul-id/create-character"]
  )
  assert.equal(DOCUMENTED.size, 83)
})

test("the picker reaches exactly the documented v1 workflows plus the imported console ids", () => {
  const produced = producedBy()
  const expected = new Set([...DOCUMENTED, ...IMPORTED])
  assert.equal(IMPORTED.size, 6)
  assert.deepEqual(sorted(produced.keys()), sorted(expected))
  for (const id of UNAVAILABLE)
    assert.ok(!produced.has(id), `${id} is unavailable and must stay out`)
})

test("every endpoint belongs to exactly one picker entry", () => {
  for (const [path, ids] of producedBy())
    assert.equal(ids.size, 1, `${path} is sent by ${[...ids].join(", ")}`)
})

test("entry ids are unique and every public entry follows the contract", () => {
  const ids = INSTALLED.map((e) => e.id)
  assert.equal(new Set(ids).size, ids.length, "duplicate installed ids")
  for (const entry of MODELS) {
    assert.ok(isCatalogEntry(entry), `${entry.id} is not a contract entry`)
    assert.ok(
      entry.status === "live" || entry.status === "console",
      `${entry.id}: ${entry.status}`
    )
    if (isProviderEntry(entry))
      for (const w of entry.workflows) assert.ok(providerRecord(w.path), w.path)
    else if (entry.status === "console")
      for (const w of entry.workflows) assert.ok(IMPORTED.has(w.path), w.path)
    else
      for (const w of entry.workflows) assert.ok(DOCUMENTED.has(w.path), w.path)
  }
})

test("template-only and unverified entries never reach the picker or the server", () => {
  const hidden = INSTALLED.filter((e) => !MODELS.includes(e))
  assert.deepEqual(
    sorted(new Set(hidden.map((e) => e.id))),
    ["dop", "flux-2", "flux-3", "seedance-2-fast", "seedance-2-mini"]
  )
  for (const entry of hidden) {
    assert.ok(
      UNVERIFIED_MODEL_IDS.has(entry.id) || entry.status === "template-only",
      entry.id
    )
    assert.throws(() => getModel(entry.id), /Unknown model/)
    assert.equal(resolveModelId(entry.id), undefined)
  }
})

// Every produced request validates (ajv against the endpoint's complete
// schema, no undeclared field, media and prompt rules), and no workflow is
// left without a sample.
for (const entry of MODELS)
  test(`${entry.id}: every workflow builds schema-valid requests`, () => {
    const samples = checkSamples(entry)
    assert.deepEqual(uncoveredWorkflows(entry, samples), [])
  })

// --- Picker tabs (model-catalog §4.1, decisions 13.7, 13.9, 13.10) ------------

const ids = (list) => list.map((e) => e.id)

test("surfaces and tabs: Image has Create and Edit, Video has all three, Audio the ElevenLabs models", () => {
  assert.deepEqual(generatorTabs("image"), ["create", "edit"])
  assert.deepEqual(generatorTabs("video"), ["create", "edit", "motion"])
  // Decision 13.33: hidden at runtime while ELEVENLABS_API_KEY is unset.
  assert.deepEqual(ids(modelsForSurface("audio")), ["elevenlabs-tts", "elevenlabs-sound-effects", "elevenlabs-music"])
  assert.deepEqual(generatorTabs("audio"), ["create"])
  assert.equal(defaultModel()?.id, "seedance-2.5")
  assert.equal(modelsForSurface("image")[0]?.id, "soul-2")
})

test("Image picker: the §4.1 entries plus Ads Studio and the console imports", () => {
  assert.deepEqual(ids(modelsForSurface("image", "create")), [
    "soul-2",
    "soul-cinema",
    "soul-standard",
    "ai-influencer",
    "marketing-studio-image",
    "ads-studio",
    "grok-imagine-2",
    "ideogram-4",
    "qwen-image-3",
    "recraft-4.1",
    "recraft-4.1-utility",
    "z-image-turbo",
    // Direct providers (decision 13.33), after every Higgsfield model.
    "nano-banana-2.1",
    "nano-banana-pro",
    "gpt-image-2",
    "gpt-image-2.5",
    "seedream-5-pro",
    "seedream-5-flash",
  ])
  assert.deepEqual(ids(modelsForSurface("image", "edit")), [
    "soul-2-image-to-image",
    "marketing-studio-image",
    "grok-imagine-2",
    "ideogram-4",
    "qwen-image-3",
    "nano-banana-2.1",
    "nano-banana-pro",
    "gpt-image-2",
    "gpt-image-2.5",
    "seedream-5-pro",
    "seedream-5-flash",
  ])
})

test("Video picker: Create Video follows §4.1 order, Kling 4.0 after Seedance 2.0", () => {
  assert.deepEqual(ids(modelsForSurface("video", "create")), [
    "seedance-2.5",
    "seedance-2",
    "kling-4",
    "kling-3",
    "kling-3-turbo",
    "kling-2.6",
    "kling-2.5",
    "kling-o3",
    "kling-omni",
    "wan-3",
    "wan-3-prime",
    "wan-2.7",
    "wan-2.6",
    "happy-horse-1.1",
    "happy-horse-1",
    "cinema-studio-4",
    "grok-imagine-video-1.5",
    "minimax-h3",
    "minimax-hailuo-2.3",
    "ltx-2.5-fast",
    "ltx-2.5-pro",
    "pixverse-6",
  ])
  assert.deepEqual(ids(modelsForSurface("video", "edit")), [
    "seedance-2.5-edit",
    "kling-o3-edit",
    "kling-omni-edit",
    "kling-4",
    "genjutsu",
  ])
  assert.deepEqual(ids(modelsForSurface("video", "motion")), [
    "kling-3-motion-control",
    "kling-2.6-motion-control",
    "genjutsu",
  ])
})

const PROMPT = "A slow dolly shot of a lighthouse at dawn, waves below"

test("in every tab, a bare prompt routes to a workflow of that tab", () => {
  for (const entry of MODELS)
    for (const tab of entryTabs(entry)) {
      const inputMode = resolveInputMode(entry, [], { tab })
      const allowed = new Set(tabModes(entry, tab).map((m) => m.id))
      const workflow = findWorkflow(entry, { inputMode, media: {}, settings: {} })
      assert.ok(workflow, `${entry.id}@${tab}`)
      if (allowed.size)
        assert.ok(
          allowed.has(workflow.mode),
          `${entry.id}@${tab} routed to ${workflow.id} (${workflow.mode})`
        )
      // The Edit tab never runs a media-less request: the tab rule refuses
      // it before routing, whatever workflow a bare prompt would reach.
      if (tab === "edit")
        assert.match(missingTabInput(entry, tab, []) ?? "", /^Add /, entry.id)
      else assert.equal(missingTabInput(entry, tab, []), null, entry.id)
      // Either it builds, or it names the missing input; never a stray path.
      try {
        const { request } = resolvePlane({
          model: entry.id,
          ...(inputMode ? { inputMode } : {}),
          prompt: { text: PROMPT },
          media: {},
          settings: {},
        })
        assert.equal(request.path, workflow.path, `${entry.id}@${tab}`)
      } catch (error) {
        assert.match(
          error.message,
          /^(Add |Choose )/,
          `${entry.id}@${tab}: ${error.message}`
        )
      }
    }
})

test("an explicit mode choice exists only where attachments cannot decide", () => {
  const explicit = []
  for (const entry of MODELS)
    for (const tab of entryTabs(entry))
      if (explicitTabModes(entry, tab).length)
        explicit.push(
          `${entry.id}@${tab}:${explicitTabModes(entry, tab)
            .map((m) => m.id)
            .join("+")}`
        )
  assert.deepEqual(explicit, [
    "marketing-studio-image@create:references+preset",
    "marketing-studio-image@edit:references+preset",
    "genjutsu@edit:object-swap+restyle",
  ])

  const genjutsu = getModel("genjutsu")
  const media = [
    { id: "s", role: "source", kind: "video", url: "https://cdn.example.com/s.mp4" },
    { id: "r", role: "reference", kind: "image", url: "https://cdn.example.com/r.png" },
  ]
  assert.equal(resolveInputMode(genjutsu, media, { tab: "motion" }), "motion-transfer")
  assert.equal(resolveInputMode(genjutsu, media, { tab: "edit" }), "object-swap")
  assert.equal(
    resolveInputMode(genjutsu, media, { tab: "edit", chosen: "restyle" }),
    "restyle"
  )
  // A choice outside the tab is ignored.
  assert.equal(
    resolveInputMode(genjutsu, media, { tab: "edit", chosen: "motion-transfer" }),
    "object-swap"
  )
  const kling4 = getModel("kling-4")
  assert.equal(resolveInputMode(kling4, [], { tab: "edit" }), "edit")
  assert.equal(resolveInputMode(kling4, [], { tab: "create" }), "frames")
  assert.equal(
    findWorkflow(kling4, {
      inputMode: resolveInputMode(kling4, media.slice(0, 1), { tab: "edit" }),
      media: groupMedia(media.slice(0, 1)),
      settings: {},
    })?.id,
    "video-edit"
  )
})

test("every lookup a picker entry uses is proxied by our server", () => {
  const sources = new Set()
  for (const entry of MODELS)
    for (const [, field] of settingsFor(entry))
      if (field.type === "lookup") sources.add(field.source)
  for (const entry of MODELS)
    for (const workflow of entry.workflows)
      for (const [, field] of settingsFor(entry, { workflow: workflow.id }))
        if (field.type === "lookup") sources.add(field.source)
  assert.deepEqual(sorted(sources), [
    "elevenlabs-voices",
    "genjutsu-restyle-presets",
    "marketing-studio-presets",
    "soul-styles",
    "soul-styles-v2",
  ])
  // ElevenLabs' voices come from its own API with its key (generation/lookups.ts).
  for (const source of sources) assert.ok(LOOKUP_ENDPOINTS[source] || source === "elevenlabs-voices", source)
})

test("lookup lists keep documented display fields only", () => {
  const id = "c2143317-f28d-4c3c-a0b8-39bd547e08a7"
  assert.deepEqual(
    parseLookupItems({
      model: "higgsfield/genjutsu/restyle/v1.0",
      items: [
        { id, name: " Cel-Shaded CG Anime ", preview_url: "https://cdn.higgsfield.ai/p.webp" },
        { id, name: "Duplicate" },
        { id: "not-a-uuid", name: "Bad" },
        { id: "00000000-0000-4000-8000-000000000000", name: "", preview_url: "x" },
        { id: "00000000-0000-4000-8000-000000000001", name: "Plain", preview_url: "http://x" },
      ],
    }),
    [
      { value: id, label: "Cel-Shaded CG Anime", preview: "https://cdn.higgsfield.ai/p.webp" },
      { value: "00000000-0000-4000-8000-000000000001", label: "Plain" },
    ]
  )
  // Soul styles answer a bare array.
  assert.deepEqual(
    parseLookupItems([{ id, name: "Editorial", description: "A style." }]),
    [{ value: id, label: "Editorial" }]
  )
  assert.deepEqual(parseLookupItems(null), [])
  assert.deepEqual(parseLookupItems({ items: "x" }), [])
})

test("renamed template ids resolve to their current entries", () => {
  for (const [old, target] of Object.entries(RENAMED_MODEL_IDS)) {
    assert.throws(() => getModel(old), /Unknown model/, old)
    const resolved = resolveModelId(old)
    assert.ok(resolved, old)
    const entry = getModel(resolved.model)
    if (target.inputMode)
      assert.ok(entry.mediaModes?.some((m) => m.id === target.inputMode), old)
    for (const [key, value] of Object.entries(target.settings ?? {}))
      assert.ok(entry.settings[key]?.values?.includes(value), `${old}: ${key}`)
  }
  assert.deepEqual(resolveModelId("seedance-2.5"), { model: "seedance-2.5" })
  assert.equal(resolveModelId("nano-banana"), undefined)
})
