import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { test } from "node:test"

import { samplePlanes } from "./catalog-harness.mjs"
import { mp4 } from "./fixtures/mp4.mjs"

// The pure pricing layer (brief §7, decision 13.13): priceFor and each rule
// type, the credit conversion, the seed built from the console snapshot for
// every catalog entry, the MP4 duration parser, and the plan numbers.

const price = await import("../lib/billing/price.ts")
const seed = await import("../lib/billing/pricing-seed.ts")
const plans = await import("../lib/billing/plans.ts")
const mp4dur = await import("../lib/billing/mp4-duration.ts")
const { MODELS } = await import("../generation/catalog/index.ts")

const SNAPSHOT = JSON.parse(
  readFileSync(
    new URL(
      "../docs/research/console-2026-10-24/pricing-p1.json",
      import.meta.url
    ),
    "utf8"
  )
)
const report = seed.buildPricingSeed(SNAPSHOT, MODELS)
const RULES = {
  markup: 1.5,
  creditUsd: 0.01,
  models: Object.fromEntries(
    report.docs.map((doc) => [
      doc.modelId,
      { enabled: doc.enabled, rule: doc.rule, workflows: doc.workflows },
    ])
  ),
}
const only = (modelId, rule) => ({
  markup: 1.5,
  creditUsd: 0.01,
  models: { [modelId]: { enabled: true, rule } },
})

test("credits = ceil(usd × markup / credit value), without float noise", () => {
  assert.equal(
    price.creditsForUsd(0.72, { markup: 1.5, creditUsd: 0.01 }),
    108,
    "0.72 × 150 is exactly 108, not 109"
  )
  assert.equal(
    price.creditsForUsd(0.084, { markup: 1.5, creditUsd: 0.01 }),
    13,
    "the docs' Ads Studio example: ceil(12.6)"
  )
  assert.equal(
    price.creditsForUsd(0.0032, { markup: 1.5, creditUsd: 0.01 }),
    1,
    "any cost is at least one credit"
  )
  assert.equal(price.creditsForUsd(0, { markup: 1.5, creditUsd: 0.01 }), 0)
  assert.equal(price.creditsForUsd(0.1, { markup: 2, creditUsd: 0.02 }), 10)
  assert.equal(price.billableSeconds(8.1), 9)
  assert.equal(price.billableSeconds(8.0000001), 8)
})

test("per_second: rate by setting × the duration setting; a value with no rate is not sold", () => {
  const rule = {
    type: "per_second",
    rates: [
      { when: { resolution: "1080p" }, usd: 0.08 },
      { when: { resolution: "720p" }, usd: 0.04 },
    ],
    durationSetting: "duration",
  }
  const rules = only("wan-3", rule)
  const quote = price.priceFor(
    "wan-3",
    { resolution: "720p", duration: 10 },
    [],
    rules
  )
  assert.deepEqual(
    [quote.usd, quote.credits, quote.workflowId],
    [0.4, 60, "text-to-video"]
  )
  assert.match(quote.basis, /10 s × \$0\.04\/s/)
  assert.equal(
    price.priceFor("wan-3", { resolution: "1080p", duration: 5 }, [], rules)
      .credits,
    60
  )
  // Raw UI values are normalized like the server does (strings, defaults).
  assert.equal(
    price.priceFor("wan-3", { resolution: "720p", duration: "10" }, [], rules)
      .credits,
    60
  )
  assert.equal(
    price.priceFor("wan-3", { resolution: "480p", duration: 5 }, [], rules),
    null,
    "480p has no rate"
  )
  // Disabled or unknown models have no price.
  assert.equal(
    price.priceFor("wan-3", { duration: 5 }, [], {
      ...rules,
      models: { "wan-3": { enabled: false, rule } },
    }),
    null
  )
  assert.equal(price.priceFor("no-such-model", {}, [], rules), null)
})

test("per_image: rate × the image count setting", () => {
  const rule = {
    type: "per_image",
    rates: [
      { when: { resolution: "720p" }, usd: 0.0938 },
      { when: { resolution: "1080p" }, usd: 0.1875 },
    ],
    countSetting: "batchSize",
  }
  const rules = only("soul-standard", rule)
  assert.equal(
    price.priceFor(
      "soul-standard",
      { resolution: "720p", batchSize: "1" },
      [],
      rules
    ).credits,
    15
  )
  const four = price.priceFor(
    "soul-standard",
    { resolution: "1080p", batchSize: "4" },
    [],
    rules
  )
  assert.deepEqual([four.usd, four.credits], [0.75, 113])
  assert.match(four.basis, /4 images/)
})

test("per_source_second: each source rounded up after the trim; unknown lengths are flagged", () => {
  const rule = {
    type: "per_source_second",
    rates: [{ when: { resolution: "720p" }, usd: 0.3405 }],
    sourceRoles: ["source"],
    maxSourceSeconds: 30,
    minSourceSeconds: 4,
  }
  const rules = only("genjutsu", rule)
  const media = (durationSec) => [
    { role: "source", kind: "video", ...(durationSec ? { durationSec } : {}) },
    { role: "reference", kind: "image" },
  ]
  const quote = price.priceFor(
    "genjutsu",
    { resolution: "720p" },
    media(8.1),
    rules,
    { workflowId: "motion-transfer" }
  )
  assert.equal(quote.usd, 3.0645, "8.1 s bills as 9 s")
  assert.equal(quote.credits, 460)
  assert.equal(quote.missingDurations, 0)
  assert.equal(
    price.priceFor("genjutsu", { resolution: "720p" }, media(95), rules, {
      workflowId: "motion-transfer",
    }).usd,
    10.215,
    "trimmed to 30 s"
  )
  const unknown = price.priceFor(
    "genjutsu",
    { resolution: "720p" },
    media(),
    rules,
    { workflowId: "motion-transfer" }
  )
  assert.equal(
    unknown.missingDurations,
    1,
    "the server refuses such a quote; the browser shows it as 'from'"
  )
  assert.equal(
    unknown.usd,
    1.362,
    "priced at the shortest accepted source (4 s)"
  )
})

test("seedance_tokens: ceil(h × w × (input + output s) × 24 / 1024) at the rate per 1k tokens", () => {
  const rule = {
    type: "seedance_tokens",
    rates: [
      { when: { resolution: "1080p" }, usd: 0.02 },
      { when: {}, usd: 0.01 },
    ],
    pixels: [
      { when: { resolution: "480p" }, value: 409920 },
      { when: { resolution: "720p" }, value: 921600 },
      { when: { resolution: "1080p" }, value: 2073600 },
    ],
  }
  const rules = only("seedance-2.5", rule)
  // 720p, 5 s, no input video: 921600 × 5 × 24 / 1024 = 108,000 tokens × $0.01/1k.
  const t2v = price.priceFor(
    "seedance-2.5",
    { resolution: "720p", duration: 5 },
    [],
    rules
  )
  assert.deepEqual(
    [t2v.workflowId, t2v.usd, t2v.credits],
    ["text-to-video", 1.08, 162]
  )
  // Extend: the source's 3 s count as input video.
  const extend = price.priceFor(
    "seedance-2.5",
    { resolution: "480p", duration: 4 },
    [{ role: "source", kind: "video", durationSec: 3 }],
    rules,
    { inputMode: "extend" }
  )
  assert.equal(extend.workflowId, "video-extend")
  assert.equal(extend.usd, 0.67253, "3 s in + 4 s out at 480p: 67,253 tokens")
  // Edit has no duration: the output is as long as the source.
  const editRules = only("seedance-2.5-edit", {
    ...rule,
    outputFromSource: true,
  })
  const edit = price.priceFor(
    "seedance-2.5-edit",
    { resolution: "1080p" },
    [{ role: "source", kind: "video", durationSec: 6 }],
    editRules
  )
  assert.equal(edit.usd, 11.664, "6 s in + 6 s out at 1080p: 583,200 tokens")
})

test("flat: one price per run", () => {
  const quote = price.priceFor(
    "ai-influencer",
    {},
    [],
    only("ai-influencer", { type: "flat", usd: 0.05 })
  )
  assert.deepEqual([quote.usd, quote.credits], [0.05, 8])
})

test("the seed covers every catalog entry and workflow, and hides the ones without a price", () => {
  assert.equal(report.docs.length, MODELS.length)
  for (const doc of report.docs) {
    const entry = MODELS.find((m) => m.id === doc.modelId)
    if (!doc.enabled) continue
    for (const workflow of entry.workflows)
      assert.ok(
        doc.workflows[workflow.id],
        `${doc.modelId}/${workflow.id} has a rule`
      )
    // Direct providers are priced from their own pages (decision 13.33).
    assert.match(doc.source, entry.platform ? /2026-10-25/ : /2026-10-24/)
  }
  assert.deepEqual(
    report.hidden.map((h) => h.modelId),
    ["soul-cinema"],
    "Soul Cinema is missing from the price list"
  )
  // Sale prices, not list prices.
  const kling25 = report.docs.find((d) => d.modelId === "kling-2.5")
  assert.equal(kling25.workflows["standard-image-to-video"].rates[0].usd, 0.021)
  // Seedance 2.5's token rate reproduces its own 480p sample: $0.144/s.
  const seedance = RULES.models["seedance-2.5"]
  const sample = price.priceFor(
    "seedance-2.5",
    { resolution: "480p", duration: 4 },
    [],
    RULES
  )
  assert.ok(Math.abs(sample.usd / 4 - 0.144) < 0.0005, `${sample.usd / 4}`)
  assert.equal(seedance.enabled, true)
  // Genjutsu Restyle uses the documented price.
  assert.equal(
    report.docs
      .find((d) => d.modelId === "genjutsu")
      .workflows.restyle.rates.find((r) => r.when.resolution === "1080p").usd,
    1.632
  )
})

// Configurations the seed deliberately leaves unsold (decision 13.28).
function unsold(entryId, settings) {
  if (
    (entryId === "kling-o3" || entryId === "kling-o3-edit") &&
    settings.quality === "4k"
  )
    return true
  if (entryId === "z-image-turbo" && settings.promptExtend === true) return true
  return false
}

test("every enabled entry's sample planes price to a positive whole number of credits", () => {
  let priced = 0
  for (const entry of MODELS) {
    if (!RULES.models[entry.id]?.enabled) continue
    for (const sample of samplePlanes(entry)) {
      const media = Object.values(sample.plane.media)
        .flat()
        .map((item) => ({
          role: item.role,
          kind: item.kind,
          ...(item.kind === "video" || ["source", "video"].includes(item.role)
            ? { durationSec: 6.2 }
            : {}),
        }))
      const quote = price.priceFor(entry, sample.plane.settings, media, RULES, {
        workflowId: sample.workflow,
      })
      if (unsold(entry.id, sample.plane.settings)) {
        assert.equal(quote, null, `${entry.id} ${sample.name} is not sold`)
        continue
      }
      assert.ok(quote, `${entry.id} ${sample.name} has a price`)
      assert.ok(
        Number.isSafeInteger(quote.credits) && quote.credits > 0,
        `${entry.id} ${sample.name}: ${quote.credits}`
      )
      assert.equal(quote.missingDurations, 0)
      // Routing without the workflow id lands on a priced workflow too.
      const routed = price.priceFor(
        entry,
        sample.plane.settings,
        media,
        RULES,
        { inputMode: sample.plane.inputMode }
      )
      assert.ok(routed === null || routed.credits > 0)
      priced++
    }
    const from = price.fromPrice(entry, RULES)
    assert.ok(from && from.credits > 0, `${entry.id} has a "from" price`)
  }
  assert.ok(priced > 300, `${priced} sample planes priced`)
})

test("fromPrice is the cheapest configuration", () => {
  assert.equal(price.fromPrice("z-image-turbo", RULES).credits, 3)
  assert.equal(price.fromPrice("seedance-2.5", RULES).credits, 87, "480p, 4 s")
  assert.equal(price.fromPrice("soul-cinema", RULES), null, "hidden")
  assert.equal(price.isModelPriced("soul-cinema", RULES), false)
  assert.equal(price.isModelPriced("kling-3", RULES), true)
})

test("the MP4 probe reads mvhd (v0 and v1) with moov first or last", () => {
  assert.equal(mp4dur.mp4DurationSeconds(mp4(8.1)), 8.1)
  assert.equal(mp4dur.mp4DurationSeconds(mp4(12.5, { moovLast: true })), 12.5)
  assert.equal(mp4dur.mp4DurationSeconds(mp4(3, { version: 1 })), 3)
  assert.equal(
    mp4dur.mp4DurationSeconds(Buffer.from("not a video at all, just text")),
    null
  )
  // moov after a large mdat: the head says where the next box starts.
  const file = mp4(7, { moovLast: true, mdatBytes: 100_000 })
  const scan = mp4dur.scanTopLevelBoxes(file.subarray(0, 64))
  assert.equal(scan.moov, undefined)
  assert.equal(scan.next, 24 + 8 + 100_000)
  const moov = mp4dur.readBoxHeader(
    file.subarray(scan.next, scan.next + 16),
    0,
    scan.next
  )
  assert.equal(moov.type, "moov")
  assert.equal(mp4dur.mvhdDurationSeconds(file.subarray(scan.next)), 7)
})

test("plans: annual is 20% off, higher plans get more credits per dollar, margins stay positive", () => {
  const COST_PER_CREDIT = 0.01 / 1.5 // what one credit costs us at the default markup
  for (const id of plans.PAID_PLAN_IDS) {
    const plan = plans.PLANS[id]
    assert.equal(
      plan.priceUsd.annual,
      Math.round(plan.priceUsd.monthly * 12 * 0.8 * 100) / 100
    )
    assert.equal(plans.planAllowance(id, "monthly"), plan.monthlyCredits)
    assert.equal(
      plans.planAllowance(id, "annual"),
      plan.monthlyCredits * 12,
      "annual credits arrive up front"
    )
    for (const interval of plans.INTERVALS) {
      const perCredit = 1 / plans.subscriptionCreditsPerUsd(id, interval)
      assert.ok(
        perCredit > COST_PER_CREDIT * 1.1,
        `${id} ${interval} keeps a margin over cost`
      )
    }
    // A pack never beats the plan's own subscription rate.
    assert.ok(
      plan.topupCreditsPerUsd <= plans.subscriptionCreditsPerUsd(id, "monthly")
    )
  }
  const ladder = plans.PLAN_ORDER.map(
    (id) => plans.PLANS[id].topupCreditsPerUsd
  )
  assert.deepEqual(
    [...ladder].sort((a, b) => a - b),
    ladder
  )
  assert.ok(
    plans.PLANS.ultra.topupCreditsPerUsd > plans.PLANS.free.topupCreditsPerUsd
  )
  assert.equal(plans.topupCredits("small", "ultra"), 1050)
  assert.equal(plans.topupCredits("large", "free"), 5000)
  assert.equal(
    plans.topupCredits("small", "bogus"),
    1000,
    "unknown plans read as Free"
  )
  assert.equal(plans.concurrencyFor("free", "video"), 1)
  assert.deepEqual(plans.PLANS.starter.concurrency, {
    image: 4,
    video: 2,
    audio: 2,
  })
  assert.equal(plans.PLANS.plus.badge, "Most popular")
  assert.equal(plans.PLANS.ultra.badge, "Best value")
  assert.equal(
    plans.PLAN_ORDER.filter((id) => plans.PLANS[id].recommended).length,
    1
  )
  // Never promise what we cannot honour (decision 7.6).
  for (const id of plans.PLAN_ORDER)
    for (const line of plans.PLANS[id].features)
      assert.doesNotMatch(line, /unlimited/i)
  assert.equal(plans.formatUsd(22.4), "$22.40")
  assert.equal(plans.formatUsd(10), "$10")
})

test("multi-shot Kling runs are priced on the sum of their shots", () => {
  const shots = JSON.stringify([
    { prompt: "a wide shot", duration: 4 },
    { prompt: "a close-up", duration: 8 },
  ])
  for (const id of ["kling-3", "kling-o3"]) {
    const single = price.priceFor(id, { duration: 5 }, {}, RULES)
    const multi = price.priceFor(
      id,
      { duration: 5, multiShots: true, multiPrompt: shots },
      {},
      RULES
    )
    assert.equal(multi.basis, "12 s × $0.042/s", `${id}: 4 s + 8 s`)
    assert.equal(multi.credits, 76)
    assert.equal(single.credits, 32)
    // Multi-shot off: the shot list is ignored and the duration stands.
    assert.equal(
      price.priceFor(
        id,
        { duration: 5, multiShots: false, multiPrompt: shots },
        {},
        RULES
      ).credits,
      32
    )
  }
})

// Decision 13.31: 30% under Higgsfield's consumer price, never at a loss.

const policy = await import("../lib/billing/pricing-policy.ts")
const CONSUMER = JSON.parse(
  readFileSync(
    new URL(
      "../docs/research/higgsfield-consumer-prices.json",
      import.meta.url
    ),
    "utf8"
  )
)
const consumerReport = seed.buildPricingSeed(SNAPSHOT, MODELS, CONSUMER)
const POLICY_RULES = {
  ...policy.pricingConversion({ markup: 1.5, creditUsd: 0.01 }),
  models: Object.fromEntries(
    consumerReport.docs.map((doc) => [
      doc.modelId,
      {
        enabled: doc.enabled,
        rule: doc.rule,
        workflows: doc.workflows,
        ...(doc.reference ? { reference: doc.reference } : {}),
      },
    ])
  ),
}
const HF_CREDIT = CONSUMER.referenceCredit.usdPerCredit

test("the floor: the worst offer net of affiliate cuts and Paddle's 5% + 50¢, plus a 15% margin (13.63)", () => {
  assert.ok(Math.abs(policy.cheapestUsdPerCredit() - 691.1 / 91560) < 1e-15)
  // Ultra annual through an affiliate: $691.10 less 10%, then 10% commission,
  // 5% fee and 50¢, over 91,560 credits.
  const worst = (691.1 * 0.9 * (1 - 0.1 - 0.05) - 0.5) / 91560
  assert.ok(Math.abs(policy.worstNetUsdPerCredit() - worst) < 1e-12)
  assert.ok(Math.abs(policy.floorCreditsPerUsd() - 1.15 / worst) < 1e-9)
  // Every offer, not just the cheapest credit, is checked: none nets less.
  for (const o of policy.creditOffers())
    assert.ok(policy.netUsdPerCredit(o.usd, o.credits) >= worst - 1e-15)
  // Rounded up, never down, when it travels with the rules.
  assert.ok(POLICY_RULES.floorCreditsPerUsd >= policy.floorCreditsPerUsd())
  assert.ok(
    POLICY_RULES.floorCreditsPerUsd - policy.floorCreditsPerUsd() < 1e-6
  )
  assert.equal(POLICY_RULES.targetShare, 0.7)
  // Configurable: a bigger margin raises it.
  assert.ok(
    policy.floorCreditsPerUsd({ ...policy.PRICING_POLICY, minMargin: 0.2 }) >
      policy.floorCreditsPerUsd()
  )
  // At the floor, the worst-case credit still covers the API cost plus 15%.
  const apiUsd = 0.72
  const credits = Math.ceil(apiUsd * policy.floorCreditsPerUsd())
  assert.ok(credits * policy.worstNetUsdPerCredit() >= apiUsd * 1.15)
})

test("a referenced configuration at the target: ceil(0.7 × Higgsfield's price / $0.01)", () => {
  // Wan 3.0 Prime 720p: 15 Higgsfield credits per 5 s; the API costs $0.056/s.
  const quote = price.priceFor(
    "wan-3-prime",
    { resolution: "720p", duration: 5 },
    [],
    POLICY_RULES
  )
  const hfUsd = 15 * HF_CREDIT
  assert.ok(Math.abs(quote.hfUsd - hfUsd) < 1e-6)
  assert.equal(quote.targetCredits, Math.ceil((0.7 * hfUsd) / 0.01))
  assert.equal(
    quote.floorCredits,
    Math.ceil(0.28 * policy.floorCreditsPerUsd())
  )
  // Since the 15% margin (13.63) Wan 3.0 Prime sits just under the floor:
  // the floor sets its price, still near Higgsfield's own.
  assert.ok(quote.targetCredits < quote.floorCredits)
  assert.equal(quote.credits, quote.floorCredits)
  assert.equal(quote.pricedBy, "floor")
  // Linear in seconds: 10 s is twice Higgsfield's 5 s price.
  const ten = price.priceFor(
    "wan-3-prime",
    { resolution: "720p", duration: 10 },
    [],
    POLICY_RULES
  )
  assert.equal(ten.targetCredits, Math.ceil((0.7 * 2 * hfUsd) / 0.01))
  // Hailuo 2.3 (6 credits per 6 s) is target-bound too.
  const hailuo = price.priceFor(
    "minimax-hailuo-2.3",
    { duration: 6 },
    [],
    POLICY_RULES
  )
  assert.equal(hailuo.pricedBy, "target")
  assert.equal(hailuo.credits, Math.ceil((0.7 * 6 * HF_CREDIT) / 0.01))
})

test("a floor-bound configuration: Higgsfield's price is below what keeps us whole", () => {
  // Seedance 2.5 480p 5 s: 15 Higgsfield credits ($0.725) against a $0.72 API cost.
  const quote = price.priceFor(
    "seedance-2.5",
    { resolution: "480p", duration: 5 },
    [],
    POLICY_RULES
  )
  assert.ok(Math.abs(quote.hfUsd - 15 * HF_CREDIT) < 1e-6)
  assert.equal(quote.targetCredits, Math.ceil((0.7 * 15 * HF_CREDIT) / 0.01))
  assert.equal(
    quote.floorCredits,
    Math.ceil(
      Math.round(quote.usd * POLICY_RULES.floorCreditsPerUsd * 1e6) / 1e6
    )
  )
  assert.ok(quote.floorCredits > quote.targetCredits)
  assert.equal(quote.credits, quote.floorCredits)
  assert.equal(quote.pricedBy, "floor")
  // Kling 3.0 tiers match their own points (the tier selects the workflow).
  const kling = price.priceFor(
    "kling-3",
    { tier: "4k", duration: 5 },
    [],
    POLICY_RULES
  )
  assert.ok(Math.abs(kling.hfUsd - 30 * HF_CREDIT) < 1e-6)
  // Motion control is referenced per source second.
  const motion = price.priceFor(
    "kling-3-motion-control",
    { tier: "std" },
    [
      { role: "source", kind: "video", durationSec: 5 },
      { role: "start", kind: "image" },
    ],
    POLICY_RULES
  )
  assert.ok(Math.abs(motion.hfUsd - 7 * HF_CREDIT) < 1e-6)
})

test("no reference: CREDIT_MARKUP, and the floor still applies", () => {
  // Ideogram 4.0 is not on Higgsfield's price table.
  const quote = price.priceFor("ideogram-4", {}, [], POLICY_RULES)
  assert.equal(quote.hfUsd, undefined)
  assert.equal(quote.targetCredits, price.creditsForUsd(0.03, POLICY_RULES))
  assert.equal(
    quote.floorCredits,
    Math.ceil(0.03 * POLICY_RULES.floorCreditsPerUsd)
  )
  assert.equal(quote.credits, Math.max(quote.targetCredits, quote.floorCredits))
  assert.equal(quote.pricedBy, "floor")
  // A configuration a reference does not cover has none either (Seedance 2.0 480p).
  const sd = price.priceFor(
    "seedance-2",
    { resolution: "480p", duration: 5 },
    [],
    POLICY_RULES
  )
  assert.equal(sd.hfUsd, undefined)
  // With a markup above the floor, the markup sets the price.
  const high = price.creditsFor(0.03, undefined, { ...POLICY_RULES, markup: 3 })
  assert.deepEqual(high, {
    credits: 9,
    targetCredits: 9,
    floorCredits: 6,
    pricedBy: "markup",
  })
  // The /estimate guard prices an estimate the same way: a dearer API cost
  // only moves the floor, never Higgsfield's reference.
  const est = price.creditsFor(0.5, 15 * HF_CREDIT, POLICY_RULES)
  assert.equal(est.targetCredits, Math.ceil((0.7 * 15 * HF_CREDIT) / 0.01))
  assert.equal(
    est.floorCredits,
    Math.ceil(0.5 * POLICY_RULES.floorCreditsPerUsd)
  )
})

test("every consumer reference names real workflows and settings, and the seed carries it", () => {
  for (const [modelId, model] of Object.entries(CONSUMER.models)) {
    const entry = MODELS.find((m) => m.id === modelId)
    assert.ok(entry, `${modelId} is a catalog entry`)
    const doc = consumerReport.docs.find((d) => d.modelId === modelId)
    if (model.status !== "reference") {
      assert.equal(doc.reference, undefined, modelId)
      continue
    }
    assert.equal(doc.reference.points.length, model.points.length, modelId)
    for (const point of model.points) {
      for (const id of point.workflows ?? [])
        assert.ok(
          entry.workflows.some((w) => w.id === id),
          `${modelId}: ${id}`
        )
      for (const key of Object.keys(point.when ?? {})) {
        const known =
          key in entry.settings ||
          entry.workflows.some((w) => key in (w.settings ?? {}))
        assert.ok(known, `${modelId}: setting ${key}`)
      }
      assert.ok(point.credits > 0)
    }
  }
  // Every catalog entry is classified.
  for (const entry of MODELS)
    assert.ok(CONSUMER.models[entry.id], `${entry.id} is in the consumer file`)
  // The admin's "from" price follows the same rule.
  const from = price.fromPrice("minimax-hailuo-2.3", POLICY_RULES)
  assert.equal(from.credits, Math.ceil((0.7 * 6 * HF_CREDIT) / 0.01))
})
