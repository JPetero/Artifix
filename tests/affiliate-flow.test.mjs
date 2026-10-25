import assert from "node:assert/strict"
import { after, before, beforeEach, test } from "node:test"

import {
  ADMIN,
  ALICE,
  BOB,
  CAROL,
  DAY,
  SLOW,
  as,
  fakeNetwork,
  invoice,
  refund,
  resetAffiliateData,
  signed,
  startAffiliateHarness,
  topupSession,
} from "./affiliate-harness.mjs"

// Affiliate codes, attribution, discounts and commissions (decision 13.30)
// against a real MongoDB, a fake Paddle API behind a stubbed fetch and
// signed Paddle webhook events (decision 13.39).

let h
let lib

before(async () => {
  h = await startAffiliateHarness("artifix-test-affiliates")
  if (h.skip) return
  lib = {
    admin: await import("../lib/affiliates/admin-actions.ts"),
    codes: await import("../lib/affiliates/codes.ts"),
    payments: await import("../lib/affiliates/payments.ts"),
    balance: await import("../lib/affiliates/balance.ts"),
    reads: await import("../lib/affiliates/reads.ts"),
    actions: await import("../lib/affiliates/actions.ts"),
    checkout: await import("../lib/billing/checkout.ts"),
    discounts: await import("../lib/affiliates/paddle-discounts.ts"),
    webhook: await import("../lib/billing/webhook.ts"),
  }
}, SLOW)

after(async () => {
  delete globalThis.__ObjectId
  if (h && !h.skip) await h.stop()
})

beforeEach(async () => {
  if (!h || h.skip) return
  await resetAffiliateData(h)
  lib.discounts.resetKnownDiscounts()
})

function needsMongo(t) {
  if (h.skip) {
    t.skip(h.skip)
    return false
  }
  t.mock.method(console, "info", () => {})
  t.mock.method(console, "warn", () => {})
  // Expected alerts (a test top-up off the plans.ts price, an unknown charge).
  t.mock.method(console, "error", () => {})
  return true
}

async function deliver(request) {
  const response = await lib.webhook.handlePaddleWebhook(request(), {
    defer: () => {},
  })
  return { status: response.status, body: await response.json() }
}

async function createCode(code = "alice-10", email = "alice@example.com") {
  as(ADMIN)
  const result = await lib.admin.adminCreateAffiliateCode({
    code,
    affiliateEmail: email,
  })
  as(null)
  assert.ok(result.ok, result.error)
  return result.data
}

const earnings = (filter = {}) =>
  h.collections.affiliateEarnings.find(filter).sort({ _id: 1 }).toArray()

test("admin actions refuse members and signed-out callers", SLOW, async (t) => {
  if (!needsMongo(t)) return
  fakeNetwork(t)
  for (const who of [null, BOB]) {
    as(who)
    for (const call of [
      () =>
        lib.admin.adminCreateAffiliateCode({
          code: "NOPE",
          affiliateEmail: "alice@example.com",
        }),
      () =>
        lib.admin.adminSetAffiliateCodeActive({
          id: "64e0000000000000000000ff",
          active: false,
        }),
      () => lib.admin.adminApprovePayout({ id: "64e0000000000000000000ff" }),
    ]) {
      const result = await call()
      assert.deepEqual(result, { ok: false, error: "Not found." })
    }
  }
  assert.equal(await h.collections.affiliateCodes.countDocuments({}), 0)
})

test(
  "a code is created upper-case and unique case-insensitively, with no provider call",
  SLOW,
  async (t) => {
    if (!needsMongo(t)) return
    const calls = fakeNetwork(t)
    const created = await createCode("alice-10")
    assert.equal(created.code, "ALICE-10")
    const record = await h.collections.affiliateCodes.findOne({
      code: "ALICE-10",
    })
    assert.equal(record.affiliateUserId, ALICE)
    assert.deepEqual(
      [record.discountPercent, record.commissionPercent, record.windowMonths],
      [10, 10, 12]
    )
    assert.equal(calls.length, 0, "Paddle discounts are made at checkout")

    as(ADMIN)
    const duplicate = await lib.admin.adminCreateAffiliateCode({
      code: "Alice-10",
      affiliateEmail: "bob@example.com",
    })
    assert.equal(duplicate.ok, false)
    assert.match(duplicate.error, /already exists/)
    const bad = await lib.admin.adminCreateAffiliateCode({
      code: "a!",
      affiliateEmail: "bob@example.com",
    })
    assert.equal(bad.ok, false)
    const nobody = await lib.admin.adminCreateAffiliateCode({
      code: "GHOST",
      affiliateEmail: "nobody@example.com",
    })
    assert.match(nobody.error, /No account/)
  }
)

test(
  "applying a code checks self-referral and deactivation",
  SLOW,
  async (t) => {
    if (!needsMongo(t)) return
    fakeNetwork(t)
    await createCode("ALICE-10")
    const own = await lib.codes.checkCodeForBuyer("alice-10", ALICE)
    assert.deepEqual(own, {
      ok: false,
      message: "You can't use your own affiliate code.",
    })
    assert.equal((await lib.codes.checkCodeForBuyer("alice-10", BOB)).ok, true)
    assert.equal((await lib.codes.checkCodeForBuyer("alice-10", null)).ok, true)
    // Signed in as the affiliate, applying their own code is refused.
    as(ALICE)
    const applied = await lib.actions.applyAffiliateCode({ code: "ALICE-10" })
    assert.deepEqual(applied, {
      ok: false,
      error: "You can't use your own affiliate code.",
    })
    const record = await h.collections.affiliateCodes.findOne({})
    as(ADMIN)
    assert.ok(
      (
        await lib.admin.adminSetAffiliateCodeActive({
          id: record._id.toHexString(),
          active: false,
        })
      ).ok
    )
    assert.deepEqual(await lib.codes.checkCodeForBuyer("ALICE-10", BOB), {
      ok: false,
      message: "That code is no longer active.",
    })
  }
)

test(
  "checkout attaches a shared Paddle discount by id with the code in custom_data, never for the affiliate",
  SLOW,
  async (t) => {
    if (!needsMongo(t)) return
    const calls = fakeNetwork(t)
    await createCode("ALICE-10")
    await lib.checkout.createCheckoutForUser(
      BOB,
      { kind: "subscription", plan: "plus", interval: "monthly" },
      { affiliateCode: "alice-10" }
    )
    const created = calls.filter(
      (c) => c.method === "POST" && c.path === "/discounts"
    )
    assert.equal(created.length, 1)
    assert.deepEqual(created[0].json, {
      description: "Affiliate 10% off (12 monthly billing periods)",
      type: "percentage",
      amount: "10",
      enabled_for_checkout: false,
      code: "ARTIFIXAFF10M12",
      recur: true,
      maximum_recurring_intervals: 12,
      custom_data: { artifix: "affiliate" },
    })
    const txns = () =>
      calls.filter((c) => c.method === "POST" && c.path === "/transactions")
    const first = txns()[0].json
    assert.equal(first.discount_id, `dsc_${"1".padStart(26, "0")}`)
    assert.equal(first.custom_data.affiliateCode, "ALICE-10")
    assert.equal(first.customer_id, "ctm_bob")
    // The affiliate's own checkout ignores the cookie.
    await lib.checkout.createCheckoutForUser(
      ALICE,
      { kind: "subscription", plan: "plus", interval: "monthly" },
      { affiliateCode: "ALICE-10" }
    )
    const own = txns()[1].json
    assert.equal(own.discount_id, undefined)
    assert.equal(own.custom_data.affiliateCode, undefined)
    // An annual plan: 12 months is one annual billing period.
    await lib.checkout.createCheckoutForUser(
      CAROL,
      { kind: "subscription", plan: "plus", interval: "annual" },
      { affiliateCode: "ALICE-10" }
    )
    // A top-up: a one-time discount.
    await lib.checkout.createCheckoutForUser(
      CAROL,
      { kind: "topup", pack: "small" },
      { affiliateCode: "ALICE-10" }
    )
    const made = calls
      .filter((c) => c.method === "POST" && c.path === "/discounts")
      .map((c) => [c.json.code, c.json.recur, c.json.maximum_recurring_intervals])
    assert.deepEqual(made, [
      ["ARTIFIXAFF10M12", true, 12],
      ["ARTIFIXAFF10Y1", true, 1],
      ["ARTIFIXAFF10ONCE", false, null],
    ])
    const pack = txns()[3].json
    assert.equal(pack.custom_data.kind, "topup")
    assert.equal(pack.custom_data.affiliateCode, "ALICE-10")
    assert.equal(pack.discount_id, `dsc_${"3".padStart(26, "0")}`)
    // A second checkout finds the discount by its code instead of making another.
    lib.discounts.resetKnownDiscounts()
    await lib.checkout.createCheckoutForUser(
      CAROL,
      { kind: "topup", pack: "medium" },
      { affiliateCode: "ALICE-10" }
    )
    assert.equal(
      calls.filter((c) => c.method === "POST" && c.path === "/discounts")
        .length,
      3
    )
    assert.equal(txns()[4].json.discount_id, pack.discount_id)
  }
)

test(
  "the first paid invoice attributes the customer once; commission is 10% of the net paid, pending for the hold, and webhooks are idempotent",
  SLOW,
  async (t) => {
    if (!needsMongo(t)) return
    fakeNetwork(t)
    await createCode("ALICE-10")
    await createCode("CAROL-10", "carol@example.com")
    const paidAt = new Date("2026-01-31T10:00:00Z")
    const event = signed(
      "invoice.paid",
      invoice("txn_1", { code: "ALICE-10", paidAt, tax: 0 })
    )
    assert.equal((await deliver(event)).status, 200)
    assert.deepEqual((await deliver(event)).body, {
      received: true,
      duplicate: true,
    })
    // The same invoice under a second event id changes nothing either.
    assert.equal(
      (
        await deliver(
          signed("transaction.completed", invoice("txn_1", { code: "ALICE-10", paidAt }))
        )
      ).status,
      200
    )
    const referral = await h.collections.affiliateReferrals.findOne({
      customerUserId: BOB,
    })
    assert.equal(referral.code, "ALICE-10")
    assert.equal(referral.affiliateUserId, ALICE)
    assert.equal(referral.firstPaidAt.toISOString(), paidAt.toISOString())
    // 12 calendar months, clamped to the month's end (Jan 31 → Jan 31 next year).
    assert.equal(
      referral.windowEndsAt.toISOString(),
      "2027-01-31T10:00:00.000Z"
    )
    const entries = await earnings()
    assert.equal(entries.length, 1)
    assert.equal(entries[0].amountCents, 270)
    assert.equal(entries[0].baseCents, 2700)
    assert.equal(entries[0].status, "pending")
    assert.equal(
      entries[0].availableAt.toISOString(),
      new Date(paidAt.getTime() + 14 * DAY).toISOString()
    )
    const payment = await h.collections.billingPayments.findOne({
      sourceId: "txn_1",
    })
    assert.deepEqual(
      [
        payment.grossCents,
        payment.discountCents,
        payment.netCents,
        payment.commissionCents,
      ],
      [3000, 300, 2700, 270]
    )
    assert.equal(await h.collections.billingPayments.countDocuments({}), 1)
    const code = await h.collections.affiliateCodes.findOne({
      code: "ALICE-10",
    })
    assert.equal(code.redemptions, 1)

    // A later invoice carrying another code does not move the customer.
    await deliver(
      signed(
        "transaction.completed",
        invoice("txn_2", {
          code: "CAROL-10",
          paidAt: new Date(paidAt.getTime() + 30 * DAY),
        })
      )
    )
    const again = await h.collections.affiliateReferrals.find({}).toArray()
    assert.equal(again.length, 1)
    assert.equal(again[0].code, "ALICE-10")
    const second = await earnings({ sourceId: "txn_2" })
    assert.equal(second[0].affiliateUserId, ALICE)
  }
)

test(
  "commission is computed on the amount paid excluding tax",
  SLOW,
  async (t) => {
    if (!needsMongo(t)) return
    fakeNetwork(t)
    await createCode("ALICE-10")
    await deliver(
      signed(
        "transaction.completed",
        invoice("txn_tax", { code: "ALICE-10", amountPaid: 2970, tax: 270 })
      )
    )
    const [entry] = await earnings()
    assert.equal(entry.baseCents, 2700)
    assert.equal(entry.amountCents, 270)
    // A top-up: total 900 after a 100 discount, 81 tax inside it.
    await deliver(
      signed(
        "transaction.completed",
        topupSession("txn_carol", {
          userId: CAROL,
          customer: "ctm_carol",
          code: "ALICE-10",
          total: 981,
          discount: 100,
          tax: 81,
        })
      )
    )
    const topup = await earnings({ sourceId: "txn_carol" })
    assert.equal(topup[0].baseCents, 900)
    assert.equal(topup[0].amountCents, 90)
  }
)

test(
  "discount and commission apply for 12 months from the first payment, then stop",
  SLOW,
  async (t) => {
    if (!needsMongo(t)) return
    const calls = fakeNetwork(t)
    await createCode("ALICE-10")
    const first = new Date("2026-03-15T00:00:00Z")
    await deliver(
      signed(
        "transaction.completed",
        invoice("txn_m0", { code: "ALICE-10", paidAt: first })
      )
    )
    const month = (n) => new Date(Date.UTC(2026, 2 + n, 15))
    await deliver(
      signed("transaction.completed", invoice("txn_m11", { paidAt: month(11) }))
    )
    await deliver(
      signed("transaction.completed", invoice("txn_m12", { paidAt: month(12) }))
    )
    await deliver(
      signed("transaction.completed", invoice("txn_m13", { paidAt: month(13) }))
    )
    const bySource = Object.fromEntries(
      (await earnings()).map((e) => [e.sourceId, e.amountCents])
    )
    assert.deepEqual(bySource, { txn_m0: 270, txn_m11: 270 })
    // Revenue is still recorded after the window.
    assert.equal(await h.collections.billingPayments.countDocuments({}), 4)

    // Checkout inside the window: a discount for the months left (no stacking).
    const at8 = await lib.payments.resolveCheckoutDiscount(
      BOB,
      "SOMETHING-ELSE",
      "monthly",
      new Date(Date.UTC(2026, 10, 15))
    )
    assert.equal(at8.code, "ALICE-10")
    const four = calls.find(
      (c) => c.method === "POST" && c.json?.code === "ARTIFIXAFF10M4"
    )
    assert.equal(four.json.maximum_recurring_intervals, 4)
    assert.equal(at8.discountId, `dsc_${"1".padStart(26, "0")}`)
    const topup = await lib.payments.resolveCheckoutDiscount(
      BOB,
      null,
      "payment",
      new Date(Date.UTC(2026, 10, 15))
    )
    assert.ok(topup.discountId)
    assert.ok(
      calls.some(
        (c) => c.method === "POST" && c.json?.code === "ARTIFIXAFF10ONCE"
      )
    )
    // After the window: no discount, even with a code.
    assert.equal(
      await lib.payments.resolveCheckoutDiscount(
        BOB,
        "ALICE-10",
        "monthly",
        month(12)
      ),
      null
    )
  }
)

test(
  "a refund reverses the matching share of the commission, once per adjustment",
  SLOW,
  async (t) => {
    if (!needsMongo(t)) return
    fakeNetwork(t)
    await createCode("ALICE-10")
    await deliver(
      signed("transaction.completed", invoice("txn_r", { code: "ALICE-10" }))
    )
    // Half refunded, delivered twice (created, then updated): one reversal.
    await deliver(signed("adjustment.created", refund("adj_1", "txn_r", 1350)))
    await deliver(signed("adjustment.updated", refund("adj_1", "txn_r", 1350)))
    let reversals = await earnings({ kind: "reversal" })
    assert.deepEqual(
      reversals.map((e) => [e.amountCents, e.status, e.source, e.sourceId]),
      [[-135, "pending", "paddle_adjustment", "adj_1"]]
    )
    // The other half, as a chargeback.
    await deliver(
      signed(
        "adjustment.created",
        refund("adj_2", "txn_r", 1350, "chargeback")
      )
    )
    reversals = await earnings({ kind: "reversal" })
    assert.deepEqual(
      reversals.map((e) => e.amountCents),
      [-135, -135]
    )
    const payment = await h.collections.billingPayments.findOne({
      sourceId: "txn_r",
    })
    assert.equal(payment.refundedCents, 2700)
    assert.deepEqual(payment.adjustmentIds, ["adj_1", "adj_2"])
    const balance = await lib.balance.getAffiliateBalance(ALICE)
    assert.equal(balance.pendingCents, 0)
    // A refund still pending approval changes nothing.
    await deliver(
      signed("adjustment.created", {
        ...refund("adj_3", "txn_r", 100),
        status: "pending_approval",
      })
    )
    assert.equal((await earnings({ kind: "reversal" })).length, 2)
  }
)

test(
  "commissions become available after the hold; a refund after withdrawal can take the balance below zero",
  SLOW,
  async (t) => {
    if (!needsMongo(t)) return
    fakeNetwork(t)
    await createCode("ALICE-10")
    const paidAt = new Date(Date.now() - 20 * DAY)
    await deliver(
      signed(
        "transaction.completed",
        invoice("txn_h", {
          code: "ALICE-10",
          paidAt,
          amountPaid: 27000,
          discount: 3000,
        })
      )
    )
    assert.equal(
      await lib.payments.releaseHeldEarnings(
        new Date(paidAt.getTime() + 13 * DAY)
      ),
      0
    )
    let balance = await lib.balance.getAffiliateBalance(ALICE)
    assert.deepEqual([balance.pendingCents, balance.availableCents], [2700, 0])
    assert.equal(
      await lib.payments.releaseHeldEarnings(
        new Date(paidAt.getTime() + 15 * DAY)
      ),
      1
    )
    balance = await lib.balance.getAffiliateBalance(ALICE)
    assert.deepEqual([balance.pendingCents, balance.availableCents], [0, 2700])
    // Withdraw it all (paid), then the customer is refunded in full.
    await h.collections.payoutRequests.insertOne({
      userId: ALICE,
      amountCents: 2700,
      currency: "usd",
      methodId: "64e0000000000000000000aa",
      method: "mock",
      methodLabel: "Mock",
      status: "paid",
      idempotencyKey: "payout-x",
      submitAttempts: 1,
      requestedAt: new Date(),
      paidAt: new Date(),
      updatedAt: new Date(),
    })
    await deliver(
      signed("adjustment.created", refund("adj_h", "txn_h", 27000))
    )
    balance = await lib.balance.getAffiliateBalance(ALICE)
    assert.equal(balance.availableCents, -2700)
    assert.equal(balance.paidCents, 2700)
  }
)

test(
  "the dashboard shows codes, anonymized customers and balances only to the affiliate",
  SLOW,
  async (t) => {
    if (!needsMongo(t)) return
    fakeNetwork(t)
    await createCode("ALICE-10")
    await deliver(signed("transaction.completed", invoice("txn_d", { code: "ALICE-10" })))
    const dashboard = await lib.reads.getAffiliateDashboard(ALICE)
    assert.equal(
      dashboard.codes[0].shareUrl,
      "http://localhost:3105/pricing?ref=ALICE-10"
    )
    assert.equal(dashboard.referrals.length, 1)
    assert.equal(
      dashboard.referrals[0].alias,
      `Customer ${BOB.slice(-6).toUpperCase()}`
    )
    assert.ok(!JSON.stringify(dashboard).includes("bob@example.com"))
    assert.equal(dashboard.balance.pendingCents, 270)
    assert.ok(dashboard.options.some((option) => option.id === "mock"))
    assert.equal(await lib.reads.getAffiliateDashboard(BOB), null)
  }
)
