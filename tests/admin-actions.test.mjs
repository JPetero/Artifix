import assert from "node:assert/strict"
import { registerHooks } from "node:module"
import { after, before, beforeEach, mock, test } from "node:test"

import { APP, SLOW, as, newUser, startHarness } from "./generation-harness.mjs"

// The /admin server actions (brief §9 "/admin (role admin)") against a real
// MongoDB: every action refuses signed-out callers and members, the credit
// adjustment is idempotent by its form refId, a model toggle and a price
// override reach priceFor and GET /api/pricing at once (the rules cache is
// dropped), presets are validated before they are saved, and an unpublish
// from the moderation queue removes the item from the public reads.
const ADMIN = "64d000000000000000000001"
const MEMBER = "64d000000000000000000002"
const OWNER = "64d000000000000000000003"

const root = new URL("../", import.meta.url)
const href = (path) => new URL(path, root).href

// The harness's session stub has no getCurrentUser; this one reads the role
// from the user document, like lib/auth/current-user.ts.
const CURRENT_USER_STUB = `data:text/javascript,${encodeURIComponent(`
import { UserError } from ${JSON.stringify(href("lib/studio/action-result.ts"))};
import { getCollections } from ${JSON.stringify(href("lib/db/collections.ts"))};
export { SIGN_IN_REQUIRED } from ${JSON.stringify(href("lib/auth/messages.ts"))};
export function isAuthAvailable() { return true; }
export async function getCurrentUserId() { return globalThis.__testUserId ?? null; }
export async function requireUserId(message) {
  const id = globalThis.__testUserId;
  if (!id) throw new UserError(message);
  return id;
}
export async function getCurrentUser() {
  const id = globalThis.__testUserId;
  if (!id) return null;
  const { users } = await getCollections();
  const user = await users.findOne({ _id: new globalThis.__ObjectId(id) });
  if (!user) return null;
  const role = user.role === "admin" ? "admin" : "user";
  return { id, email: user.email, role, isAdmin: role === "admin" };
}
`)}`

let h
let collections
let actions
let pricing
let reads
let price
let read
let presetsSeed
let pricingRoute
let pricingStore

before(async () => {
  h = await startHarness("artifix-test-admin-actions")
  if (h.skip) return
  // Registered after the harness's hook, so it answers first.
  registerHooks({
    resolve(specifier, context, nextResolve) {
      if (specifier === "@/lib/auth/current-user")
        return { url: CURRENT_USER_STUB, shortCircuit: true }
      return nextResolve(specifier, context)
    },
  })
  globalThis.__ObjectId = h.ObjectId
  // The actions log an audit line per write (ids only).
  mock.method(console, "info", () => {})
  ;({ collections } = h)
  await newUser(collections, h.ObjectId, ADMIN, undefined, {
    role: "admin",
    adminSource: "manual",
  })
  await newUser(collections, h.ObjectId, MEMBER)
  await newUser(collections, h.ObjectId, OWNER)
  actions = await import("../lib/admin/actions.ts")
  pricing = await import("../lib/admin/pricing.ts")
  reads = await import("../lib/admin/reads.ts")
  price = await import("../lib/billing/price.ts")
  read = await import("../lib/community/read.ts")
  presetsSeed = await import("../lib/presets/seed-data.ts")
  pricingRoute = await import("../app/api/pricing/route.ts")
  pricingStore = await import("../lib/billing/pricing-store.ts")
}, SLOW)

after(async () => {
  delete globalThis.__ObjectId
  if (h && !h.skip) await h.stop()
})

beforeEach(async () => {
  if (!h || h.skip) return
  for (const name of [
    "generations",
    "reports",
    "rateLimits",
    "creditLedger",
    "modelPricing",
    "presets",
  ])
    await collections[name].deleteMany({})
  await collections.users.updateOne(
    { _id: new h.ObjectId(MEMBER) },
    { $set: { credits: { subscription: 50, topup: 10 } } }
  )
  as(null)
})

function needsMongo(t) {
  if (h.skip) {
    t.skip(h.skip)
    return false
  }
  return true
}

function presetForm(overrides = {}) {
  const seed = presetsSeed.SEED_PRESETS[0]
  return {
    originalSlug: null,
    slug: "admin-test-effect",
    title: "Admin Test Effect",
    category: seed.category,
    surface: seed.surface,
    modelId: seed.modelId,
    promptTemplate: seed.promptTemplate,
    subjectHint: seed.subjectHint ?? "",
    description: "A preset made by the admin tests.",
    inputMode: seed.inputMode ?? "",
    settingsJson: JSON.stringify(seed.settings),
    inputsJson: JSON.stringify(seed.inputs ?? []),
    coverUrl: seed.coverUrl,
    order: 5,
    active: true,
    ...overrides,
  }
}

async function rulesFromRoute() {
  const response = await pricingRoute.GET()
  assert.equal(response.status, 200)
  return response.json()
}

let clock = Date.parse("2026-10-20T00:00:00Z")
async function publishedGeneration(overrides = {}) {
  const id = crypto.randomUUID()
  const key = `u/${OWNER}/${id}/0.png`
  const at = new Date((clock += 1000))
  const doc = {
    _id: id,
    userId: OWNER,
    surface: "image",
    modelId: "soul-2",
    modelPath: "higgsfield-ai/soul/v2/text-to-image",
    prompt: "A reported picture",
    settings: {},
    media: [],
    status: "completed",
    cost: 0,
    outputs: [
      {
        kind: "image",
        url: `${APP}/media/${key}`,
        r2Key: key,
        width: 64,
        height: 64,
        copiedAt: at,
      },
    ],
    isPublic: true,
    publishedAt: at,
    createdAt: at,
    updatedAt: at,
    ...overrides,
  }
  await collections.generations.insertOne(doc)
  return doc
}

async function report(generationId, reporterId, reason, note) {
  await collections.reports.insertOne({
    generationId,
    reporterId,
    reason,
    ownerId: OWNER,
    createdAt: new Date((clock += 1000)),
    ...(note ? { note } : {}),
  })
}

test("every admin action refuses signed-out callers and members, before reading input", SLOW, async (t) => {
  if (!needsMongo(t)) return
  const generation = await publishedGeneration()
  await report(generation._id, MEMBER, "spam")
  const calls = {
    adjustUserCredits: { userId: MEMBER, bucket: "topup", delta: 5, note: "x", refId: crypto.randomUUID() },
    setModelEnabledAction: { modelId: "soul-2", enabled: false },
    overrideModelPrice: { modelId: "soul-2", workflowId: null, rule: { type: "flat", usd: 1 } },
    resetModelPrice: { modelId: "soul-2" },
    savePreset: presetForm(),
    deletePreset: { slug: "gentle-push-in" },
    moderateGeneration: { generationId: generation._id, action: "unpublish" },
    setUserMatureGrant: { userId: MEMBER, grant: "granted" },
    setLinkPageDisabled: { id: crypto.randomUUID(), disabled: true },
  }
  // A new action must be added here (and so be tested for access).
  assert.deepEqual(Object.keys(actions).sort(), Object.keys(calls).sort())
  for (const who of [null, MEMBER]) {
    as(who)
    for (const [name, input] of Object.entries(calls)) {
      assert.deepEqual(await actions[name](input), { ok: false, error: "Not found." }, `${name} as ${who}`)
      assert.deepEqual(await actions[name]({ junk: true }), { ok: false, error: "Not found." }, `${name} junk as ${who}`)
    }
  }
  assert.equal(await collections.creditLedger.countDocuments(), 0)
  assert.equal(await collections.modelPricing.countDocuments(), 0)
  assert.equal(await collections.presets.countDocuments(), 0)
  assert.equal(await collections.reports.countDocuments({ resolvedAt: { $exists: true } }), 0)
  assert.equal((await collections.generations.findOne({ _id: generation._id })).isPublic, true)
  assert.equal((await collections.users.findOne({ _id: new h.ObjectId(MEMBER) })).credits.topup, 10)
  assert.equal((await collections.users.findOne({ _id: new h.ObjectId(MEMBER) })).matureGrant, undefined)
})

test("adjust credits: one admin_adjust entry per form refId, never below zero", SLOW, async (t) => {
  if (!needsMongo(t)) return
  as(ADMIN)
  const refId = crypto.randomUUID()
  const input = { userId: MEMBER, bucket: "topup", delta: 25, note: "  Goodwill for a failed render  ", refId }
  assert.deepEqual(await actions.adjustUserCredits(input), { ok: true, data: { created: true, balanceAfter: 35 } })
  // The same form submitted again (double click, retry after a lost answer).
  assert.deepEqual(await actions.adjustUserCredits(input), { ok: true, data: { created: false, balanceAfter: 35 } })
  const entries = await collections.creditLedger.find({ reason: "admin_adjust" }).toArray()
  assert.equal(entries.length, 1)
  assert.equal(entries[0].adminId, ADMIN)
  assert.equal(entries[0].note, "Goodwill for a failed render")
  assert.equal(entries[0].refType, "admin")
  assert.equal(entries[0].refId, refId)
  assert.equal((await collections.users.findOne({ _id: new h.ObjectId(MEMBER) })).credits.topup, 35)

  const conflict = await actions.adjustUserCredits({ ...input, delta: 30 })
  assert.equal(conflict.ok, false)
  assert.equal(conflict.code, "IDEMPOTENCY_CONFLICT")
  const tooMuch = await actions.adjustUserCredits({ ...input, refId: crypto.randomUUID(), bucket: "subscription", delta: -51 })
  assert.equal(tooMuch.code, "INSUFFICIENT_CREDITS")
  const removed = await actions.adjustUserCredits({ ...input, refId: crypto.randomUUID(), bucket: "subscription", delta: -50 })
  assert.deepEqual(removed, { ok: true, data: { created: true, balanceAfter: 0 } })
  const missing = await actions.adjustUserCredits({ ...input, refId: crypto.randomUUID(), userId: "64d0000000000000000000ff" })
  assert.equal(missing.code, "USER_NOT_FOUND")
  for (const bad of [{ note: "   " }, { delta: 0 }, { delta: 2.5 }, { refId: "not-a-uuid" }, { bucket: "bonus" }, { userId: "nope" }]) {
    const result = await actions.adjustUserCredits({ ...input, refId: crypto.randomUUID(), ...bad })
    assert.equal(result.ok, false, JSON.stringify(bad))
    assert.match(result.error, /^Invalid /)
  }
  assert.equal(await collections.creditLedger.countDocuments(), 2)
  const page = await reads.getAdminLedger(MEMBER, null)
  assert.equal(page.rows.length, 2)
  assert.equal(page.rows[0].delta, -50, "newest first")
})

test("a model toggle and a price override reach priceFor and GET /api/pricing at once", SLOW, async (t) => {
  if (!needsMongo(t)) return
  const { MODELS } = await import("../generation/catalog/index.ts")
  const entry = MODELS.find((m) => m.surface === "image" && m.workflows.length === 1 && pricing.seedDocFor(m).enabled)
  assert.ok(entry, "an enabled single-workflow image model")
  const [workflow] = entry.workflows
  as(ADMIN)

  // Reset writes the seed (the model was never seeded here).
  assert.deepEqual(await actions.resetModelPrice({ modelId: entry.id }), { ok: true, data: { enabled: true } })
  let rules = await rulesFromRoute()
  assert.equal(rules.models[entry.id].enabled, true)
  const seedFrom = price.fromPrice(entry.id, rules)
  assert.ok(seedFrom && seedFrom.credits > 0)

  // Off: the cached rules are dropped, so the very next read hides it.
  assert.deepEqual(await actions.setModelEnabledAction({ modelId: entry.id, enabled: false }), { ok: true, data: { enabled: false } })
  rules = await rulesFromRoute()
  assert.equal(rules.models[entry.id].enabled, false)
  assert.equal(price.priceFor(entry.id, {}, [], rules), null)
  const off = await collections.modelPricing.findOne({ modelId: entry.id })
  assert.ok(off.overriddenAt instanceof Date)
  assert.equal(off.overriddenBy, ADMIN)
  assert.deepEqual(await actions.setModelEnabledAction({ modelId: entry.id, enabled: true }), { ok: true, data: { enabled: true } })

  // A flat price on the workflow: priceFor charges exactly that.
  const override = await actions.overrideModelPrice({ modelId: entry.id, workflowId: workflow.id, rule: { type: "flat", usd: 0.5 } })
  assert.equal(override.ok, true, override.error)
  rules = await rulesFromRoute()
  const quote = price.priceFor(entry.id, {}, [], rules)
  assert.equal(quote.usd, 0.5)
  // No consumer reference for Ideogram: the markup or the no-loss floor (decision 13.31).
  assert.equal(quote.credits, price.creditsFor(0.5, undefined, rules).credits)
  assert.deepEqual(override.data.from, { credits: quote.credits, usd: 0.5 })
  const stored = await collections.modelPricing.findOne({ modelId: entry.id })
  assert.match(stored.source, /^admin override /)

  // Constrained: the model_pricing schema, the model's own settings, and no free runs.
  const refusals = [
    [{ workflowId: workflow.id, rule: { type: "flat", usd: -1 } }, /^Invalid rule/],
    [{ workflowId: workflow.id, rule: { type: "per_image", rates: [] } }, /^Invalid rule/],
    [{ workflowId: workflow.id, rule: { type: "per_image", rates: [{ when: { nope: "x" }, usd: 0.1 }] } }, /has no setting "nope"/],
    [{ workflowId: "no-such-workflow", rule: { type: "flat", usd: 1 } }, /not part of this model/],
    [{ workflowId: workflow.id, rule: { type: "flat", usd: 0 } }, /would run for free/],
    [{ modelId: "no-such-model", workflowId: null, rule: { type: "flat", usd: 1 } }, /not in the catalog/],
  ]
  for (const [input, message] of refusals) {
    const result = await actions.overrideModelPrice({ modelId: entry.id, ...input })
    assert.equal(result.ok, false, JSON.stringify(input))
    assert.match(result.error, message)
  }
  assert.equal(price.priceFor(entry.id, {}, [], await rulesFromRoute()).usd, 0.5, "refusals changed nothing")

  // The seed script keeps the override; reset restores the seed and clears the marker.
  const seeded = await pricingStore.applyPricingSeed(collections.modelPricing, [pricing.seedDocFor(entry)])
  assert.deepEqual(seeded.overridden, [entry.id])
  assert.deepEqual(await actions.resetModelPrice({ modelId: entry.id }), { ok: true, data: { enabled: true } })
  const reset = await collections.modelPricing.findOne({ modelId: entry.id })
  assert.equal(reset.overriddenAt, undefined)
  assert.equal(reset.overriddenBy, undefined)
  assert.deepEqual(price.fromPrice(entry.id, await rulesFromRoute()), seedFrom)

  const rows = await reads.listAdminModels()
  assert.equal(rows.length, MODELS.length)
  const row = rows.find((item) => item.id === entry.id)
  assert.equal(row.enabled, true)
  assert.deepEqual(row.from, seedFrom)
})

test("presets: created and updated only when validatePreset accepts them", SLOW, async (t) => {
  if (!needsMongo(t)) return
  as(ADMIN)
  assert.deepEqual(await actions.savePreset(presetForm()), { ok: true, data: { slug: "admin-test-effect" } })
  const created = await collections.presets.findOne({ slug: "admin-test-effect" })
  assert.equal(created.title, "Admin Test Effect")
  assert.ok(created.createdAt instanceof Date)
  assert.equal((await reads.listAdminPresets())[0].problem, null)

  const refusals = [
    [{}, /already exists|exists/],
    [{ slug: "admin-bad-model", modelId: "no-such-model" }, /not in the catalog/],
    [{ slug: "admin-bad-surface", surface: "image" }, /is a video model/],
    [{ slug: "admin-bad-json", settingsJson: "{nope" }, /settings JSON does not parse/],
    [{ slug: "admin-bad-setting", settingsJson: JSON.stringify({ noSuchSetting: 1 }) }, /Preset "admin-bad-setting"/],
    [{ slug: "admin-bad-inputs", inputsJson: JSON.stringify([{ role: "start" }]) }, /Inputs must be/],
    [{ slug: "Not A Slug" }, /^Invalid slug/],
    [{ slug: "admin-bad-cover", coverUrl: "javascript:alert(1)" }, /Preset "admin-bad-cover"/],
  ]
  for (const [overrides, message] of refusals) {
    const result = await actions.savePreset(presetForm(overrides))
    assert.equal(result.ok, false, JSON.stringify(overrides))
    assert.match(result.error, message)
  }
  assert.equal(await collections.presets.countDocuments(), 1)

  // Update with a new slug and no description: the old slug goes, the field is removed.
  const renamed = await actions.savePreset(presetForm({ originalSlug: "admin-test-effect", slug: "admin-test-renamed", title: "Renamed", description: "" }))
  assert.deepEqual(renamed, { ok: true, data: { slug: "admin-test-renamed" } })
  assert.equal(await collections.presets.findOne({ slug: "admin-test-effect" }), null)
  const updated = await collections.presets.findOne({ slug: "admin-test-renamed" })
  assert.equal(updated.title, "Renamed")
  assert.equal("description" in updated, false)
  assert.equal(updated.createdAt.getTime(), created.createdAt.getTime())
  const invalidUpdate = await actions.savePreset(presetForm({ originalSlug: "admin-test-renamed", slug: "admin-test-renamed", settingsJson: JSON.stringify({ duration: 999 }) }))
  assert.equal(invalidUpdate.ok, false)
  assert.equal((await collections.presets.findOne({ slug: "admin-test-renamed" })).settings.duration, JSON.parse(presetForm().settingsJson).duration)
  assert.match((await actions.savePreset(presetForm({ originalSlug: "gone-preset" }))).error, /no longer exists/)

  assert.deepEqual(await actions.deletePreset({ slug: "admin-test-renamed" }), { ok: true, data: null })
  assert.match((await actions.deletePreset({ slug: "admin-test-renamed" })).error, /no longer exists/)
})

test("moderation: unpublish removes the item from public reads; dismiss keeps it", SLOW, async (t) => {
  if (!needsMongo(t)) return
  const reported = await publishedGeneration()
  const other = await publishedGeneration()
  await report(reported._id, MEMBER, "spam", "Posted it ten times")
  await report(reported._id, ADMIN, "spam")
  await report(other._id, MEMBER, "copyright")
  as(ADMIN)
  assert.ok(await read.getPublicGeneration(reported._id))

  const groups = await reads.listReportGroups()
  assert.equal(groups.length, 2)
  const group = groups.find((item) => item.generationId === reported._id)
  assert.equal(group.count, 2)
  assert.deepEqual(group.reasons, [{ reason: "spam", count: 2 }])
  assert.deepEqual(group.notes, ["Posted it ten times"])
  assert.equal(group.ownerEmail, `${OWNER}@example.com`)
  assert.equal(group.generation.isPublic, true)
  assert.equal(group.generation.media.kind, "image")

  assert.deepEqual(await actions.moderateGeneration({ generationId: reported._id, action: "unpublish" }), { ok: true, data: { resolved: 2 } })
  assert.equal(await read.getPublicGeneration(reported._id), null)
  const feed = await read.listCommunityFeed()
  assert.deepEqual(feed.items.map((item) => item.id), [other._id])
  const closed = await collections.reports.find({ generationId: reported._id }).toArray()
  assert.ok(closed.every((item) => item.resolution === "unpublished" && item.resolvedBy === ADMIN && item.resolvedAt instanceof Date))

  assert.deepEqual(await actions.moderateGeneration({ generationId: other._id, action: "dismiss" }), { ok: true, data: { resolved: 1 } })
  assert.ok(await read.getPublicGeneration(other._id), "a dismissed report keeps the item public")
  assert.equal((await collections.reports.findOne({ generationId: other._id })).resolution, "dismissed")
  assert.deepEqual(await reads.listReportGroups(), [])
  assert.match((await actions.moderateGeneration({ generationId: "nope", action: "dismiss" })).error, /^Invalid generationId/)
})

test("link pages: staff disable a page (a 404 at /l/[slug]) and enable it again", SLOW, async (t) => {
  if (!needsMongo(t)) return
  const linkRead = await import("../lib/link-pages/read.ts")
  const now = new Date()
  const id = crypto.randomUUID()
  await collections.linkPages.deleteMany({})
  await collections.linkPages.insertOne({
    _id: id, userId: OWNER, slug: "owner-page", displayName: "Owner", bio: "", adult: true, aiCharacter: true,
    buttons: [{ label: "Chat me", url: "https://www.fanvue.com/owner" }], createdAt: now, updatedAt: now,
  })
  as(ADMIN)
  const [row] = await reads.listAdminLinkPages()
  assert.equal(row.id, id)
  assert.deepEqual(row.domains, ["fanvue.com"])
  assert.equal(row.ownerEmail, `${OWNER}@example.com`)
  assert.ok(await linkRead.getPublicLinkPage("owner-page"))

  assert.deepEqual(await actions.setLinkPageDisabled({ id, disabled: true }), { ok: true, data: { disabled: true } })
  const disabled = await collections.linkPages.findOne({ _id: id })
  assert.equal(disabled.disabled, true)
  assert.equal(disabled.disabledBy, ADMIN)
  assert.equal(await linkRead.getPublicLinkPage("owner-page"), null)
  assert.deepEqual((await reads.listAdminLinkPages({ disabledOnly: true })).map((r) => r.id), [id])

  assert.deepEqual(await actions.setLinkPageDisabled({ id, disabled: false }), { ok: true, data: { disabled: false } })
  const enabled = await collections.linkPages.findOne({ _id: id })
  assert.equal(enabled.disabled, undefined)
  assert.equal(enabled.disabledBy, undefined)
  assert.ok(await linkRead.getPublicLinkPage("owner-page"))
  assert.match((await actions.setLinkPageDisabled({ id: crypto.randomUUID(), disabled: true })).error, /no longer exists/)
})

test("admin reads: user search by email prefix or id, overview counts", SLOW, async (t) => {
  if (!needsMongo(t)) return
  const hits = await reads.searchUsers({ q: "64D00000000000000000000" })
  assert.deepEqual(hits.map((user) => user.id).sort(), [ADMIN, MEMBER, OWNER])
  assert.deepEqual((await reads.searchUsers({ q: MEMBER })).map((user) => user.email), [`${MEMBER}@example.com`])
  assert.deepEqual(await reads.searchUsers({ q: "zzz(" }), [])
  const member = await reads.getAdminUser(MEMBER)
  assert.deepEqual(member.credits, { subscription: 50, topup: 10 })
  assert.equal(await reads.getAdminUser("nope"), null)

  const now = new Date()
  await publishedGeneration({ createdAt: now, status: "failed", isPublic: false, chargeWaived: "admin", listCost: 12 })
  await publishedGeneration({ createdAt: now, chargeWaived: "admin", listCost: 30 })
  await publishedGeneration({ createdAt: new Date(now.getTime() - 3 * 24 * 3600 * 1000), chargeWaived: "admin", listCost: 99 })
  const overview = await reads.getAdminOverview(now)
  assert.equal(overview.users, 3)
  assert.equal(overview.generationsTodayTotal, 2)
  assert.equal(overview.generationsToday.failed, 1)
  assert.equal(overview.waivedListCostToday, 42)
  assert.equal(overview.waivedRunsToday, 2)

  const failed = await reads.listAdminGenerations({ status: "failed" })
  assert.equal(failed.rows.length, 1)
  assert.equal(failed.rows[0].waived, true)
  assert.equal((await reads.listAdminGenerations({ user: `${OWNER}@EXAMPLE.com` })).rows.length, 3)
  assert.equal((await reads.listAdminGenerations({ user: "nobody@example.com" })).unknownUser, true)
})
