import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"
import { after, before, beforeEach, test } from "node:test"

import { createMockProviders } from "../scripts/mock-providers/mock.mjs"
import { registerTsResolver } from "./catalog-harness.mjs"
import { PNG, SLOW, as, balance, newUser, startHarness } from "./generation-harness.mjs"

registerTsResolver()

// Token reserves (decision 13.36): GPT Image 2.5 is debited an upper bound
// at submit and settled on the usage OpenAI reports. The pure parts (the
// documented output-token formula, reserve ≥ actual for every combination,
// the "up to" label) and the lifecycle on a real replica set with the real
// pricing seed (settle refunds exactly once, duplicate completions, the
// over-reserve alert, the admin waiver).

const ALICE = "64b000000000000000000041"
const ADMIN = "64b000000000000000000042"
const mock = createMockProviders({ port: 0, log: () => {} })
const MOCK = await mock.listen()

const price = await import("../lib/billing/price.ts")
const { GPT_IMAGE_2_5_RESERVE } = await import("../lib/billing/provider-pricing.ts")
const { costLabel } = await import("../lib/billing/price-label.ts")
const { priceText } = await import("../components/generator/logic.ts")
const { parseUsage } = await import("../lib/providers/openai.ts")
const { actualCost } = await import("../lib/generations/settle.ts")

const QUALITIES = ["low", "medium", "high", "xhigh", "max"]
const SIZES = ["1024x1024", "1536x1024", "1024x1536"]
const POLICY = { markup: 1.5, creditUsd: 0.01, targetShare: 0.7, floorCreditsPerUsd: 178.71 }
const rules = {
  ...POLICY,
  models: {
    "gpt-image-2.5": {
      enabled: true,
      rule: GPT_IMAGE_2_5_RESERVE,
      reference: { source: "test", points: [{ when: {}, usdPerUnit: 0.048333 }] },
    },
  },
}

test("output tokens follow the docs' calculator (1024×1024: 196 / 439 / 1,756 / 3,122 / 7,024)", () => {
  const patches = GPT_IMAGE_2_5_RESERVE.outputPatches
  assert.deepEqual(
    QUALITIES.map((q) => price.gptImageOutputTokens(patches[q], 1024, 1024)),
    [196, 439, 1756, 3122, 7024]
  )
  // Non-square sizes: the short side's patches are scaled and rounded half to even.
  assert.equal(price.gptImageOutputTokens(16, 1536, 1024), price.gptImageOutputTokens(16, 1024, 1536))
  assert.equal(price.gptImageOutputTokens(48, 1536, 1024), Math.ceil((48 * 32 * (2e6 + 1536 * 1024)) / 4e6))
  // GPT Image 2's own patches give the guide's 1024×1024 high figure for that model.
  assert.equal(price.gptImageOutputTokens(96, 1024, 1024), 7024)
})

/** The usage a request could really report: the formula's output, the prompt at one token per UTF-8 byte (the worst case), references at the bound or below. */
function worstActual(quality, size, prompt, references) {
  const [w, h] = size.split("x").map(Number)
  return {
    textInput: new TextEncoder().encode(prompt).length + 50,
    imageInput: references * 8000,
    imageOutput: price.gptImageOutputTokens(GPT_IMAGE_2_5_RESERVE.outputPatches[quality], w, h),
    textOutput: 128,
  }
}

test("the reserve covers the actual cost for every quality × size × references × prompt", () => {
  const prompts = ["A fox", "a".repeat(4000), "東京の夜景、ネオンと雨".repeat(40), "🦊🌧️".repeat(300)]
  for (const quality of QUALITIES)
    for (const size of SIZES)
      for (const references of [0, 1, 4])
        for (const prompt of prompts) {
          const media = Array.from({ length: references }, () => ({ role: "reference", kind: "image" }))
          const quote = price.priceFor("gpt-image-2.5", { quality, size }, media, rules, {
            workflowId: references ? "edit" : "generate",
            textLength: prompt.length,
          })
          assert.ok(quote?.upTo, `${quality} ${size}`)
          const reserve = { usd: quote.usd, tokens: quote.tokens, usdPerMillion: GPT_IMAGE_2_5_RESERVE.usdPerMillion, policy: POLICY, hfUsd: quote.hfUsd }
          const actual = actualCost(reserve, worstActual(quality, size, prompt, references))
          assert.ok(actual.usd <= quote.usd, `${quality} ${size} refs=${references} len=${prompt.length}: $${actual.usd} > $${quote.usd}`)
          assert.ok(actual.credits <= quote.credits, `${quality} ${size}: ${actual.credits} > ${quote.credits}`)
        }
})

test("the price reads “up to N”; the picker's from-price is the cheapest quality", () => {
  const quote = price.priceFor("gpt-image-2.5", { quality: "high", size: "1024x1024" }, [], rules, { textLength: 40 })
  const state = { status: "ready", credits: quote.credits, waived: false, estimated: false, upTo: true }
  assert.equal(costLabel(state), `✦ up to ${quote.credits}`)
  assert.equal(priceText(state), `up to ${quote.credits}`)
  assert.equal(priceText({ ...state, waived: true }), "Free (admin)")
  const from = price.fromPrice("gpt-image-2.5", rules)
  const low = price.priceFor("gpt-image-2.5", { quality: "low", size: "1024x1024" }, [], rules, { workflowId: "generate" })
  assert.equal(from.credits, low.credits)
})

test("usage parsing: the documented fields; missing output details count as image tokens", () => {
  assert.deepEqual(
    parseUsage({ input_tokens: 70, input_tokens_details: { text_tokens: 20, image_tokens: 50 }, output_tokens: 1756, output_tokens_details: { image_tokens: 1700, text_tokens: 56 }, total_tokens: 1826 }),
    { textInput: 20, imageInput: 50, imageOutput: 1700, textOutput: 56 }
  )
  assert.deepEqual(parseUsage({ input_tokens: 30, output_tokens: 439 }), { textInput: 30, imageInput: 0, imageOutput: 439, textOutput: 0 })
  assert.equal(parseUsage(undefined), null)
  assert.equal(parseUsage({ input_tokens: -1, output_tokens: 3 }), null)
})

// ---------------------------------------------------------------- lifecycle

let h
let lib

before(async () => {
  h = await startHarness(
    "artifix-test-token-reserve",
    { OPENAI_API_KEY: "mock-openai-key", OPENAI_API_BASE_URL: `${MOCK}/v1` },
    { realPricing: true }
  )
  if (h.skip) return
  lib = {
    submit: await import("../lib/generations/submit.ts"),
    run: await import("../lib/generations/provider-run.ts"),
    settle: await import("../lib/generations/settle.ts"),
    storage: await import("../lib/storage/index.ts"),
    table: await import("../lib/billing/pricing-table.ts"),
    store: await import("../lib/billing/pricing-store.ts"),
    seed: await import("../lib/billing/pricing-seed.ts"),
    catalog: await import("../generation/catalog/index.ts"),
  }
  const { docs } = lib.seed.buildPricingSeed({ results: [] }, lib.catalog.MODELS.filter((m) => m.platform), undefined)
  await lib.store.applyPricingSeed(h.collections.modelPricing, docs)
  lib.table.invalidatePricingCache()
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
  await newUser(collections, ObjectId, ALICE, { subscription: 5, topup: 1000 })
  await newUser(collections, ObjectId, ADMIN, { subscription: 0, topup: 0 }, { role: "admin" })
  as(ALICE)
})

function needsMongo(t) {
  if (!h || h.skip) {
    t.skip(h?.skip ?? "no harness")
    return false
  }
  return true
}

const plane = (prompt, settings = {}, media = {}) => ({ model: "gpt-image-2.5", prompt: { text: prompt }, media, settings })
const doc = (id) => h.collections.generations.findOne({ _id: id })
const ledger = (id) => h.collections.creditLedger.find({ refType: "generation", refId: { $in: [id, `${id}:subscription`, `${id}:topup`] } }).sort({ createdAt: 1, _id: 1 }).toArray()
const submit = (p, userId = ALICE) => lib.submit.submitForUser(userId, p, undefined, { awaitProvider: true })
const total = async (id) => {
  const credits = await balance(h.collections, h.ObjectId, id)
  return credits.subscription + credits.topup
}

test("a completed run settles: the unused reserve comes back once, to the buckets it came from", SLOW, async (t) => {
  if (!needsMongo(t)) return
  const submitted = await submit(plane("A lighthouse at dusk, oil painting", { quality: "high", size: "1024x1024", variant: "sunburst" }))
  const run = await doc(submitted.generationId)
  assert.equal(run.status, "completed")
  assert.equal(JSON.parse(run.submission.body).model, "gpt-image-2.5-sunburst")
  assert.ok(run.reservedCredits > 0)
  assert.equal(run.listCost, run.reservedCredits)
  assert.ok(run.settledAt instanceof Date)
  assert.deepEqual(run.usage.imageOutput, 1756)
  assert.ok(run.actualCredits < run.reservedCredits, `${run.actualCredits} < ${run.reservedCredits}`)
  assert.equal(run.cost, run.actualCredits)
  // The 5 plan credits went first, then the packs; the settle refills the pack bucket first.
  const entries = await ledger(run._id)
  const debit = entries.filter((e) => e.reason === "generation_debit").reduce((sum, e) => sum - e.delta, 0)
  const settle = entries.filter((e) => e.reason === "generation_settle")
  assert.equal(debit, run.reservedCredits)
  assert.equal(settle.reduce((sum, e) => sum + e.delta, 0), run.reservedCredits - run.actualCredits)
  assert.equal(entries.filter((e) => e.reason === "generation_debit").length, 2)
  assert.equal(settle[0].bucket, "topup")
  assert.equal(await total(ALICE), 1005 - run.actualCredits)

  // A duplicate completion (the same answer again, or a second settle) changes nothing.
  assert.deepEqual(await lib.settle.settleTokenReserve(run._id, run.usage), { kind: "skipped", reason: "already settled" })
  const again = await lib.run.settleProviderResult(await doc(run._id), { status: "completed", outputs: [{ kind: "image", contentType: "image/png", bytes: PNG }], error: null, usage: run.usage })
  assert.equal(again, false)
  assert.equal((await ledger(run._id)).length, entries.length)
  assert.equal(await total(ALICE), 1005 - run.actualCredits)
})

test("an edit reserves the reference bound and refunds what the references did not use", SLOW, async (t) => {
  if (!needsMongo(t)) return
  const storage = lib.storage.getStorage()
  const references = []
  for (let i = 0; i < 2; i++) {
    const id = randomUUID()
    const stored = await storage.putBytes({ key: `u/${ALICE}/uploads/${id}.png`, bytes: PNG })
    await h.collections.uploads.insertOne({ _id: id, userId: ALICE, kind: "image", publicUrl: stored.url, key: stored.key, contentType: "image/png", bytes: stored.bytes, status: "complete", createdAt: new Date() })
    references.push({ id, url: stored.url, role: "reference", kind: "image" })
  }
  const submitted = await submit(plane("Make both of them wear raincoats", { quality: "medium", size: "1536x1024" }, { reference: references }))
  const run = await doc(submitted.generationId)
  assert.equal(run.modelPath, "openai/gpt-image-2.5/images/edits")
  assert.equal(run.tokenReserve.tokens.imageInput, 16_000)
  assert.equal(run.usage.imageInput, 3000)
  assert.ok(run.reservedCredits - run.actualCredits >= 10, `${run.reservedCredits} → ${run.actualCredits}`)
  assert.equal(await total(ALICE), 1005 - run.actualCredits)
})

test("usage above the reserve keeps the reserve as the charge and alerts the operator", SLOW, async (t) => {
  if (!needsMongo(t)) return
  const alerts = []
  t.mock.method(console, "error", (...args) => alerts.push(String(args[0])))
  const submitted = await submit(plane("[mock:overuse] a city map", { quality: "low", size: "1024x1024" }))
  const run = await doc(submitted.generationId)
  assert.equal(run.status, "completed")
  assert.ok(run.actualCredits > run.reservedCredits)
  assert.equal(run.cost, run.reservedCredits, "never more than reserved")
  assert.ok(alerts.some((line) => line.includes("[billing][alert] token usage above the reserve")))
  assert.equal((await ledger(run._id)).filter((e) => e.reason === "generation_settle").length, 0)
  assert.equal(await total(ALICE), 1005 - run.reservedCredits)
})

test("admins stay free: the reserve is the list cost, the settle records the actual, no ledger entry", SLOW, async (t) => {
  if (!needsMongo(t)) return
  as(ADMIN)
  const submitted = await submit(plane("A studio portrait", { quality: "max", size: "1024x1536" }), ADMIN)
  const run = await doc(submitted.generationId)
  assert.equal(run.cost, 0)
  assert.equal(run.chargeWaived, "admin")
  assert.equal(run.listCost, run.reservedCredits)
  assert.ok(run.actualCredits > 0 && run.actualCredits <= run.reservedCredits)
  assert.equal((await ledger(run._id)).length, 0)
  assert.equal(await total(ADMIN), 0)
})

test("a failed or blocked run refunds the whole reserve and never settles", SLOW, async (t) => {
  if (!needsMongo(t)) return
  const blocked = await submit(plane("[mock:nsfw] something", { quality: "high", size: "1024x1024" }))
  const run = await doc(blocked.generationId)
  assert.equal(run.status, "nsfw")
  assert.equal(run.settledAt, undefined)
  const reasons = (await ledger(run._id)).map((e) => e.reason)
  assert.ok(reasons.includes("generation_refund") && !reasons.includes("generation_settle"))
  assert.equal(await total(ALICE), 1005)
})
