import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"
import { mkdir, writeFile } from "node:fs/promises"
import { readFileSync } from "node:fs"
import { join } from "node:path"
import { after, before, beforeEach, test } from "node:test"

import { mp4 } from "./fixtures/mp4.mjs"
import {
  APP,
  PNG,
  SLOW,
  as,
  balance,
  fakeHiggsfield,
  imagePlane,
  instantClient,
  newUser,
  startHarness,
  videoPlane,
} from "./generation-harness.mjs"

// Submit with real pricing (brief §7, decisions 13.13, 13.15, 13.28): the
// model_pricing seed, priceFor on the server, INSUFFICIENT_CREDITS and
// PRICE_CHANGED codes, the /estimate guard, split debits and refunds to the
// buckets they came from, plan caps, per-source-second pricing from a probed
// upload, and admins generating without credits.
const ALICE = "64b000000000000000000021"
const BOB = "64b000000000000000000022"
const ADMIN = "64b000000000000000000023"

let h
let lib

before(async () => {
  h = await startHarness(
    "artifix-test-billing-submit",
    {},
    { realPricing: true }
  )
  if (h.skip) return
  lib = {
    submit: await import("../lib/generations/submit.ts"),
    finalize: await import("../lib/generations/finalize.ts"),
    actions: await import("../generation/actions.ts"),
    seed: await import("../lib/billing/pricing-seed.ts"),
    store: await import("../lib/billing/pricing-store.ts"),
    table: await import("../lib/billing/pricing-table.ts"),
    catalog: await import("../generation/catalog/index.ts"),
  }
  const snapshot = JSON.parse(
    readFileSync(
      new URL(
        "../docs/research/console-2026-10-24/pricing-p1.json",
        import.meta.url
      ),
      "utf8"
    )
  )
  const { docs } = lib.seed.buildPricingSeed(snapshot, lib.catalog.MODELS)
  const first = await lib.store.applyPricingSeed(
    h.collections.modelPricing,
    docs
  )
  assert.equal(first.inserted.length, docs.length)
  // Idempotent, and owner overrides survive a re-seed.
  await h.collections.modelPricing.updateOne(
    { modelId: "ideogram-4" },
    {
      $set: {
        overriddenAt: new Date(),
        "workflows.text-to-image.rates.0.usd": 0.5,
      },
    }
  )
  const second = await lib.store.applyPricingSeed(
    h.collections.modelPricing,
    docs
  )
  assert.deepEqual(
    [second.inserted.length, second.updated.length, second.overridden],
    [0, 0, ["ideogram-4"]]
  )
}, SLOW)

after(async () => {
  if (h && !h.skip) await h.stop()
})

beforeEach(async () => {
  if (!h || h.skip) return
  const { collections, ObjectId } = h
  await Promise.all([
    collections.users.deleteMany({}),
    collections.generations.deleteMany({}),
    collections.creditLedger.deleteMany({}),
    collections.uploads.deleteMany({}),
    collections.hfWebhookEvents.deleteMany({}),
    collections.rateLimits.deleteMany({}),
  ])
  await newUser(collections, ObjectId, ALICE, { subscription: 0, topup: 0 })
  await newUser(
    collections,
    ObjectId,
    BOB,
    { subscription: 0, topup: 0 },
    { plan: "free" }
  )
  await newUser(
    collections,
    ObjectId,
    ADMIN,
    { subscription: 0, topup: 0 },
    { plan: "free", role: "admin", adminSource: "env" }
  )
  lib.table.invalidatePricingCache()
  as(ALICE)
})

function needsMongo(t) {
  if (h.skip) {
    t.skip(h.skip)
    return false
  }
  return true
}

const credit = (id, credits) =>
  h.collections.users.updateOne(
    { _id: new h.ObjectId(id) },
    { $set: { credits } }
  )
const entries = (generationId) =>
  h.collections.creditLedger
    .find({
      refType: "generation",
      refId: {
        $in: [
          generationId,
          `${generationId}:subscription`,
          `${generationId}:topup`,
        ],
      },
    })
    .sort({ _id: 1 })
    .toArray()
async function submit(plane = imagePlane(), userId = ALICE, options) {
  return lib.submit.submitForUser(userId, plane, options, {
    client: await instantClient(),
  })
}
async function refusal(promise) {
  try {
    await promise
  } catch (caught) {
    return caught
  }
  assert.fail("expected a refusal")
}

test(
  "no credits: INSUFFICIENT_CREDITS with the numbers, and nothing reaches Higgsfield",
  SLOW,
  async (t) => {
    if (!needsMongo(t)) return
    const hf = fakeHiggsfield(t)
    const error = await refusal(submit())
    assert.equal(error.code, "INSUFFICIENT_CREDITS")
    assert.deepEqual(
      error.details,
      { cost: 3, balance: 0, needed: 3 },
      "Z-Image Turbo 1k: $0.015 at the floor, ceil(2.68) = 3 credits"
    )
    assert.equal(
      error.message,
      "You don't have enough credits for this generation."
    )
    assert.deepEqual([hf.submits.length, hf.estimates.length], [0, 0])
    assert.equal(await h.collections.generations.countDocuments({}), 0)
    // The action answers with the stable code, for the upgrade modal.
    const result = await lib.actions.submitGeneration(imagePlane())
    assert.deepEqual(result, {
      ok: false,
      error: "You don't have enough credits for this generation.",
      code: "INSUFFICIENT_CREDITS",
      details: { cost: 3, balance: 0, needed: 3 },
    })
  }
)

test(
  "debits spend plan credits first, split across buckets, and refunds go back to each bucket once",
  SLOW,
  async (t) => {
    if (!needsMongo(t)) return
    const hf = fakeHiggsfield(t)
    await credit(ALICE, { subscription: 2, topup: 10 })
    const submitted = await submit()
    let ledger = await entries(submitted.generationId)
    assert.deepEqual(
      ledger.map((e) => [e.reason, e.bucket, e.delta, e.refId]),
      [
        ["generation_debit", "subscription", -2, submitted.generationId],
        ["generation_debit", "topup", -1, `${submitted.generationId}:topup`],
      ]
    )
    assert.deepEqual(await balance(h.collections, h.ObjectId, ALICE), {
      subscription: 0,
      topup: 9,
    })
    const stored = await h.collections.generations.findOne({
      _id: submitted.generationId,
    })
    assert.deepEqual(
      [stored.cost, stored.listCost, stored.listUsd, stored.chargeWaived],
      [3, 3, 0.015, undefined]
    )
    assert.equal(
      hf.estimates.length,
      1,
      "the guard asked /estimate with the exact body"
    )
    assert.equal(hf.estimates[0].body, hf.submits[0].body)

    // nsfw, finalized by six racing finalizers: one refund per debit entry.
    hf.jobs.get(submitted.requestId).status = "nsfw"
    await Promise.all(
      Array.from({ length: 6 }, () =>
        lib.finalize.finalizeGeneration({ requestId: submitted.requestId })
      )
    )
    await lib.finalize.finalizeGeneration({ requestId: submitted.requestId })
    ledger = await entries(submitted.generationId)
    assert.deepEqual(
      ledger
        .filter((e) => e.reason === "generation_refund")
        .map((e) => [e.bucket, e.delta])
        .sort(),
      [
        ["subscription", 2],
        ["topup", 1],
      ]
    )
    assert.deepEqual(await balance(h.collections, h.ObjectId, ALICE), {
      subscription: 2,
      topup: 10,
    })
    assert.equal(
      (await h.collections.generations.findOne({ _id: submitted.generationId }))
        .error,
      "Blocked by content filter. Credits refunded."
    )
  }
)

test(
  "two submits at once with credits for one run: exactly one succeeds",
  SLOW,
  async (t) => {
    if (!needsMongo(t)) return
    const hf = fakeHiggsfield(t)
    await credit(ALICE, { subscription: 1, topup: 2 })
    const results = await Promise.allSettled([
      submit(imagePlane("one")),
      submit(imagePlane("two")),
      submit(imagePlane("three")),
    ])
    assert.equal(results.filter((r) => r.status === "fulfilled").length, 1)
    for (const r of results.filter((r) => r.status === "rejected"))
      assert.equal(r.reason.code, "INSUFFICIENT_CREDITS")
    assert.deepEqual(await balance(h.collections, h.ObjectId, ALICE), {
      subscription: 0,
      topup: 0,
    })
    assert.equal(
      await h.collections.generations.countDocuments({ userId: ALICE }),
      1
    )
    assert.equal(hf.submits.length, 1)
  }
)

test(
  "the /estimate guard: over price + 2% is PRICE_CHANGED with nothing debited; an estimate error keeps our price",
  SLOW,
  async (t) => {
    if (!needsMongo(t)) return
    const hf = fakeHiggsfield(t)
    const alerts = t.mock.method(console, "error", () => {})
    t.mock.method(console, "warn", () => {})
    await credit(ALICE, { subscription: 0, topup: 50 })
    hf.estimateUsd = "0.03" // 6 credits against our 3
    const error = await refusal(submit())
    assert.deepEqual(
      [error.code, error.details],
      ["PRICE_CHANGED", { cost: 3 }]
    )
    assert.ok(
      alerts.mock.calls.some((call) =>
        String(call.arguments[0]).includes(
          "[billing][alert] estimate exceeds our price"
        )
      )
    )
    assert.deepEqual(
      [
        hf.submits.length,
        await h.collections.generations.countDocuments({}),
        (await balance(h.collections, h.ObjectId, ALICE)).topup,
      ],
      [0, 0, 50]
    )
    hf.estimateUsd = "0.015" // ceil(0.015 × 199.35) = 3: within 2%
    await submit()
    hf.estimateStatus = 503
    const third = await submit()
    assert.equal(
      (await h.collections.generations.findOne({ _id: third.generationId }))
        .cost,
      3,
      "our price stands"
    )
    assert.equal((await balance(h.collections, h.ObjectId, ALICE)).topup, 44)
  }
)

test(
  "the server never charges more than the price shown, and never trusts it to charge less",
  SLOW,
  async (t) => {
    if (!needsMongo(t)) return
    const hf = fakeHiggsfield(t)
    await credit(ALICE, { subscription: 0, topup: 50 })
    const error = await refusal(
      submit(imagePlane(), ALICE, { expectedCost: 2 })
    )
    assert.deepEqual(
      [error.code, error.details],
      ["PRICE_CHANGED", { cost: 3 }]
    )
    assert.equal(hf.submits.length, 0)
    const ok = await submit(imagePlane(), ALICE, { expectedCost: 5 })
    assert.equal(
      (await h.collections.generations.findOne({ _id: ok.generationId })).cost,
      3,
      "the server's price, not the client's"
    )
  }
)

test(
  "a model without a price is unavailable; an owner override prices it",
  SLOW,
  async (t) => {
    if (!needsMongo(t)) return
    fakeHiggsfield(t)
    t.mock.method(console, "error", () => {})
    await credit(ALICE, { subscription: 0, topup: 500 })
    const plane = {
      model: "soul-cinema",
      prompt: { text: "a portrait" },
      media: {},
      settings: {},
    }
    const error = await refusal(submit(plane))
    assert.equal(error.code, "PRICE_UNAVAILABLE")
    // The override from before(): Ideogram at $0.50. It has no Higgsfield
    // consumer price, so the no-loss floor sets it (decision 13.31):
    // ceil(0.5 × 199.348154) = 100 credits (the bare markup would be 75;
    // floor since decision 13.63).
    const ideogram = await submit({
      model: "ideogram-4",
      prompt: { text: "a poster" },
      media: {},
      settings: {},
    })
    assert.equal(
      (await h.collections.generations.findOne({ _id: ideogram.generationId }))
        .cost,
      100
    )
  }
)

test("plan caps: Free runs one video at a time", SLOW, async (t) => {
  if (!needsMongo(t)) return
  fakeHiggsfield(t)
  await credit(BOB, { subscription: 0, topup: 5000 })
  await submit(videoPlane("one"), BOB)
  await assert.rejects(
    submit(videoPlane("two"), BOB),
    /You already have 1 video generation running/
  )
})

test(
  "per source second: a Genjutsu run bills the uploaded video's probed length",
  SLOW,
  async (t) => {
    if (!needsMongo(t)) return
    fakeHiggsfield(t)
    await credit(ALICE, { subscription: 0, topup: 1000 })
    const upload = async (kind, ext, bytes, type) => {
      const id = randomUUID()
      const key = `u/${ALICE}/uploads/${id}.${ext}`
      await mkdir(join(h.media, ".data", "media", "u", ALICE, "uploads"), {
        recursive: true,
      })
      await writeFile(join(h.media, ".data", "media", ...key.split("/")), bytes)
      const doc = {
        _id: id,
        userId: ALICE,
        kind,
        publicUrl: `${APP}/media/${key}`,
        key,
        contentType: type,
        bytes: bytes.length,
        status: "complete",
        createdAt: new Date(),
      }
      await h.collections.uploads.insertOne(doc)
      return doc
    }
    const video = await upload(
      "video",
      "mp4",
      mp4(8.1, { moovLast: true, mdatBytes: 70_000 }),
      "video/mp4"
    )
    const image = await upload("image", "png", PNG, "image/png")
    const plane = {
      model: "genjutsu",
      inputMode: "motion-transfer",
      prompt: { text: "" },
      media: {
        source: [
          { id: "v", url: video.publicUrl, role: "source", kind: "video" },
        ],
        reference: [
          { id: "i", url: image.publicUrl, role: "reference", kind: "image" },
        ],
      },
      settings: { resolution: "720p" },
    }
    const submitted = await submit(plane)
    // 8.1 s bills as 9 s × $0.3405 = $3.0645 → at the no-loss floor,
    // ceil(3.0645 × 199.348154) = 611 credits (decisions 13.31, 13.63).
    assert.equal(
      (await h.collections.generations.findOne({ _id: submitted.generationId }))
        .cost,
      611
    )
    assert.equal(
      (await h.collections.uploads.findOne({ _id: video._id })).durationSec,
      8.1,
      "probed once, stored on the upload"
    )
  }
)

test(
  "admins generate without credits: priced and recorded, never debited or refunded, Ultra caps, no estimate",
  SLOW,
  async (t) => {
    if (!needsMongo(t)) return
    const hf = fakeHiggsfield(t)
    const submitted = await submit(imagePlane(), ADMIN)
    const stored = await h.collections.generations.findOne({
      _id: submitted.generationId,
    })
    assert.deepEqual(
      [stored.cost, stored.listCost, stored.listUsd, stored.chargeWaived],
      [0, 3, 0.015, "admin"]
    )
    assert.deepEqual(await entries(submitted.generationId), [])
    assert.equal(
      hf.estimates.length,
      0,
      "nothing is charged, so nothing is guarded"
    )
    hf.jobs.get(submitted.requestId).status = "nsfw"
    await lib.finalize.finalizeGeneration({ requestId: submitted.requestId })
    const blocked = await h.collections.generations.findOne({
      _id: submitted.generationId,
    })
    assert.equal(
      blocked.error,
      "Blocked by content filter.",
      "no refund note for a free run"
    )
    assert.deepEqual(await entries(submitted.generationId), [])
    // A Free-plan admin still gets the highest plan's caps (Ultra: 8 videos).
    for (let n = 0; n < 8; n++) await submit(videoPlane(`clip ${n}`), ADMIN)
    await assert.rejects(
      submit(videoPlane("one more"), ADMIN),
      /You already have 8 video generations running/
    )
    assert.deepEqual(await balance(h.collections, h.ObjectId, ADMIN), {
      subscription: 0,
      topup: 0,
    })
    // Rate limits still apply to admins: that was the 10th submit this minute.
    await assert.rejects(submit(imagePlane("again"), ADMIN), /too quickly/)
    // Non-admins are unchanged: Bob with no credits is refused.
    const refused = await refusal(submit(imagePlane(), BOB))
    assert.equal(refused.code, "INSUFFICIENT_CREDITS")
  }
)

test(
  "presetId is stored only for an active effect of the submitted model",
  SLOW,
  async (t) => {
    if (!needsMongo(t)) return
    fakeHiggsfield(t)
    const { seedPresets } = await import("../lib/presets/seed.ts")
    await seedPresets(h.collections.presets)
    await credit(ALICE, { subscription: 100, topup: 0 })
    const presetOf = async (presetId) => {
      const { generationId } = await submit(imagePlane(), ALICE, { presetId })
      const doc = await h.collections.generations.findOne({ _id: generationId })
      return doc.presetId
    }
    // minimal-flat-lay is a Z-Image Turbo effect, ink-sketch a Qwen one.
    assert.equal(await presetOf("minimal-flat-lay"), "minimal-flat-lay")
    assert.equal(await presetOf("ink-sketch"), undefined, "another model's")
    assert.equal(await presetOf("no-such-effect"), undefined, "unknown")
    await h.collections.presets.updateOne(
      { slug: "minimal-flat-lay" },
      { $set: { active: false } }
    )
    try {
      assert.equal(await presetOf("minimal-flat-lay"), undefined, "inactive")
    } finally {
      await h.collections.presets.updateOne(
        { slug: "minimal-flat-lay" },
        { $set: { active: true } }
      )
    }
  }
)
