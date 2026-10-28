import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"
import { readFileSync } from "node:fs"
import { stat } from "node:fs/promises"
import { join } from "node:path"
import { after, before, beforeEach, test } from "node:test"

import { createMockProviders } from "../scripts/mock-providers/mock.mjs"
import { PNG, SLOW, as, balance, newUser, price, startHarness } from "./generation-harness.mjs"

// Direct providers (decision 13.33) against the loopback mock, which speaks
// the documented request and response shapes: the adapters (success,
// refusal → nsfw, transient errors, timeouts), and the lifecycle on a real
// replica set (routing by provider, outputs written straight to storage,
// refunds exactly once, hidden when unconfigured, the reconciler, and a
// long-running operation polled to completion).
const ALICE = "64b000000000000000000031"
const BOB = "64b000000000000000000032"
const KEYS = { google: "mock-google-key", openai: "mock-openai-key", elevenlabs: "mock-elevenlabs-key", byteplus: "mock-byteplus-key" }
const VOICE = "mockVoiceAria01"

const mock = createMockProviders({ port: 0, log: () => {} })
const MOCK = await mock.listen()
const instant = async () => {}

let h
let lib

before(async () => {
  h = await startHarness("artifix-test-providers", {
    GOOGLE_API_KEY: KEYS.google,
    GOOGLE_API_BASE_URL: MOCK,
    OPENAI_API_KEY: KEYS.openai,
    OPENAI_API_BASE_URL: `${MOCK}/v1`,
    ELEVENLABS_API_KEY: KEYS.elevenlabs,
    ELEVENLABS_API_BASE_URL: MOCK,
    BYTEPLUS_API_KEY: KEYS.byteplus,
    BYTEPLUS_API_BASE_URL: `${MOCK}/api/v3`,
  })
  if (h.skip) return
  lib = {
    submit: await import("../lib/generations/submit.ts"),
    finalize: await import("../lib/generations/finalize.ts"),
    reconcile: await import("../lib/generations/reconcile.ts"),
    cancel: await import("../lib/generations/cancel.ts"),
    run: await import("../lib/generations/provider-run.ts"),
    storage: await import("../lib/storage/index.ts"),
    table: await import("../lib/billing/pricing-table.ts"),
    store: await import("../lib/billing/pricing-store.ts"),
    seed: await import("../lib/billing/pricing-seed.ts"),
    catalog: await import("../generation/catalog/index.ts"),
    lookups: await import("../generation/lookups.ts"),
  }
}, SLOW)

after(async () => {
  if (h && !h.skip) await h.stop()
  await mock.close()
})

beforeEach(async () => {
  mock.requests.length = 0
  if (!h || h.skip) return
  const { collections, ObjectId } = h
  await Promise.all([collections.users.deleteMany({}), collections.generations.deleteMany({}), collections.creditLedger.deleteMany({}), collections.uploads.deleteMany({}), collections.rateLimits.deleteMany({})])
  await newUser(collections, ObjectId, ALICE, { subscription: 0, topup: 100 })
  await newUser(collections, ObjectId, BOB, { subscription: 0, topup: 100 })
  price(10)
  as(ALICE)
})

function needsMongo(t) {
  if (!h || h.skip) {
    t.skip(h?.skip ?? "no harness")
    return false
  }
  return true
}

const plane = (model, prompt, settings = {}, media = {}) => ({ model, prompt: { text: prompt }, media, settings })
const doc = (id) => h.collections.generations.findOne({ _id: id })
const ledger = (id) => h.collections.creditLedger.find({ refType: "generation", refId: id }).toArray()
const submit = (p, deps = {}, userId = ALICE) => lib.submit.submitForUser(userId, p, undefined, { awaitProvider: true, ...deps })

// ---------------------------------------------------------------- adapters

test("adapters: Google, OpenAI and ElevenLabs answer bytes; refusals are nsfw", async () => {
  const { createGoogleProvider } = await import("../lib/providers/google.ts")
  const { createOpenAiProvider } = await import("../lib/providers/openai.ts")
  const { createElevenLabsProvider, listElevenLabsVoices } = await import("../lib/providers/elevenlabs.ts")
  const call = { idempotencyKey: randomUUID(), readInput: async () => ({ bytes: PNG, contentType: "image/png" }) }
  const google = createGoogleProvider({ baseUrl: MOCK, apiKey: KEYS.google, sleep: instant })
  const body = (text, extra = {}) => JSON.stringify({ model: "gemini-3-pro-image", input: [{ type: "text", text }, ...(extra.uri ? [{ type: "image", uri: extra.uri }] : [])], response_format: { type: "image", image_size: "2K" }, store: false })
  const done = await google.submit("google/gemini-3-pro-image/interactions", body("A fox", { uri: "https://cdn.example.com/a.png" }), call)
  assert.equal(done.kind, "done")
  assert.equal(done.result.status, "completed")
  assert.equal(done.result.outputs[0].contentType, "image/png")
  assert.deepEqual([...done.result.outputs[0].bytes.subarray(0, 4)], [137, 80, 78, 71])
  // The reference left inlined (the mock refuses anything else).
  assert.equal(mock.requests.at(-1).body.input[1].mime_type, "image/png")
  assert.equal(mock.requests.at(-1).body.input[1].uri, undefined)
  const blocked = await google.submit("google/gemini-3-pro-image/interactions", body("[mock:nsfw] something"), call)
  assert.deepEqual({ kind: blocked.kind, status: blocked.result.status, code: blocked.result.code }, { kind: "done", status: "nsfw", code: "safety" })
  await assert.rejects(google.submit("google/gemini-nano-banana-2.1/interactions", body("x"), call), /differs from its path/)

  const openai = createOpenAiProvider({ baseUrl: `${MOCK}/v1`, apiKey: KEYS.openai, sleep: instant })
  const image = await openai.submit("openai/gpt-image-2/images/edits", JSON.stringify({ images: [{ image_url: "https://cdn.example.com/a.png" }], prompt: "Night", model: "gpt-image-2", quality: "low", size: "1024x1024", moderation: "auto" }), call)
  assert.equal(image.result.status, "completed")
  assert.match(mock.requests.at(-1).body.images[0].image_url, /^data:image\/png;base64,/)
  const refused = await openai.submit("openai/gpt-image-2/images/generations", JSON.stringify({ prompt: "[mock:nsfw]", model: "gpt-image-2" }), call)
  assert.equal(refused.result.status, "nsfw")
  assert.equal(refused.result.code, "moderation_blocked")

  const eleven = createElevenLabsProvider({ baseUrl: MOCK, apiKey: KEYS.elevenlabs, sleep: instant })
  const speech = await eleven.submit("elevenlabs/text-to-speech", JSON.stringify({ voice_id: VOICE, text: "Hello", model_id: "eleven_v4" }), call)
  assert.equal(speech.result.outputs[0].kind, "audio")
  assert.equal(speech.result.outputs[0].contentType, "audio/wav")
  assert.equal(mock.requests.at(-1).path, `/v1/text-to-speech/${VOICE}`)
  assert.equal(mock.requests.at(-1).body.voice_id, undefined)
  const song = await eleven.submit("elevenlabs/music", JSON.stringify({ prompt: "[mock:nsfw] like a famous band", music_length_ms: 10000, model_id: "music_v2_5", output_format: "mp3_44100_128" }), call)
  assert.equal(song.result.status, "nsfw")
  assert.equal(song.result.code, "bad_prompt")
  assert.deepEqual(mock.requests.at(-1).query, { output_format: "mp3_44100_128" })
  await assert.rejects(eleven.submit("elevenlabs/text-to-speech", JSON.stringify({ voice_id: "unknownVoice", text: "Hi" }), call), (error) => error.status === 404 && error.code === "voice_not_found")
  const voices = await listElevenLabsVoices({ baseUrl: MOCK, apiKey: KEYS.elevenlabs })
  assert.deepEqual(voices[0], { value: "mockVoiceAria01", label: "Aria · american, female, young" })

  const { createBytePlusProvider } = await import("../lib/providers/byteplus.ts")
  const byteplus = createBytePlusProvider({ baseUrl: `${MOCK}/api/v3`, apiKey: KEYS.byteplus, sleep: instant })
  const seedream = (prompt, extra = {}) => JSON.stringify({ model: "dola-seedream-5-0-pro-260628", prompt, size: "1K", response_format: "b64_json", watermark: false, ...extra })
  const drawn = await byteplus.submit("byteplus/dola-seedream-5-0-pro-260628/images/generations", seedream("A lantern", { image: ["https://cdn.example.com/a.png"] }), call)
  assert.equal(drawn.result.status, "completed")
  assert.equal(drawn.result.outputs[0].contentType, "image/png")
  assert.equal(mock.requests.at(-1).path, "/api/v3/images/generations")
  assert.match(mock.requests.at(-1).body.image[0], /^data:image\/png;base64,/)
  const moderated = await byteplus.submit("byteplus/dola-seedream-5-0-pro-260628/images/generations", seedream("[mock:nsfw]"), call)
  assert.deepEqual([moderated.result.status, moderated.result.code], ["nsfw", "OutputImageSensitiveContentDetected"])
  await assert.rejects(byteplus.submit("byteplus/dola-seedream-5-0-flash-260915/images/generations", seedream("x"), call), /differs from its path/)
})

test("adapters: 429 and 5xx are retried once, a timeout never; errors carry codes, not bodies", async () => {
  const { createOpenAiProvider } = await import("../lib/providers/openai.ts")
  const { ProviderError, isProviderRefusal, providerUserMessage } = await import("../lib/providers/http.ts")
  const sleeps = []
  const openai = createOpenAiProvider({ baseUrl: `${MOCK}/v1`, apiKey: KEYS.openai, sleep: async (ms) => { sleeps.push(ms) } })
  const call = { idempotencyKey: randomUUID(), readInput: async () => { throw new Error("unused") } }
  const send = (prompt, extra = {}) => openai.submit("openai/gpt-image-2/images/generations", JSON.stringify({ prompt, model: "gpt-image-2" }), { ...call, ...extra })
  await assert.rejects(send("[mock:busy]"), (error) => error instanceof ProviderError && error.status === 429 && !String(error.message).includes("Mock"))
  assert.equal(mock.requests.filter((r) => r.body?.prompt === "[mock:busy]").length, 2)
  assert.deepEqual(sleeps, [1000])
  await assert.rejects(send("[mock:fail]"), (error) => error.status === 500 && !isProviderRefusal(error))
  assert.equal(mock.requests.filter((r) => r.body?.prompt === "[mock:fail]").length, 2)
  // A 400 is final and keeps the provider's sentence for the tile.
  const invalid = await send("[mock:invalid]").catch((error) => error)
  assert.equal(mock.requests.filter((r) => r.body?.prompt === "[mock:invalid]").length, 1)
  assert.ok(isProviderRefusal(invalid))
  assert.match(providerUserMessage(invalid), /validation error/)
  // The call's deadline bounds the attempt; a timeout is not resent.
  const slow = await send("[mock:slow]", { deadlineMs: 1500 }).catch((error) => error)
  assert.equal(slow.kind, "timeout")
  assert.equal(mock.requests.filter((r) => r.body?.prompt === "[mock:slow]").length, 1)
  // Bad key: our outage, never the user's fault.
  const wrong = createOpenAiProvider({ baseUrl: `${MOCK}/v1`, apiKey: "nope", sleep: instant })
  const denied = await wrong.submit("openai/gpt-image-2/images/generations", JSON.stringify({ prompt: "x", model: "gpt-image-2" }), call).catch((error) => error)
  assert.equal(denied.status, 401)
  assert.equal(providerUserMessage(denied), "Generation is unavailable right now. Try again later.")
  // Nothing listening: a network error, retried once.
  const closed = createOpenAiProvider({ baseUrl: "http://127.0.0.1:9/v1", apiKey: "x", sleep: instant })
  const unreachable = await closed.submit("openai/gpt-image-2/images/generations", JSON.stringify({ prompt: "x", model: "gpt-image-2" }), call).catch((error) => error)
  assert.equal(unreachable.kind, "network")
})

// ---------------------------------------------------------------- lifecycle

test("submit routes by provider: one claimed call, outputs written to our storage, debited once", SLOW, async (t) => {
  if (!needsMongo(t)) return
  const submitted = await submit(plane("nano-banana-2.1", "A red fox in snow", { imageSize: "2K", aspectRatio: "16:9" }))
  assert.equal(submitted.status, "queued")
  assert.equal(submitted.requestId, "")
  const run = await doc(submitted.generationId)
  assert.equal(run.platform, "google")
  assert.equal(run.status, "completed")
  assert.equal(run.modelPath, "google/gemini-nano-banana-2.1/interactions")
  assert.equal(run.hfRequestId, undefined)
  assert.equal(run.outputs.length, 1)
  const [output] = run.outputs
  assert.equal(output.kind, "image")
  assert.equal(output.contentType, "image/png")
  assert.ok(output.copiedAt)
  assert.equal(output.sourceUrl, undefined)
  assert.match(output.url, /^http:\/\/localhost:3105\/media\/u\//)
  assert.equal(output.r2Key, `u/${ALICE}/${run._id}/0.png`)
  assert.ok(output.width > 0 && output.height > 0)
  assert.ok((await stat(join(h.media, ".data", "media", ...output.r2Key.split("/")))).size > 0)
  // Exactly one provider call, to Google, with the documented body; nothing reached Higgsfield.
  assert.deepEqual(mock.requests.map((r) => `${r.provider} ${r.path}`), ["google /v1beta/interactions"])
  assert.equal(mock.requests[0].body.store, false)
  assert.deepEqual(mock.requests[0].body.response_format, { type: "image", image_size: "2K", aspect_ratio: "16:9" })
  const entries = await ledger(run._id)
  assert.deepEqual(entries.map((e) => [e.reason, e.delta]), [["generation_debit", -10]])
  assert.equal((await balance(h.collections, h.ObjectId, ALICE)).topup, 90)
  // A second claim finds nothing to do.
  assert.equal(await lib.run.startProviderRun(run._id), "skipped")
  assert.equal(mock.requests.length, 1)
})

test("a provider refusal is nsfw, refunded exactly once, and never retried", SLOW, async (t) => {
  if (!needsMongo(t)) return
  const blocked = await submit(plane("gpt-image-2", "[mock:nsfw] a scene", { quality: "low" }))
  const run = await doc(blocked.generationId)
  assert.equal(run.status, "nsfw")
  assert.equal(run.error, "Blocked by content filter. Credits refunded.")
  assert.equal(run.outputs.length, 0)
  // Every later finalizer finds it closed.
  assert.equal(await lib.run.startProviderRun(run._id), "skipped")
  await lib.finalize.finalizeGeneration({ generationId: run._id })
  await lib.reconcile.reconcile({ staleRunningMs: 0, recheckMs: 0 })
  const entries = await ledger(run._id)
  assert.deepEqual(entries.map((e) => e.reason).sort(), ["generation_debit", "generation_refund"])
  assert.equal((await balance(h.collections, h.ObjectId, ALICE)).topup, 100)
  assert.equal(mock.requests.length, 1)
})

test("transient and definite provider failures fail the run and refund it", SLOW, async (t) => {
  if (!needsMongo(t)) return
  const down = await submit(plane("nano-banana-pro", "[mock:fail] a castle"), { provider: { provider: (await import("../lib/providers/google.ts")).createGoogleProvider({ baseUrl: MOCK, apiKey: KEYS.google, sleep: instant }) } })
  const failed = await doc(down.generationId)
  assert.equal(failed.status, "failed")
  assert.equal(failed.error, "Could not reach the generation service. Try again in a moment. Credits refunded.")
  const invalid = await submit(plane("elevenlabs-sound-effects", "[mock:invalid] thunder", { duration: 3 }))
  const refused = await doc(invalid.generationId)
  assert.equal(refused.status, "failed")
  assert.match(refused.error, /^Mock validation error: a parameter is invalid\. Credits refunded\.$/)
  assert.equal((await balance(h.collections, h.ObjectId, ALICE)).topup, 100)
})

test("GPT Image edit: an owned reference is read from our storage and sent inline", SLOW, async (t) => {
  if (!needsMongo(t)) return
  const storage = lib.storage.getStorage()
  const id = randomUUID()
  const stored = await storage.putBytes({ key: `u/${ALICE}/uploads/${id}.png`, bytes: PNG })
  await h.collections.uploads.insertOne({ _id: id, userId: ALICE, kind: "image", publicUrl: stored.url, key: stored.key, contentType: "image/png", bytes: stored.bytes, status: "complete", createdAt: new Date() })
  const submitted = await submit(plane("gpt-image-2", "Turn it into a night scene", { quality: "medium", size: "1024x1536" }, { reference: [{ id, url: stored.url, role: "reference", kind: "image" }] }))
  const run = await doc(submitted.generationId)
  assert.equal(run.status, "completed")
  assert.equal(run.modelPath, "openai/gpt-image-2/images/edits")
  // The stored body keeps our URL; the provider got a data URL.
  assert.deepEqual(JSON.parse(run.submission.body).images, [{ image_url: stored.url }])
  assert.match(mock.requests[0].body.images[0].image_url, /^data:image\/png;base64,/)
  assert.equal(mock.requests[0].path, "/v1/images/edits")
  // Another user's reference is refused before anything is charged or sent.
  as(BOB)
  await assert.rejects(submit(plane("gpt-image-2", "Steal", {}, { reference: [{ id, url: stored.url, role: "reference", kind: "image" }] }), {}, BOB), /no longer in your library/)
  assert.equal(mock.requests.length, 1)
})

test("Seedream through BytePlus: stored as ours, refusals refunded", SLOW, async (t) => {
  if (!needsMongo(t)) return
  const drawn = await submit(plane("seedream-5-flash", "A paper boat on a pond", { size: "1.5K" }))
  const run = await doc(drawn.generationId)
  assert.equal(run.platform, "byteplus")
  assert.equal(run.status, "completed")
  assert.equal(run.outputs[0].r2Key, `u/${ALICE}/${run._id}/0.png`)
  assert.equal(mock.requests[0].body.response_format, "b64_json")
  const blocked = await submit(plane("seedream-5-pro", "[mock:nsfw] something"))
  const refused = await doc(blocked.generationId)
  assert.equal(refused.status, "nsfw")
  assert.equal(refused.error, "Blocked by content filter. Credits refunded.")
  assert.equal((await balance(h.collections, h.ObjectId, ALICE)).topup, 90)
})

test("ElevenLabs speech on /audio: the voice in the path, the clip stored as audio", SLOW, async (t) => {
  if (!needsMongo(t)) return
  const submitted = await submit(plane("elevenlabs-tts", "Welcome to the studio.", { voiceId: VOICE, model: "eleven_flash_v2_5" }))
  const run = await doc(submitted.generationId)
  assert.equal(run.surface, "audio")
  assert.equal(run.status, "completed")
  assert.equal(run.outputs[0].kind, "audio")
  assert.equal(run.outputs[0].contentType, "audio/wav")
  assert.equal(run.outputs[0].r2Key, `u/${ALICE}/${run._id}/0.wav`)
  assert.equal(run.outputs[0].bytes, readFileSync(new URL("./fixtures/mock-media/sample.wav", import.meta.url)).length)
  assert.equal(mock.requests[0].path, `/v1/text-to-speech/${VOICE}`)
  assert.deepEqual(mock.requests[0].body, { text: "Welcome to the studio.", model_id: "eleven_flash_v2_5" })
  // The voice list reaches the picker through the lookup route's loader.
  const options = await lib.lookups.loadLookup("elevenlabs-voices")
  assert.equal(options.length, 3)
  // The price saw the text: the stub received the trimmed prompt.
  let seen
  price((input) => {
    seen = input.prompt
    return 3
  })
  await submit(plane("elevenlabs-tts", "  Two words  ", { voiceId: VOICE }))
  assert.equal(seen, "Two words")
})

test("cancel: a provider call that started cannot be canceled; a pending one is refunded", SLOW, async (t) => {
  if (!needsMongo(t)) return
  let release
  const hanging = { id: "google", submit: () => new Promise((resolve) => { release = resolve }) }
  const pending = submit(plane("nano-banana-2.1", "Waiting"), { provider: { provider: hanging } })
  let started
  // Wait for the provider call itself too: the run is marked in_progress
  // just before submit() is called.
  for (let i = 0; i < 200 && !(started && release); i++) {
    started ??= await h.collections.generations.findOne({ status: "in_progress", platform: "google" })
    if (!started || !release) await new Promise((resolve) => setTimeout(resolve, 10))
  }
  assert.ok(started && release)
  await assert.rejects(lib.cancel.cancelForUser(ALICE, { id: started._id }), /already started/)
  release({ kind: "done", result: { status: "completed", outputs: [{ kind: "image", contentType: "image/png", bytes: PNG }], error: null } })
  await pending
  assert.equal((await doc(started._id)).status, "completed")
  // A run whose call never started (left pending_submit) is canceled and refunded.
  const fresh = await insertPending(plane("nano-banana-2.1", "Never sent"))
  const canceled = await lib.cancel.cancelForUser(ALICE, { id: fresh })
  assert.equal(canceled.status, "canceled")
  assert.equal(await lib.run.startProviderRun(fresh), "skipped")
})

/** A provider run as a crashed process leaves it: pending_submit, never sent. */
async function insertPending(p, { ageMs = 0, status = "pending_submit" } = {}) {
  const { resolvePlane } = await import("../generation/to-platform.ts")
  const resolved = resolvePlane(p)
  const now = new Date(Date.now() - ageMs)
  const id = randomUUID()
  await h.collections.generations.insertOne({
    _id: id, userId: ALICE, surface: resolved.model.surface, modelId: resolved.model.id, modelPath: resolved.request.path,
    platform: resolved.model.platform, prompt: p.prompt.text, settings: resolved.settings, media: [], status, cost: 0,
    outputs: [], isPublic: false, submission: { body: JSON.stringify(resolved.request.body), attempts: 1, lastAttemptAt: now },
    createdAt: now, updatedAt: now,
  })
  return id
}

test("reconciler: a never-sent provider run is resubmitted once; one stuck past 15 minutes is refunded", SLOW, async (t) => {
  if (!needsMongo(t)) return
  const lost = await insertPending(plane("elevenlabs-music", "A calm lo-fi beat", { duration: 20 }), { ageMs: 3 * 60_000 })
  const stuck = await insertPending(plane("nano-banana-2.1", "Stuck"), { ageMs: 16 * 60_000, status: "in_progress" })
  const summary = await lib.reconcile.reconcile({ staleRunningMs: 0, recheckMs: 0 })
  assert.equal((await doc(lost)).status, "completed")
  assert.equal((await doc(lost)).outputs[0].kind, "audio")
  assert.deepEqual(mock.requests.map((r) => r.path), ["/v1/music"])
  assert.equal((await doc(stuck)).status, "failed")
  assert.equal((await doc(stuck)).error, "The generation took too long and was stopped.")
  assert.ok(summary.timedOut >= 1 && summary.resubmitted >= 1)
})

test("a long-running provider operation is polled to completion under the same rules", SLOW, async (t) => {
  if (!needsMongo(t)) return
  const looks = []
  const async = {
    id: "google",
    submit: async () => ({ kind: "accepted", requestId: "operations/op-1" }),
    status: async (requestId) => {
      looks.push(requestId)
      return looks.length < 2
        ? { status: "in_progress", outputs: [], error: null }
        : { status: "completed", outputs: [{ kind: "image", contentType: "image/png", bytes: PNG }], error: null }
    },
  }
  const submitted = await submit(plane("nano-banana-2.1", "Long one"), { provider: { provider: async } })
  assert.equal((await doc(submitted.generationId)).hfRequestId, "operations/op-1")
  const first = await lib.finalize.finalizeGeneration({ generationId: submitted.generationId }, { provider: { provider: async } })
  assert.equal(first.status, "in_progress")
  await lib.reconcile.reconcile({ staleRunningMs: 0, recheckMs: 0, provider: { provider: async } })
  const done = await doc(submitted.generationId)
  assert.equal(done.status, "completed")
  assert.equal(done.outputs[0].r2Key, `u/${ALICE}/${done._id}/0.png`)
  assert.deepEqual(looks, ["operations/op-1", "operations/op-1"])
  // Past the hard cap a still-running operation is failed and refunded.
  const hung = { ...async, submit: async () => ({ kind: "accepted", requestId: "operations/op-2" }), status: async () => ({ status: "in_progress", outputs: [], error: null }) }
  const late = await submit(plane("nano-banana-2.1", "Never ends"), { provider: { provider: hung } })
  await h.collections.generations.updateOne({ _id: late.generationId }, { $set: { createdAt: new Date(Date.now() - 46 * 60_000) } })
  await lib.reconcile.reconcile({ recheckMs: 0, provider: { provider: hung } })
  const capped = await doc(late.generationId)
  assert.equal(capped.status, "failed")
  assert.equal(capped.error, "The generation took too long and was stopped. Credits refunded.")
})

test("an unconfigured provider hides its models and refuses crafted submits", SLOW, async (t) => {
  if (!needsMongo(t)) return
  const { docs } = lib.seed.buildPricingSeed({ results: [] }, lib.catalog.MODELS.filter((m) => m.platform), undefined)
  await lib.store.applyPricingSeed(h.collections.modelPricing, docs)
  const config = await import("../lib/providers/config.ts")
  lib.table.invalidatePricingCache()
  assert.ok((await lib.table.getPricingTable()).models["elevenlabs-tts"])
  const key = process.env.ELEVENLABS_API_KEY
  process.env.ELEVENLABS_API_KEY = ""
  h.resetEnv()
  try {
    lib.table.invalidatePricingCache()
    const table = await lib.table.getPricingTable()
    for (const id of ["elevenlabs-tts", "elevenlabs-sound-effects", "elevenlabs-music"]) assert.equal(table.models[id], undefined, id)
    assert.ok(table.models["nano-banana-2.1"])
    assert.equal(config.isModelHidden(lib.catalog.getModel("elevenlabs-tts")), true)
    assert.equal(config.visibleModels(lib.catalog.modelsForSurface("audio")).length, 0)
    await assert.rejects(submit(plane("elevenlabs-tts", "Hello", { voiceId: VOICE })), /unavailable/)
    await assert.rejects(lib.lookups.loadLookup("elevenlabs-voices", { now: Date.now() + 3_600_000 }), /unavailable/)
    assert.equal(mock.requests.length, 0)
  } finally {
    process.env.ELEVENLABS_API_KEY = key
    h.resetEnv()
    lib.table.invalidatePricingCache()
  }
})
