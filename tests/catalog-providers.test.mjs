import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { test } from "node:test"

import {
  PROVIDER_SCHEMAS,
  assertValidRequest,
  checkEntry,
  providerRecord,
  samplePlanes,
  uncoveredWorkflows,
  validatorFor,
} from "./catalog-harness.mjs"

// Direct-provider entries (decision 13.33): every request validates against
// docs/provider-model-schemas.json, before and after the adapter inlines the
// references, and the pricing seed sells exactly the provider's list prices
// under the existing policy.
const FILES = {
  "nano-banana": ["nano-banana-2.1", "nano-banana-pro"],
  "gpt-image": ["gpt-image-2", "gpt-image-2.5"],
  "elevenlabs-tts": ["elevenlabs-tts"],
  "elevenlabs-sound-effects": ["elevenlabs-sound-effects"],
  "elevenlabs-music": ["elevenlabs-music"],
  seedream: ["seedream-5-pro", "seedream-5-flash"],
}
const entries = []
for (const [file, ids] of Object.entries(FILES)) {
  const { default: models } = await import(`../generation/catalog/models/${file}.ts`)
  assert.deepEqual([models].flat().map((m) => m.id), ids, file)
  entries.push(...[models].flat())
}
const byId = Object.fromEntries(entries.map((entry) => [entry.id, entry]))

const { toPlatform, resolvePlaneFor } = await import("../generation/to-platform.ts")
const { getModel, MODELS } = await import("../generation/catalog/index.ts")
const { inlineGoogleInputs } = await import("../lib/providers/google.ts")
const { inlineOpenAiImages } = await import("../lib/providers/openai.ts")
const { splitRequest } = await import("../lib/providers/elevenlabs.ts")
const { inlineBytePlusImages, parseSeedreamResponse } = await import("../lib/providers/byteplus.ts")
const seed = await import("../lib/billing/pricing-seed.ts")
const { PROVIDER_PRICES } = await import("../lib/billing/provider-pricing.ts")
const { priceFor, isModelPriced } = await import("../lib/billing/price.ts")
const { pricingConversion } = await import("../lib/billing/pricing-policy.ts")
const { matureSettingsFor } = await import("../lib/mature/gate.ts")

const VOICE = "mockVoiceAria01"
/** Sample planes, with a voice where the entry needs one (lookups have no sample value). */
function samples(entry) {
  return samplePlanes(entry, {
    adjust: (plane) =>
      entry.settings.voiceId ? { ...plane, settings: { voiceId: VOICE, ...plane.settings } } : plane,
  })
}
const plane = (model, prompt, settings = {}, media = {}) => ({ model, prompt: { text: prompt }, media, settings })
const ref = (n) => ({ id: `r${n}`, role: "reference", kind: "image", url: `https://cdn.example.com/samples/ref-${n}.png` })
const stubReader = async () => ({ bytes: new Uint8Array([137, 80, 78, 71]), contentType: "image/png" })

test("provider records carry their sources, retrieval date and a schema per catalog path", () => {
  assert.equal(PROVIDER_SCHEMAS.retrievedAt, "2026-10-25")
  const paths = new Set(entries.flatMap((entry) => entry.workflows.map((w) => w.path)))
  assert.deepEqual([...paths].sort(), PROVIDER_SCHEMAS.records.map((r) => r.endpointId).sort())
  for (const record of PROVIDER_SCHEMAS.records) {
    assert.match(record.docsUrl, /^https:\/\//, record.endpointId)
    assert.match(record.pricing.url, /^https:\/\//, record.endpointId)
    assert.ok(validatorFor(record.endpointId), record.endpointId)
  }
  // Veo (shut down on the Gemini API) and the unpriced models are recorded as not shipped.
  assert.ok(PROVIDER_SCHEMAS.notShipped.some((n) => n.models.includes("veo-3.1-generate-preview")))
})

for (const entry of entries) {
  test(`${entry.id} matches its provider schemas`, () => checkEntry(entry))
  test(`${entry.id}: every sample plane validates`, () => {
    const list = samples(entry)
    assert.ok(list.length > 0)
    for (const sample of list) assertValidRequest(entry, sample.plane, { workflow: sample.workflow })
    assert.deepEqual(uncoveredWorkflows(entry, list), [])
  })
  test(`${entry.id}: installed, public and routed by its platform`, () => {
    assert.equal(getModel(entry.id), entry)
    assert.ok(["google", "openai", "elevenlabs", "byteplus"].includes(entry.platform))
    for (const workflow of entry.workflows) assert.ok(workflow.path.startsWith(`${entry.platform}/`))
  })
}

test("Nano Banana: prompt and references as input items, size and aspect in response_format, store off", async () => {
  const request = toPlatform(plane("nano-banana-pro", "A poster that says HELLO", { imageSize: "4K", aspectRatio: "3:4" }, { reference: [ref(0), ref(1)] }))
  assert.deepEqual(request, {
    path: "google/gemini-3-pro-image/interactions",
    body: {
      model: "gemini-3-pro-image",
      input: [
        { type: "text", text: "A poster that says HELLO" },
        { type: "image", uri: "https://cdn.example.com/samples/ref-0.png" },
        { type: "image", uri: "https://cdn.example.com/samples/ref-1.png" },
      ],
      response_format: { type: "image", image_size: "4K", aspect_ratio: "3:4" },
      store: false,
    },
  })
  // Unset aspect ratio: the model chooses; text only: one input item.
  assert.deepEqual(toPlatform(plane("nano-banana-2.1", "A fox")).body.response_format, { type: "image", image_size: "1K" })
  // The adapter's inlined form is the documented one and still validates.
  const inlined = await inlineGoogleInputs(request.body, stubReader)
  assert.deepEqual(inlined.input[1], { type: "image", mime_type: "image/png", data: "iVBORw==" })
  assert.ok(validatorFor(request.path)(inlined), JSON.stringify(validatorFor(request.path).errors))
  assert.throws(() => toPlatform(plane("nano-banana-pro", "x", {}, { reference: [0, 1, 2, 3, 4, 5, 6].map(ref) })))
})

test("GPT Image: references route to edits as images[].image_url, inlined as data URLs", async () => {
  const generate = toPlatform(plane("gpt-image-2", "A shop sign", { quality: "high", size: "1536x1024" }))
  assert.deepEqual(generate, {
    path: "openai/gpt-image-2/images/generations",
    body: { prompt: "A shop sign", model: "gpt-image-2", quality: "high", size: "1536x1024", moderation: "auto" },
  })
  const edit = toPlatform(plane("gpt-image-2", "Make it night", {}, { reference: [ref(0)] }))
  assert.equal(edit.path, "openai/gpt-image-2/images/edits")
  assert.deepEqual(edit.body.images, [{ image_url: "https://cdn.example.com/samples/ref-0.png" }])
  const inlined = await inlineOpenAiImages(edit.body, stubReader)
  assert.deepEqual(inlined.images, [{ image_url: "data:image/png;base64,iVBORw==" }])
  assert.ok(validatorFor(edit.path)(inlined))
  // Relaxed moderation is a mature-only value, like Marketing Studio Image's.
  assert.deepEqual(matureSettingsFor("gpt-image-2").map((s) => [s.key, s.standard, s.relaxed]), [["moderation", "auto", "low"]])
})

test("ElevenLabs: the voice travels as the path parameter, music asks for MP3 and milliseconds", () => {
  const speech = toPlatform(plane("elevenlabs-tts", "Hello there.", { voiceId: VOICE, model: "eleven_flash_v2_5", stability: 0.4 }))
  assert.deepEqual(speech, {
    path: "elevenlabs/text-to-speech",
    body: { voice_id: VOICE, text: "Hello there.", model_id: "eleven_flash_v2_5", voice_settings: { stability: 0.4 } },
  })
  const split = splitRequest(
    { url: (p) => `/v1/text-to-speech/${p.voice_id}`, pathParams: ["voice_id"], queryParams: ["output_format"] },
    speech.body
  )
  assert.equal(split.url, `/v1/text-to-speech/${VOICE}`)
  assert.equal("voice_id" in split.json, false)
  assert.throws(() => toPlatform(plane("elevenlabs-tts", "Hello")), /voice/i)
  assert.throws(() => splitRequest({ url: () => "/x", pathParams: ["voice_id"], queryParams: [] }, { voice_id: "../admin", text: "x" }))
  const music = toPlatform(plane("elevenlabs-music", "A calm piano piece", { duration: 45, instrumental: true }))
  assert.deepEqual(music.body, { prompt: "A calm piano piece", music_length_ms: 45000, force_instrumental: true, model_id: "music_v2_5", output_format: "mp3_44100_128" })
  const sfx = toPlatform(plane("elevenlabs-sound-effects", "Glass shattering", { duration: 2.5 }))
  assert.deepEqual(sfx.body, { text: "Glass shattering", duration_seconds: 2.5, loop: false, model_id: "eleven_text_to_sound_v2" })
})

test("Seedream: references route Pro to its edit workflow; base64 answers; moderation codes are refusals", async () => {
  const generate = toPlatform(plane("seedream-5-pro", "A lantern festival, wide 16:9", { size: "1.5K" }))
  assert.deepEqual(generate, {
    path: "byteplus/dola-seedream-5-0-pro-260628/images/generations",
    body: { model: "dola-seedream-5-0-pro-260628", prompt: "A lantern festival, wide 16:9", size: "1.5K", response_format: "b64_json", watermark: false },
  })
  const edit = resolvePlaneFor(byId["seedream-5-pro"], plane("seedream-5-pro", "Same scene at night", {}, { reference: [ref(0), ref(1)] }))
  assert.equal(edit.workflow.id, "edit")
  assert.deepEqual(edit.request.body.image, [ref(0).url, ref(1).url])
  const inlined = await inlineBytePlusImages(edit.request.body, stubReader)
  assert.deepEqual(inlined.image, ["data:image/png;base64,iVBORw==", "data:image/png;base64,iVBORw=="])
  assert.ok(validatorFor(edit.request.path)(inlined))
  assert.equal(toPlatform(plane("seedream-5-flash", "Quick draft", { watermark: true })).body.watermark, true)
  assert.throws(() => toPlatform(plane("seedream-5-flash", "x", {}, { reference: Array.from({ length: 11 }, (_, n) => ref(n)) })))
  const ok = parseSeedreamResponse({ model: "dola-seedream-5-0-pro-260628", data: [{ b64_json: "iVBORw==", size: "2048x2048", output_format: "png" }] })
  assert.deepEqual([ok.status, ok.outputs[0].contentType], ["completed", "image/png"])
  assert.equal(parseSeedreamResponse({ data: [{ b64_json: "iVBORw==" }] }).outputs[0].contentType, "image/jpeg")
  assert.equal(parseSeedreamResponse({ error: { code: "OutputImageSensitiveContentDetected.DeepFake", message: "x" } }).status, "nsfw")
  assert.equal(parseSeedreamResponse({ error: { code: "InternalServiceError", message: "x" } }).status, "failed")
})

// ---------------------------------------------------------------- pricing

const SNAPSHOT = JSON.parse(readFileSync(new URL("../docs/research/console-2026-10-24/pricing-p1.json", import.meta.url), "utf8"))
const CONSUMER = JSON.parse(readFileSync(new URL("../docs/research/higgsfield-consumer-prices.json", import.meta.url), "utf8"))
const report = seed.buildPricingSeed(SNAPSHOT, MODELS, CONSUMER)
const docOf = (id) => report.docs.find((doc) => doc.modelId === id)
const rules = {
  ...pricingConversion({ markup: 1.5, creditUsd: 0.01 }),
  models: Object.fromEntries(report.docs.map((doc) => [doc.modelId, { enabled: doc.enabled, rule: doc.rule, workflows: doc.workflows, ...(doc.reference ? { reference: doc.reference } : {}) }])),
}

test("pricing seed: every provider model is sold at its provider's list price plus the named allowance", () => {
  for (const entry of entries) {
    const doc = docOf(entry.id)
    assert.ok(doc?.enabled, entry.id)
    assert.ok(isModelPriced(entry.id, rules), entry.id)
    assert.match(doc.source, /2026-10-25/, entry.id)
    for (const workflow of entry.workflows) assert.ok(doc.workflows[workflow.id], `${entry.id}/${workflow.id}`)
    assert.ok(PROVIDER_PRICES[entry.id], entry.id)
  }
  assert.ok(!report.hidden.some((h) => byId[h.modelId]))
  // Docs rates + allowance.
  assert.deepEqual(docOf("nano-banana-pro").rule.rates.map((r) => r.usd), [0.174, 0.174, 0.28])
  assert.deepEqual(docOf("nano-banana-2.1").rule.rates.map((r) => r.usd), [0.0536, 0.0704, 0.133])
  assert.equal(docOf("gpt-image-2").workflows.generate.rates.find((r) => r.when.quality === "high" && r.when.size === "1024x1024").usd, 0.231)
  assert.equal(docOf("gpt-image-2").workflows.edit.rates.find((r) => r.when.quality === "low" && r.when.size === "1024x1536").usd, 0.065)
})

test("pricing: the 70% target where Higgsfield lists the model, else the floor; never below the floor", () => {
  // Referenced: Nano Banana Pro and GPT Image (Higgsfield subsidizes both, so the floor binds).
  assert.ok(docOf("nano-banana-pro").reference)
  assert.ok(docOf("gpt-image-2").reference)
  for (const id of ["nano-banana-2.1", "elevenlabs-tts", "elevenlabs-sound-effects", "elevenlabs-music"]) assert.equal(docOf(id).reference, undefined, id)
  // Seedream: Higgsfield's unversioned 1 credit/image; Flash's $0.018 meets the 70% target.
  const flash = priceFor("seedream-5-flash", { size: "2K" }, [], rules)
  assert.deepEqual([flash.usd, flash.credits, flash.pricedBy], [0.018, 4, "target"])
  const seedreamPro = priceFor("seedream-5-pro", { size: "2K" }, [], rules)
  assert.deepEqual([seedreamPro.usd, seedreamPro.pricedBy], [0.09, "floor"])
  assert.equal(priceFor("seedream-5-pro", { size: "1K" }, { reference: [ref(0)] }, rules).usd, 0.072)
  const pro = priceFor("nano-banana-pro", { imageSize: "4K" }, [], rules)
  assert.equal(pro.usd, 0.28)
  assert.equal(pro.hfUsd, 0.193333)
  assert.equal(pro.pricedBy, "floor")
  assert.equal(pro.credits, Math.ceil(0.28 * rules.floorCreditsPerUsd))
  const gpt = priceFor("gpt-image-2", { quality: "medium", size: "1024x1024" }, [], rules)
  assert.equal(gpt.usd, 0.073)
  assert.equal(gpt.pricedBy, "floor")
  const edit = priceFor("gpt-image-2", { quality: "medium", size: "1024x1024" }, { reference: [ref(0)] }, rules)
  assert.equal(edit.workflowId, "edit")
  assert.equal(edit.usd, 0.113)
})

test("pricing: text to speech per 1,000 characters of the prompt, sound and music per requested second", () => {
  const speech = (model, textLength) => priceFor("elevenlabs-tts", { voiceId: VOICE, model }, [], rules, { textLength })
  assert.equal(speech("eleven_v4", 1000).usd, 0.08)
  assert.equal(speech("eleven_flash_v2_5", 1000).usd, 0.04)
  assert.equal(speech("eleven_v4", 2500).usd, 0.2)
  assert.match(speech("eleven_v4", 2500).basis, /2,500 characters/)
  // Unknown length prices the shortest text (one character).
  assert.equal(priceFor("elevenlabs-tts", { voiceId: VOICE }, [], rules).usd, 0.00008)
  assert.equal(priceFor("elevenlabs-sound-effects", { duration: 10 }, [], rules).usd, 0.02)
  assert.equal(priceFor("elevenlabs-music", { duration: 60 }, [], rules).usd, 0.15)
  const music = priceFor("elevenlabs-music", { duration: 60 }, [], rules)
  assert.equal(music.credits, Math.ceil(0.15 * rules.floorCreditsPerUsd))
})

test("every provider record names the docs page its catalog entry cites", () => {
  for (const entry of entries)
    for (const workflow of entry.workflows) {
      const record = providerRecord(workflow.path)
      assert.ok(entry.sources.some((source) => source.url === record.docsUrl), `${entry.id}: ${record.docsUrl}`)
    }
})

// ---------------------------------------------------------------- env

const envSchema = await import("../lib/env-schema.ts")

test("provider keys are optional groups that never block boot; their base URLs are https in production", () => {
  for (const group of ["google", "openai", "elevenlabs", "byteplus"]) {
    assert.ok(envSchema.PROVIDER_FEATURES[group].required.length === 1, group)
    assert.ok(!envSchema.PRODUCTION_FEATURES.includes(group), group)
    for (const key of envSchema.PROVIDER_FEATURES[group].required) assert.ok(envSchema.SECRET_KEYS.includes(key), key)
  }
  const defaults = envSchema.parseServerEnv({}, "production").env
  assert.equal(defaults.GOOGLE_API_BASE_URL, "https://generativelanguage.googleapis.com")
  assert.equal(defaults.OPENAI_API_BASE_URL, "https://api.openai.com/v1")
  assert.equal(defaults.ELEVENLABS_API_BASE_URL, "https://api.elevenlabs.io")
  assert.equal(defaults.BYTEPLUS_API_BASE_URL, "https://ark.ap-southeast.bytepluses.com/api/v3")
  const mockInDev = envSchema.parseServerEnv({ GOOGLE_API_BASE_URL: "http://127.0.0.1:4020" }, "development")
  assert.equal(mockInDev.issues.length, 0)
  const mockInProd = envSchema.parseServerEnv({ OPENAI_API_BASE_URL: "http://127.0.0.1:4020/v1" }, "production")
  assert.deepEqual(mockInProd.issues.map((issue) => issue.variable), ["OPENAI_API_BASE_URL"])
  assert.equal(mockInProd.env.OPENAI_API_BASE_URL, "https://api.openai.com/v1")
  // Feature groups that boot reports do not include the providers.
  assert.ok(!envSchema.FEATURE_NAMES.some((name) => ["google", "openai", "elevenlabs", "byteplus"].includes(name)))
})
