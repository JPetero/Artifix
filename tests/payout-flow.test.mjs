import assert from "node:assert/strict"
import { after, before, beforeEach, test } from "node:test"

import {
  ADMIN,
  ALICE,
  BOB,
  SLOW,
  as,
  fakeNetwork,
  resetAffiliateData,
  startAffiliateHarness,
} from "./affiliate-harness.mjs"

// Payout methods and withdrawals (decision 13.30): minimum, balance and
// admin approval, the mock provider's success and failure (funds return),
// retries with one idempotency key, ownership, and the PayPal and GCash
// (Xendit) adapters against a fake network.

const CALLBACK_TOKEN = "xendit-callback-token-0123456789"

let h
let lib

before(async () => {
  h = await startAffiliateHarness("artifix-test-payouts", {
    PAYPAL_CLIENT_ID: "paypal-client-id",
    PAYPAL_CLIENT_SECRET: "paypal-client-secret",
    XENDIT_SECRET_KEY: "xnd_development_fakeKey",
    XENDIT_USD_PHP_RATE: "56.5",
    XENDIT_CALLBACK_TOKEN: CALLBACK_TOKEN,
  })
  if (h.skip) return
  lib = {
    admin: await import("../lib/affiliates/admin-actions.ts"),
    actions: await import("../lib/payouts/actions.ts"),
    withdrawals: await import("../lib/payouts/withdrawals.ts"),
    balance: await import("../lib/affiliates/balance.ts"),
    registry: await import("../lib/payouts/registry.ts"),
    xendit: await import("../app/api/webhooks/xendit/route.ts"),
    cron: await import("../app/api/cron/affiliates/route.ts"),
  }
}, SLOW)

after(async () => {
  delete globalThis.__ObjectId
  if (h && !h.skip) await h.stop()
})

beforeEach(async () => {
  if (!h || h.skip) return
  await resetAffiliateData(h)
})

function needsMongo(t) {
  if (h.skip) {
    t.skip(h.skip)
    return false
  }
  t.mock.method(console, "info", () => {})
  return true
}

/** Gives ALICE `cents` of available commission. */
async function earn(cents, userId = ALICE) {
  await h.collections.affiliateEarnings.insertOne({
    affiliateUserId: userId,
    kind: "commission",
    amountCents: cents,
    currency: "usd",
    status: "available",
    availableAt: new Date(Date.now() - 1000),
    source: "test",
    sourceId: `earn-${Math.random()}`,
    createdAt: new Date(),
  })
}

async function linkMock(userId = ALICE) {
  as(userId)
  const linked = await lib.actions.linkPayoutMethod({ method: "mock" })
  assert.ok(linked.ok, linked.error)
  return linked.data.methodId
}

async function request(amountCents, methodId) {
  as(ALICE)
  return lib.actions.requestPayout({ amountCents, methodId })
}

async function approve(id) {
  as(ADMIN)
  const result = await lib.admin.adminApprovePayout({ id })
  as(ALICE)
  return result
}

const payout = (id) =>
  h.collections.payoutRequests.findOne({ _id: new h.ObjectId(id) })

test("only configured methods are offered", SLOW, async (t) => {
  if (!needsMongo(t)) return
  const ids = lib.registry.availableMethods().map((option) => option.id)
  assert.deepEqual(ids.sort(), ["gcash", "mock", "paypal"])
  as(ALICE)
  const wise = await lib.actions.linkPayoutMethod({
    method: "wise",
    fields: {
      email: "a@example.com",
      accountHolderName: "A B",
      currency: "USD",
    },
  })
  assert.deepEqual(wise, {
    ok: false,
    error: "That payout method isn't available.",
  })
})

test(
  "withdrawals need the minimum, the balance and a ready method, one at a time",
  SLOW,
  async (t) => {
    if (!needsMongo(t)) return
    const methodId = await linkMock()
    await earn(3000)
    assert.match(
      (await request(1999, methodId)).error,
      /minimum withdrawal is \$20\.00/
    )
    assert.match((await request(3001, methodId)).error, /up to \$30\.00/)
    const ok = await request(2500, methodId)
    assert.ok(ok.ok, ok.error)
    assert.equal((await payout(ok.data.id)).status, "pending_review")
    let balance = await lib.balance.getAffiliateBalance(ALICE)
    assert.deepEqual(
      [balance.availableCents, balance.inFlightCents],
      [500, 2500]
    )
    assert.match(
      (await request(2000, methodId)).error,
      /already have a withdrawal/
    )
    // Concurrent requests never spend the same funds.
    await h.collections.payoutRequests.deleteMany({})
    const results = await Promise.all([
      request(2000, methodId),
      request(2000, methodId),
    ])
    assert.equal(results.filter((r) => r.ok).length, 1)
    balance = await lib.balance.getAffiliateBalance(ALICE)
    assert.equal(balance.availableCents, 1000)
  }
)

test("another user's methods and requests are not found", SLOW, async (t) => {
  if (!needsMongo(t)) return
  const methodId = await linkMock()
  await earn(3000)
  const { data } = await request(2500, methodId)
  as(BOB)
  assert.deepEqual(await lib.actions.cancelPayout({ id: data.id }), {
    ok: false,
    error: "This withdrawal can no longer be canceled.",
  })
  assert.deepEqual(await lib.actions.removePayoutMethod({ id: methodId }), {
    ok: false,
    error: "Not found.",
  })
  const bobMethod = await linkMock(BOB)
  as(BOB)
  await earn(3000, BOB)
  assert.deepEqual(
    await lib.actions.requestPayout({ amountCents: 2500, methodId }),
    {
      ok: false,
      error: "Not found.",
    }
  )
  assert.ok(
    (
      await lib.actions.requestPayout({
        amountCents: 2500,
        methodId: bobMethod,
      })
    ).ok
  )
  // Members cannot approve.
  assert.deepEqual(await lib.admin.adminApprovePayout({ id: data.id }), {
    ok: false,
    error: "Not found.",
  })
  as(null)
  assert.equal(
    (await lib.actions.requestPayout({ amountCents: 2500, methodId })).ok,
    false
  )
})

test(
  "approval sends through the provider; the sync settles it as paid",
  SLOW,
  async (t) => {
    if (!needsMongo(t)) return
    const methodId = await linkMock()
    await earn(3000)
    const { data } = await request(2500, methodId)
    const approved = await approve(data.id)
    assert.deepEqual(approved, { ok: true, data: { status: "processing" } })
    let row = await payout(data.id)
    assert.equal(row.providerRef, `mock_payout-${data.id}`)
    assert.equal(row.reviewedBy, ADMIN)
    // A second approval is refused.
    assert.equal((await approve(data.id)).ok, false)
    // The cron route settles it.
    process.env.CRON_SECRET = "cron-secret-0123456789abcdefghijklmnop"
    h.resetEnv()
    const unauthorized = await lib.cron.GET(
      new Request("http://localhost/api/cron/affiliates")
    )
    assert.equal(unauthorized.status, 401)
    const response = await lib.cron.GET(
      new Request("http://localhost/api/cron/affiliates", {
        headers: { authorization: `Bearer ${process.env.CRON_SECRET}` },
      })
    )
    assert.equal(response.status, 200)
    assert.equal((await response.json()).payouts.paid, 1)
    delete process.env.CRON_SECRET
    h.resetEnv()
    row = await payout(data.id)
    assert.equal(row.status, "paid")
    const balance = await lib.balance.getAffiliateBalance(ALICE)
    assert.deepEqual([balance.availableCents, balance.paidCents], [500, 2500])
  }
)

test(
  "a failed payout or a declined request returns the funds",
  SLOW,
  async (t) => {
    if (!needsMongo(t)) return
    const methodId = await linkMock()
    await earn(3000)
    globalThis.__mockPayout = { create: "failed" }
    const first = await request(2500, methodId)
    await approve(first.data.id)
    let row = await payout(first.data.id)
    assert.equal(row.status, "failed")
    assert.equal(row.failureReason, "Mock failure")
    assert.equal(
      (await lib.balance.getAffiliateBalance(ALICE)).availableCents,
      3000
    )
    // Paid at first, failed later (returned by the provider).
    globalThis.__mockPayout = { create: "processing", status: "failed" }
    const second = await request(2500, methodId)
    await approve(second.data.id)
    await lib.withdrawals.syncOpenWithdrawals()
    assert.equal((await payout(second.data.id)).status, "failed")
    assert.equal(
      (await lib.balance.getAffiliateBalance(ALICE)).availableCents,
      3000
    )
    // Declined by an admin.
    const third = await request(2500, methodId)
    as(ADMIN)
    assert.ok(
      (
        await lib.admin.adminRejectPayout({
          id: third.data.id,
          note: "Check your details",
        })
      ).ok
    )
    row = await payout(third.data.id)
    assert.deepEqual(
      [row.status, row.reviewNote],
      ["canceled", "Check your details"]
    )
    assert.equal(
      (await lib.balance.getAffiliateBalance(ALICE)).availableCents,
      3000
    )
  }
)

test(
  "a provider outage leaves the payout processing; the retry reuses the idempotency key",
  SLOW,
  async (t) => {
    if (!needsMongo(t)) return
    t.mock.method(console, "error", () => {})
    const methodId = await linkMock()
    await earn(3000)
    const { data } = await request(2500, methodId)
    globalThis.__mockPayout = { create: "throw" }
    await approve(data.id)
    let row = await payout(data.id)
    assert.deepEqual(
      [row.status, row.providerRef, row.submitAttempts],
      ["processing", undefined, 1]
    )
    globalThis.__mockPayout = { create: "paid" }
    await lib.withdrawals.syncOpenWithdrawals()
    row = await payout(data.id)
    assert.equal(row.status, "paid")
    assert.equal(row.providerRef, `mock_${row.idempotencyKey}`)
    assert.equal(row.submitAttempts, 2)
  }
)

test(
  "PayPal: the payout goes out with PayPal-Request-Id, the email is sealed at rest, and SUCCESS settles it",
  SLOW,
  async (t) => {
    if (!needsMongo(t)) return
    let status = "PENDING"
    const calls = fakeNetwork(t, {
      "api-m.sandbox.paypal.com": (call, json) => {
        if (call.path === "/v1/oauth2/token")
          return json({ access_token: "A21-token", expires_in: 3600 })
        if (call.path === "/v1/payments/payouts" && call.method === "POST")
          return json(
            {
              batch_header: {
                payout_batch_id: "PB-1",
                batch_status: "PENDING",
              },
            },
            201
          )
        if (call.path === "/v1/payments/payouts/PB-1")
          return json({
            batch_header: { payout_batch_id: "PB-1", batch_status: "SUCCESS" },
            items: [{ transaction_status: status }],
          })
        return json({}, 404)
      },
    })
    as(ALICE)
    const linked = await lib.actions.linkPayoutMethod({
      method: "paypal",
      fields: { email: "Alice.Pay@Example.com" },
    })
    assert.ok(linked.ok, linked.error)
    assert.equal(linked.data.label, "PayPal a•••y@example.com")
    const stored = await h.collections.payoutMethods.findOne({
      method: "paypal",
    })
    assert.ok(!JSON.stringify(stored).toLowerCase().includes("alice.pay"))
    await earn(5000)
    const { data } = await lib.actions.requestPayout({
      amountCents: 4200,
      methodId: linked.data.methodId,
    })
    await approve(data.id)
    const create = calls.find((c) => c.path === "/v1/payments/payouts")
    assert.equal(create.headers.get("paypal-request-id"), `payout-${data.id}`)
    assert.equal(create.headers.get("authorization"), "Bearer A21-token")
    assert.equal(create.json.sender_batch_header.sender_batch_id, data.id)
    assert.deepEqual(create.json.items[0].amount, {
      value: "42.00",
      currency: "USD",
    })
    assert.equal(create.json.items[0].receiver, "alice.pay@example.com")
    assert.equal((await payout(data.id)).status, "processing")
    await lib.withdrawals.syncOpenWithdrawals()
    assert.equal((await payout(data.id)).status, "processing")
    status = "SUCCESS"
    await lib.withdrawals.syncOpenWithdrawals()
    assert.equal((await payout(data.id)).status, "paid")
  }
)

test(
  "GCash via Xendit: pesos at the set rate with an Idempotency-key; the callback is token-checked and re-reads the status",
  SLOW,
  async (t) => {
    if (!needsMongo(t)) return
    let status = "ACCEPTED"
    const calls = fakeNetwork(t, {
      "api.xendit.co": (call, json) => {
        if (call.path === "/v2/payouts" && call.method === "POST")
          return json({
            id: "disb-1",
            status: "ACCEPTED",
            reference_id: call.json.reference_id,
          })
        if (call.path === "/v2/payouts/disb-1")
          return json({ id: "disb-1", status })
        return json({}, 404)
      },
    })
    as(ALICE)
    const bad = await lib.actions.linkPayoutMethod({
      method: "gcash",
      fields: { accountNumber: "12345", accountName: "Alice A" },
    })
    assert.equal(bad.ok, false)
    const linked = await lib.actions.linkPayoutMethod({
      method: "gcash",
      fields: { accountNumber: "0917 123 4567", accountName: "Alice A" },
    })
    assert.ok(linked.ok, linked.error)
    assert.equal(linked.data.label, "GCash •••• 4567")
    const stored = await h.collections.payoutMethods.findOne({
      method: "gcash",
    })
    assert.ok(!JSON.stringify(stored).includes("09171234567"))
    await earn(5000)
    const { data } = await lib.actions.requestPayout({
      amountCents: 2000,
      methodId: linked.data.methodId,
    })
    await approve(data.id)
    const create = calls.find((c) => c.path === "/v2/payouts")
    assert.equal(create.headers.get("idempotency-key"), `payout-${data.id}`)
    assert.equal(
      create.headers.get("authorization"),
      `Basic ${Buffer.from("xnd_development_fakeKey:").toString("base64")}`
    )
    assert.deepEqual(
      [create.json.channel_code, create.json.currency, create.json.amount],
      ["PH_GCASH", "PHP", 1130]
    )
    assert.deepEqual(create.json.channel_properties, {
      account_number: "09171234567",
      account_holder_name: "Alice A",
    })
    const callback = (token) =>
      lib.xendit.POST(
        new Request("http://localhost/api/webhooks/xendit", {
          method: "POST",
          headers: {
            "x-callback-token": token,
            "content-type": "application/json",
          },
          body: JSON.stringify({
            event: "payout.succeeded",
            data: { id: "disb-1", status: "SUCCEEDED" },
          }),
        })
      )
    assert.equal((await callback("wrong-token")).status, 401)
    // The body says succeeded, but Xendit still answers ACCEPTED: not paid.
    assert.equal((await callback(CALLBACK_TOKEN)).status, 200)
    assert.equal((await payout(data.id)).status, "processing")
    status = "SUCCEEDED"
    assert.equal((await callback(CALLBACK_TOKEN)).status, 200)
    assert.equal((await payout(data.id)).status, "paid")
  }
)

test(
  "unanswered provider calls never return the funds: past the retry budget the payout is held, not failed (decision 13.35)",
  SLOW,
  async (t) => {
    if (!needsMongo(t)) return
    t.mock.method(console, "error", () => {})
    const methodId = await linkMock()
    await earn(3000)
    const { data } = await request(2500, methodId)
    globalThis.__mockPayout = { create: "throw" }
    await approve(data.id)
    for (let i = 0; i < 6; i++) await lib.withdrawals.syncOpenWithdrawals()
    let row = await payout(data.id)
    assert.equal(row.status, "processing")
    assert.equal(row.heldForReview, true)
    assert.ok(row.unclearAt instanceof Date)
    const attempts = row.submitAttempts
    // Held: the cron no longer resends it, and the funds stay reserved.
    globalThis.__mockPayout = { create: "paid" }
    await lib.withdrawals.syncOpenWithdrawals()
    row = await payout(data.id)
    assert.deepEqual([row.status, row.submitAttempts], ["processing", attempts])
    assert.equal((await lib.balance.getAffiliateBalance(ALICE)).availableCents, 500)
  }
)

test(
  "a refusal after an unanswered call holds the payout instead of returning the funds",
  SLOW,
  async (t) => {
    if (!needsMongo(t)) return
    t.mock.method(console, "error", () => {})
    const methodId = await linkMock()
    await earn(3000)
    const { data } = await request(2500, methodId)
    globalThis.__mockPayout = { create: "throw" }
    await approve(data.id)
    // The method disappears before the resend: failing now could pay twice.
    await h.collections.payoutMethods.deleteMany({ userId: ALICE })
    await lib.withdrawals.syncOpenWithdrawals()
    const row = await payout(data.id)
    assert.deepEqual([row.status, row.heldForReview], ["processing", true])
    assert.equal((await lib.balance.getAffiliateBalance(ALICE)).availableCents, 500)
  }
)
