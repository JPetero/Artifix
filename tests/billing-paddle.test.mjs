import assert from "node:assert/strict"
import { createHmac } from "node:crypto"
import { readFileSync } from "node:fs"
import { readdir, readFile } from "node:fs/promises"
import { registerHooks } from "node:module"
import { join } from "node:path"
import { after, before, beforeEach, test } from "node:test"
import { fileURLToPath } from "node:url"

import ts from "typescript"

import {
  SLOW,
  as,
  balance,
  newUser,
  startHarness,
} from "./generation-harness.mjs"

// Paddle Billing (brief §8, §10; decisions 13.28, 13.39) with no network:
// checkout, plan changes and the portal against a fake Paddle API behind a
// stubbed fetch, and the webhook with events signed as Paddle signs them
// (Paddle-Signature: ts=…;h1=HMAC-SHA256(secret, "ts:body")).
const ALICE = "64b000000000000000000031"
const BOB = "64b000000000000000000032"
const API_KEY = "pdl_sdbx_apikey_01testkey0000000000000000_testkey000000000000000_abc"
const WEBHOOK_SECRET = "pdl_ntfset_01testsecret_0123456789abcdef"
const CLIENT_TOKEN = "test_7d279f61a3499fed520f7cd8c08"
const pri = (name) => `pri_${name}${"0".repeat(26)}`.slice(0, 30)
const PRICE = {
  starter_m: pri("starterm"),
  starter_y: pri("startery"),
  plus_m: pri("plusm"),
  plus_y: pri("plusy"),
  ultra_m: pri("ultram"),
  ultra_y: pri("ultray"),
  pack_s: pri("packs"),
  pack_m: pri("packm"),
  pack_l: pri("packl"),
}
const PRICES = {
  PADDLE_PRICE_STARTER_MONTHLY: PRICE.starter_m,
  PADDLE_PRICE_STARTER_ANNUAL: PRICE.starter_y,
  PADDLE_PRICE_PLUS_MONTHLY: PRICE.plus_m,
  PADDLE_PRICE_PLUS_ANNUAL: PRICE.plus_y,
  PADDLE_PRICE_ULTRA_MONTHLY: PRICE.ultra_m,
  PADDLE_PRICE_ULTRA_ANNUAL: PRICE.ultra_y,
  PADDLE_PRICE_TOPUP_SMALL: PRICE.pack_s,
  PADDLE_PRICE_TOPUP_MEDIUM: PRICE.pack_m,
  PADDLE_PRICE_TOPUP_LARGE: PRICE.pack_l,
}
const AMOUNTS = {
  [PRICE.starter_m]: [1000, "month"],
  [PRICE.starter_y]: [9600, "year"],
  [PRICE.plus_m]: [3000, "month"],
  [PRICE.plus_y]: [28800, "year"],
  [PRICE.ultra_m]: [7500, "month"],
  [PRICE.ultra_y]: [72000, "year"],
  [PRICE.pack_s]: [1000, null],
  [PRICE.pack_m]: [2500, null],
  [PRICE.pack_l]: [5000, null],
}

// The receipt renders a React Email template: Node strips types but not
// JSX, and React Email needs the full react-dom/server (as in auth-flow).
const withoutReactServer = (context) => ({
  ...context,
  conditions: context.conditions.filter((c) => c !== "react-server"),
})
registerHooks({
  resolve(specifier, context, nextResolve) {
    if (
      specifier === "react-dom/server" ||
      context.parentURL?.includes("/node_modules/react-dom/") ||
      context.parentURL?.includes("/react-dom@")
    )
      return nextResolve(specifier, withoutReactServer(context))
    if (specifier.startsWith("@/emails/"))
      return nextResolve(
        new URL(`../${specifier.slice(2)}.tsx`, import.meta.url).href,
        context
      )
    // The shared harness resolves `@/emails/x` to `x.ts` first: these are `.tsx`.
    if (specifier.startsWith("file:") && /\/emails\/[^/]+\.ts$/.test(specifier))
      return nextResolve(`${specifier}x`, context)
    return nextResolve(specifier, context)
  },
  load(url, context, nextLoad) {
    if (!url.endsWith(".tsx")) return nextLoad(url, context)
    const file = fileURLToPath(url)
    const output = ts.transpileModule(readFileSync(file, "utf8"), {
      fileName: file,
      compilerOptions: {
        jsx: ts.JsxEmit.ReactJSX,
        module: ts.ModuleKind.ESNext,
        target: ts.ScriptTarget.ES2022,
      },
    })
    return { format: "module", source: output.outputText, shortCircuit: true }
  },
})

let h
let lib

before(async () => {
  h = await startHarness("artifix-test-billing-paddle", {
    PADDLE_ENV: "sandbox",
    PADDLE_API_KEY: API_KEY,
    PADDLE_WEBHOOK_SECRET: WEBHOOK_SECRET,
    NEXT_PUBLIC_PADDLE_CLIENT_TOKEN: CLIENT_TOKEN,
    ...PRICES,
  })
  if (h.skip) return
  lib = {
    webhook: await import("../lib/billing/webhook.ts"),
    actions: await import("../lib/billing/actions.ts"),
    checkout: await import("../lib/billing/checkout.ts"),
    paddle: await import("../lib/billing/paddle.ts"),
    route: await import("../app/api/webhooks/paddle/route.ts"),
  }
}, SLOW)

after(async () => {
  if (h && !h.skip) await h.stop()
})

beforeEach(async () => {
  if (!h || h.skip) return
  const { collections, ObjectId } = h
  lib.checkout.resetVerifiedPrices()
  await Promise.all([
    collections.users.deleteMany({}),
    collections.creditLedger.deleteMany({}),
    collections.billingEvents.deleteMany({}),
    collections.billingPayments.deleteMany({}),
    collections.rateLimits.deleteMany({}),
  ])
  await newUser(
    collections,
    ObjectId,
    ALICE,
    { subscription: 0, topup: 0 },
    { plan: "free", email: "alice@example.com" }
  )
  await newUser(
    collections,
    ObjectId,
    BOB,
    { subscription: 0, topup: 0 },
    { plan: "plus", email: "bob@example.com" }
  )
  as(ALICE)
})

function needsMongo(t) {
  if (h.skip) {
    t.skip(h.skip)
    return false
  }
  return true
}

const user = (id) => h.collections.users.findOne({ _id: new h.ObjectId(id) })
const ledger = (filter = {}) =>
  h.collections.creditLedger.find(filter).sort({ _id: 1 }).toArray()
const setUser = (id, set) =>
  h.collections.users.updateOne({ _id: new h.ObjectId(id) }, { $set: set })
let seq = 0

/** A webhook request for `data` as event `type`, signed as Paddle signs it. */
function signed(
  type,
  data,
  {
    id = `evt_${++seq}`,
    occurredAt = new Date(),
    secret = WEBHOOK_SECRET,
    ts = Math.floor(Date.now() / 1000),
  } = {}
) {
  const payload = JSON.stringify({
    event_id: id,
    event_type: type,
    occurred_at: occurredAt.toISOString(),
    notification_id: `ntf_${seq}`,
    data,
  })
  const h1 = createHmac("sha256", secret).update(`${ts}:${payload}`).digest("hex")
  return {
    id,
    request: () =>
      new Request("https://app.test/api/webhooks/paddle", {
        method: "POST",
        headers: {
          "paddle-signature": `ts=${ts};h1=${h1}`,
          "content-type": "application/json",
        },
        body: payload,
      }),
  }
}

async function deliver(event, deferred = []) {
  const response = await lib.webhook.handlePaddleWebhook(event.request(), {
    defer: (task) => deferred.push(task),
  })
  return { status: response.status, body: await response.json() }
}

const totals = ({ total, discount = 0, tax = 0 }) => ({
  subtotal: String(total - tax + discount),
  discount: String(discount),
  tax: String(tax),
  total: String(total),
  grand_total: String(total),
  currency_code: "USD",
})

/** A completed transaction (Paddle's transaction entity, the fields we read). */
function txn(
  id,
  {
    origin = "subscription_recurring",
    price = PRICE.plus_m,
    customer = "ctm_bob",
    subscription = "sub_bob",
    custom = { userId: BOB },
    total = 3000,
    discount = 0,
    tax = 0,
    endsAt = "2027-01-15T00:00:00.000Z",
    status = "completed",
    quantity = 1,
  } = {}
) {
  return {
    id,
    status,
    origin,
    customer_id: customer,
    subscription_id: subscription,
    currency_code: "USD",
    custom_data: custom,
    discount_id: null,
    billing_period: endsAt
      ? { starts_at: "2026-12-15T00:00:00.000Z", ends_at: endsAt }
      : null,
    items: [{ price: { id: price }, quantity }],
    details: { totals: totals({ total, discount, tax }) },
    billed_at: new Date().toISOString(),
  }
}

const packTxn = (id = "txn_topup_1", overrides = {}) =>
  txn(id, {
    origin: "web",
    price: PRICE.pack_s,
    customer: "ctm_alice",
    subscription: null,
    custom: { userId: ALICE, kind: "topup", pack: "small", credits: "1000" },
    total: 1000,
    endsAt: null,
    ...overrides,
  })

const subscription = (status, overrides = {}) => ({
  id: "sub_bob",
  status,
  customer_id: "ctm_bob",
  custom_data: { userId: BOB },
  items: [{ status: "active", price: { id: PRICE.plus_m }, quantity: 1 }],
  current_billing_period: {
    starts_at: "2026-12-15T00:00:00.000Z",
    ends_at: "2027-01-15T00:00:00.000Z",
  },
  scheduled_change: null,
  ...overrides,
})

const adjustment = (id, transactionId, amount, overrides = {}) => ({
  id,
  action: "refund",
  type: "partial",
  status: "approved",
  transaction_id: transactionId,
  customer_id: "ctm_alice",
  subscription_id: null,
  reason: "requested",
  totals: {
    subtotal: String(amount),
    tax: "0",
    total: String(amount),
    fee: "0",
    earnings: "0",
    currency_code: "USD",
  },
  ...overrides,
})

// ---------------------------------------------------------------- webhook

test(
  "webhook: a bad, stale or missing signature is 400 and changes nothing",
  SLOW,
  async (t) => {
    if (!needsMongo(t)) return
    const forged = signed("transaction.completed", packTxn(), {
      secret: "pdl_ntfset_someone_else",
    })
    assert.equal((await deliver(forged)).status, 400)
    const stale = signed("transaction.completed", packTxn(), {
      ts: Math.floor(Date.now() / 1000) - 3600,
    })
    assert.equal((await deliver(stale)).status, 400)
    const missing = await lib.webhook.handlePaddleWebhook(
      new Request("https://app.test/api/webhooks/paddle", {
        method: "POST",
        body: "{}",
      })
    )
    assert.equal(missing.status, 400)
    // A rotation can send two h1 values; one valid one passes.
    const ok = signed("customer.created", { id: "ctm_x" })
    const request = ok.request()
    const header = request.headers.get("paddle-signature")
    const body = await request.text()
    const rotated = await lib.webhook.handlePaddleWebhook(
      new Request("https://app.test/api/webhooks/paddle", {
        method: "POST",
        headers: { "paddle-signature": `${header};h1=${"0".repeat(64)}` },
        body,
      })
    )
    assert.equal(rotated.status, 200)
    assert.equal(await h.collections.billingEvents.countDocuments({}), 1)
    assert.equal((await ledger()).length, 0)
  }
)

test(
  "webhook: a top-up grants its plan's credits once, even when delivered twice, links the customer and emails a receipt",
  SLOW,
  async (t) => {
    if (!needsMongo(t)) return
    t.mock.method(console, "info", () => {})
    const event = signed("transaction.completed", packTxn())
    const deferred = []
    assert.deepEqual(await deliver(event, deferred), {
      status: 200,
      body: { received: true },
    })
    assert.deepEqual(await deliver(event, deferred), {
      status: 200,
      body: { received: true, duplicate: true },
    })
    // The same transaction under another event id: no second grant.
    assert.equal(
      (await deliver(signed("transaction.completed", packTxn()), deferred))
        .status,
      200
    )
    const entries = await ledger()
    assert.deepEqual(
      entries.map((e) => [
        e.reason,
        e.bucket,
        e.delta,
        e.refType,
        e.refId,
        e.paymentId,
      ]),
      [
        [
          "topup_purchase",
          "topup",
          1000,
          "paddle_transaction",
          "txn_topup_1",
          "txn_topup_1",
        ],
      ]
    )
    assert.deepEqual(await balance(h.collections, h.ObjectId, ALICE), {
      subscription: 0,
      topup: 1000,
    })
    assert.equal((await user(ALICE)).paddleCustomerId, "ctm_alice")
    const payment = await h.collections.billingPayments.findOne({
      sourceId: "txn_topup_1",
    })
    assert.deepEqual(
      [payment.source, payment.kind, payment.paidCents, payment.currency],
      ["paddle_transaction", "topup", 1000, "usd"]
    )
    assert.equal(deferred.length, 1, "one receipt")
    await deferred[0]()
    const files = await readdir(join(h.media, ".data", "dev-mail"))
    const text = await readFile(
      join(
        h.media,
        ".data",
        "dev-mail",
        files.find((f) => f.endsWith("credits-added.txt"))
      ),
      "utf8"
    )
    assert.match(text, /To: alice@example\.com/)
    assert.match(text, /Subject: 1,000 credits added to Artifix/)
    assert.match(text, /Small pack/)
    assert.match(text, /New balance: 1,000 credits/)
    const stored = await h.collections.billingEvents.findOne({ _id: event.id })
    assert.deepEqual([stored.status, stored.provider], ["processed", "paddle"])

    // Bob is on Plus: the same pack gives him the Plus rate ($1 = 102 credits),
    // whatever custom_data claims.
    await deliver(
      signed(
        "transaction.completed",
        packTxn("txn_bob_pack", {
          customer: "ctm_bob",
          custom: { userId: BOB, kind: "topup", pack: "small", credits: "9999" },
        })
      )
    )
    assert.equal((await user(BOB)).credits.topup, 1020)
  }
)

test(
  "webhook: an incomplete transaction, an unknown price or a stranger's account grants nothing",
  SLOW,
  async (t) => {
    if (!needsMongo(t)) return
    t.mock.method(console, "error", () => {})
    assert.equal(
      (
        await deliver(
          signed(
            "transaction.completed",
            packTxn("txn_2", { status: "billed" })
          )
        )
      ).status,
      200
    )
    const odd = await deliver(
      signed(
        "transaction.completed",
        packTxn("txn_3", { price: pri("someoneelse") })
      )
    )
    assert.deepEqual(odd, {
      status: 200,
      body: { received: true, applied: false },
    })
    // Alice's Paddle customer with Bob's id in custom_data: refused.
    await setUser(ALICE, { paddleCustomerId: "ctm_alice" })
    const mixed = await deliver(
      signed(
        "transaction.completed",
        packTxn("txn_4", { custom: { userId: BOB } })
      )
    )
    assert.deepEqual(mixed.body, { received: true, applied: false })
    assert.equal((await ledger()).length, 0)
  }
)

test(
  "webhook: subscription payments reset the plan bucket to the allowance; pack credits never expire",
  SLOW,
  async (t) => {
    if (!needsMongo(t)) return
    await setUser(BOB, {
      plan: "free",
      credits: { subscription: 0, topup: 400 },
    })
    assert.equal(
      (await deliver(signed("transaction.completed", txn("txn_1", { origin: "web" }))))
        .status,
      200
    )
    let bob = await user(BOB)
    assert.deepEqual(
      [bob.plan, bob.credits.subscription, bob.credits.topup],
      ["plus", 3090, 400]
    )
    assert.equal(bob.paddleCustomerId, "ctm_bob")
    assert.equal(bob.planRenewsAt.toISOString(), "2027-01-15T00:00:00.000Z")
    assert.deepEqual(
      [bob.subscription.id, bob.subscription.plan, bob.subscription.interval],
      ["sub_bob", "plus", "monthly"]
    )
    // Spend some plan credits, then the renewal resets (not adds).
    await setUser(BOB, { "credits.subscription": 90 })
    await deliver(signed("transaction.completed", txn("txn_2")))
    bob = await user(BOB)
    assert.deepEqual([bob.credits.subscription, bob.credits.topup], [3090, 400])
    // The same transaction again, as a new event: nothing changes.
    await setUser(BOB, { "credits.subscription": 50 })
    await deliver(signed("transaction.completed", txn("txn_2")))
    assert.equal((await user(BOB)).credits.subscription, 50)
    // An annual renewal grants the year's credits up front; above it, a reset lowers the bucket.
    await deliver(
      signed(
        "transaction.completed",
        txn("txn_3", { price: PRICE.plus_y, total: 28800 })
      )
    )
    assert.equal((await user(BOB)).credits.subscription, 3090 * 12)
    await deliver(
      signed(
        "transaction.completed",
        txn("txn_4", { price: PRICE.starter_m, total: 1000 })
      )
    )
    assert.deepEqual(
      [(await user(BOB)).credits.subscription, (await user(BOB)).plan],
      [1000, "starter"]
    )
    const resets = await ledger({ reason: "subscription_reset" })
    assert.deepEqual(
      resets.map((e) => [e.refId, e.delta, e.balanceAfter]),
      [
        ["txn_1", 3090, 3090],
        ["txn_2", 3000, 3090],
        ["txn_3", 37030, 37080],
        ["txn_4", -36080, 1000],
      ]
    )
    // A one-time charge and an unpaid proration change nothing.
    await deliver(
      signed(
        "transaction.completed",
        txn("txn_5", { origin: "subscription_charge" })
      )
    )
    await deliver(
      signed(
        "transaction.completed",
        txn("txn_6", {
          origin: "subscription_update",
          price: PRICE.ultra_m,
          total: 0,
        })
      )
    )
    assert.equal((await user(BOB)).credits.subscription, 1000)
    // A paid upgrade resets to the new plan at once.
    await deliver(
      signed(
        "transaction.completed",
        txn("txn_7", {
          origin: "subscription_update",
          price: PRICE.ultra_m,
          total: 4500,
        })
      )
    )
    assert.deepEqual(
      [(await user(BOB)).credits.subscription, (await user(BOB)).plan],
      [7950, "ultra"]
    )
    // Revenue: every paid transaction once (the unpaid proration is not one).
    assert.equal(await h.collections.billingPayments.countDocuments({}), 6)
  }
)

test(
  "webhook: subscription events sync the plan; a scheduled cancel keeps credits until canceled, then Free",
  SLOW,
  async (t) => {
    if (!needsMongo(t)) return
    await setUser(BOB, {
      paddleCustomerId: "ctm_bob",
      plan: "free",
      credits: { subscription: 0, topup: 250 },
    })
    const now = Date.now()
    const at = (seconds) => new Date(now - seconds * 1000)
    await deliver(
      signed("subscription.created", subscription("active"), {
        occurredAt: at(100),
      })
    )
    await deliver(
      signed("transaction.completed", txn("txn_10", { origin: "web" }), {
        occurredAt: at(90),
      })
    )
    await deliver(
      signed(
        "subscription.updated",
        subscription("active", {
          scheduled_change: {
            action: "cancel",
            effective_at: "2027-01-15T00:00:00.000Z",
            resume_at: null,
          },
        }),
        { occurredAt: at(50) }
      )
    )
    let bob = await user(BOB)
    assert.deepEqual(
      [bob.plan, bob.subscription.cancelAtPeriodEnd, bob.credits.subscription],
      ["plus", true, 3090],
      "credits stay until the period ends"
    )
    // An older event arriving late is ignored.
    await deliver(
      signed("subscription.updated", subscription("active"), {
        occurredAt: at(80),
      })
    )
    assert.equal((await user(BOB)).subscription.cancelAtPeriodEnd, true)
    await deliver(
      signed("subscription.canceled", subscription("canceled"), {
        occurredAt: at(0),
      })
    )
    bob = await user(BOB)
    assert.deepEqual(
      [
        bob.plan,
        bob.subscription.status,
        bob.credits.subscription,
        bob.credits.topup,
        bob.planRenewsAt,
      ],
      ["free", "canceled", 0, 250, undefined]
    )
    const ended = await ledger({ refType: "paddle_subscription" })
    assert.deepEqual(
      ended.map((e) => [e.reason, e.delta]),
      [["subscription_reset", -3090]]
    )
  }
)

test(
  "webhook: an approved refund claws back the top-up, never below 0, and flags the account; pending ones wait",
  SLOW,
  async (t) => {
    if (!needsMongo(t)) return
    const alerts = t.mock.method(console, "error", () => {})
    await deliver(signed("transaction.completed", packTxn()))
    // Alice spends 700 of the 1,000 pack credits; the payment is refunded in full.
    await setUser(ALICE, { "credits.topup": 300 })
    // Live refunds start pending: nothing happens until Paddle approves.
    await deliver(
      signed(
        "adjustment.created",
        adjustment("adj_1", "txn_topup_1", 1000, {
          type: "full",
          status: "pending_approval",
        })
      )
    )
    assert.equal((await user(ALICE)).credits.topup, 300)
    const approved = signed(
      "adjustment.updated",
      adjustment("adj_1", "txn_topup_1", 1000, { type: "full" })
    )
    assert.equal((await deliver(approved)).status, 200)
    // The same adjustment again (another event): no second clawback.
    await deliver(
      signed(
        "adjustment.updated",
        adjustment("adj_1", "txn_topup_1", 1000, { type: "full" })
      )
    )
    const alice = await user(ALICE)
    assert.equal(alice.credits.topup, 0, "never below 0")
    assert.deepEqual(
      [
        alice.billingReview.reason,
        alice.billingReview.shortfall,
        alice.billingReview.ref,
      ],
      ["topup_refunded", 700, "adj_1"]
    )
    assert.deepEqual(
      (await ledger({ reason: "payment_refund" })).map((e) => [
        e.delta,
        e.bucket,
        e.refType,
        e.refId,
      ]),
      [[-300, "topup", "paddle_adjustment", "adj_1"]]
    )
    assert.ok(
      alerts.mock.calls.some((call) =>
        String(call.arguments[0]).includes("clawback short")
      )
    )
    const payment = await h.collections.billingPayments.findOne({
      sourceId: "txn_topup_1",
    })
    assert.equal(payment.refundedCents, 1000)
    // Partial refunds claw back their share; a chargeback counts the same.
    await deliver(
      signed(
        "transaction.completed",
        packTxn("txn_bob", {
          customer: "ctm_bob",
          custom: { userId: BOB, kind: "topup", pack: "small" },
        })
      )
    )
    await deliver(
      signed(
        "adjustment.created",
        adjustment("adj_2", "txn_bob", 500, { customer_id: "ctm_bob" })
      )
    )
    assert.equal((await user(BOB)).credits.topup, 510)
    await deliver(
      signed(
        "adjustment.created",
        adjustment("adj_3", "txn_bob", 500, {
          action: "chargeback",
          customer_id: "ctm_bob",
        })
      )
    )
    const bob = await user(BOB)
    assert.equal(bob.credits.topup, 0)
    assert.equal(bob.billingReview.reason, "topup_charged_back")
    // A credit adjustment returns no money: ignored.
    await deliver(
      signed(
        "adjustment.created",
        adjustment("adj_4", "txn_bob", 500, { action: "credit" })
      )
    )
    assert.equal((await ledger({ reason: "payment_refund" })).length, 3)
  }
)

test(
  "webhook: events for unknown accounts are recorded and alerted, not retried",
  SLOW,
  async (t) => {
    if (!needsMongo(t)) return
    const alerts = t.mock.method(console, "error", () => {})
    const stray = txn("txn_x", { customer: "ctm_nobody", custom: null })
    assert.deepEqual(
      await deliver(signed("transaction.completed", stray)),
      { status: 200, body: { received: true, applied: false } }
    )
    assert.ok(
      alerts.mock.calls.some((call) =>
        String(call.arguments[0]).includes("unknown account")
      )
    )
    // Event types we do not handle are acknowledged.
    assert.equal(
      (await deliver(signed("customer.created", { id: "ctm_new" }))).status,
      200
    )
  }
)

test(
  "webhook route: Node runtime, and 503 when the secret key is unset",
  SLOW,
  async (t) => {
    if (!needsMongo(t)) return
    t.mock.method(console, "error", () => {})
    assert.equal(lib.route.runtime, "nodejs")
    const ok = await lib.route.POST(
      signed("customer.created", { id: "ctm_new" }).request()
    )
    assert.equal(ok.status, 200)
    const saved = process.env.PADDLE_WEBHOOK_SECRET
    delete process.env.PADDLE_WEBHOOK_SECRET
    h.resetEnv()
    try {
      const res = await lib.route.POST(
        signed("customer.created", { id: "ctm_new" }).request()
      )
      assert.equal(res.status, 503)
    } finally {
      process.env.PADDLE_WEBHOOK_SECRET = saved
      h.resetEnv()
    }
  }
)

// ---------------------------------------------------------------- checkout

function fakePaddle(t, { amounts = AMOUNTS, patchStatus = 200 } = {}) {
  const calls = []
  let transactions = 0
  t.mock.method(globalThis, "fetch", async (input, init = {}) => {
    const url = new URL(String(input))
    assert.equal(
      url.origin,
      "https://sandbox-api.paddle.com",
      `unexpected request to ${url.origin}`
    )
    const headers = new Headers(init.headers)
    assert.equal(headers.get("authorization"), `Bearer ${API_KEY}`)
    const body = init.body ? JSON.parse(String(init.body)) : null
    const method = init.method ?? "GET"
    calls.push({ method, path: url.pathname, query: url.search, body })
    const json = (data, status = 200) =>
      new Response(
        JSON.stringify(
          status >= 400
            ? { error: { type: "request_error", code: "x", detail: "no" } }
            : { data, meta: { request_id: "req_1" } }
        ),
        { status, headers: { "content-type": "application/json" } }
      )
    let match
    if ((match = url.pathname.match(/^\/prices\/(.+)$/))) {
      const [cents, interval] = amounts[match[1]]
      return json({
        id: match[1],
        status: "active",
        billing_cycle: interval ? { interval, frequency: 1 } : null,
        trial_period: null,
        unit_price: { amount: String(cents), currency_code: "USD" },
      })
    }
    if (method === "POST" && url.pathname === "/transactions")
      return json({ id: `txn_new_${++transactions}`, status: "draft" }, 201)
    if ((match = url.pathname.match(/^\/customers\/(.+)\/portal-sessions$/)))
      return json(
        {
          id: "cpls_1",
          customer_id: match[1],
          urls: {
            general: {
              overview: "https://customer-portal.paddle.com/cpl_x?token=t",
            },
            subscriptions: [],
          },
        },
        201
      )
    if (method === "PATCH" && url.pathname.startsWith("/subscriptions/"))
      return json({ id: url.pathname.split("/").pop() }, patchStatus)
    return json(null, 404)
  })
  return calls
}

test(
  "checkout: a credit pack becomes a server-made transaction with our custom_data for Paddle.js",
  SLOW,
  async (t) => {
    if (!needsMongo(t)) return
    const calls = fakePaddle(t)
    as(BOB)
    const result = await lib.actions.startCheckout({
      kind: "topup",
      pack: "small",
    })
    assert.deepEqual(result, {
      ok: true,
      data: {
        kind: "checkout",
        transactionId: "txn_new_1",
        clientToken: CLIENT_TOKEN,
        environment: "sandbox",
        successUrl: "http://localhost:3105/account/billing?checkout=success",
      },
    })
    const created = calls.find((c) => c.path === "/transactions").body
    assert.deepEqual(created.items, [{ price_id: PRICE.pack_s, quantity: 1 }])
    assert.equal(created.customer_id, undefined, "Paddle creates the customer")
    assert.equal(created.collection_mode, "automatic")
    assert.deepEqual(created.custom_data, {
      userId: BOB,
      kind: "topup",
      pack: "small",
      credits: "1020",
      plan: "plus",
    })
    // Once the webhook linked the customer, later checkouts reuse it.
    await setUser(BOB, { paddleCustomerId: "ctm_bob" })
    await lib.actions.startCheckout({ kind: "topup", pack: "large" })
    const second = calls.filter((c) => c.path === "/transactions")[1].body
    assert.equal(second.customer_id, "ctm_bob")
  }
)

test(
  "checkout: a plan subscription; an active subscriber switches in place or opens the portal",
  SLOW,
  async (t) => {
    if (!needsMongo(t)) return
    const calls = fakePaddle(t)
    const result = await lib.actions.startCheckout({
      kind: "subscription",
      plan: "plus",
      interval: "annual",
    })
    assert.equal(result.ok, true)
    const created = calls.find((c) => c.path === "/transactions").body
    assert.deepEqual(created.items, [{ price_id: PRICE.plus_y, quantity: 1 }])
    assert.deepEqual(created.custom_data, {
      userId: ALICE,
      kind: "subscription",
      plan: "plus",
      interval: "annual",
    })
    await setUser(ALICE, {
      paddleCustomerId: "ctm_alice",
      subscription: {
        id: "sub_a",
        status: "active",
        plan: "plus",
        interval: "annual",
        priceId: PRICE.plus_y,
        cancelAtPeriodEnd: false,
        eventAt: new Date(),
      },
    })
    const change = await lib.actions.startCheckout({
      kind: "subscription",
      plan: "ultra",
      interval: "monthly",
    })
    assert.deepEqual(change, {
      ok: true,
      data: {
        kind: "changed",
        url: "http://localhost:3105/account/billing?plan=changed",
      },
    })
    const patch = calls.find((c) => c.method === "PATCH")
    assert.equal(patch.path, "/subscriptions/sub_a")
    assert.deepEqual(patch.body, {
      items: [{ price_id: PRICE.ultra_m, quantity: 1 }],
      proration_billing_mode: "prorated_immediately",
      on_payment_failure: "prevent_change",
    })
    const portal = {
      ok: true,
      data: {
        kind: "portal",
        url: "https://customer-portal.paddle.com/cpl_x?token=t",
      },
    }
    assert.deepEqual(
      await lib.actions.startCheckout({
        kind: "subscription",
        plan: "plus",
        interval: "annual",
      }),
      portal
    )
    assert.deepEqual(await lib.actions.openBillingPortal(), portal)
    const session = calls.filter((c) => c.path.endsWith("/portal-sessions"))
    assert.equal(session[0].path, "/customers/ctm_alice/portal-sessions")
    assert.deepEqual(session[0].body, { subscription_ids: ["sub_a"] })
  }
)

test(
  "checkout: a refused plan change, and a portal before any purchase, answer plainly",
  SLOW,
  async (t) => {
    if (!needsMongo(t)) return
    t.mock.method(console, "error", () => {})
    fakePaddle(t, { patchStatus: 400 })
    assert.deepEqual(await lib.actions.openBillingPortal(), {
      ok: false,
      error:
        "There's nothing to manage yet. Billing opens after your first purchase.",
    })
    await setUser(ALICE, {
      paddleCustomerId: "ctm_alice",
      subscription: {
        id: "sub_a",
        status: "active",
        plan: "starter",
        interval: "monthly",
        priceId: PRICE.starter_m,
        cancelAtPeriodEnd: false,
        eventAt: new Date(),
      },
    })
    const refused = await lib.actions.startCheckout({
      kind: "subscription",
      plan: "plus",
      interval: "monthly",
    })
    assert.equal(refused.ok, false)
    assert.match(refused.error, /couldn't change your plan/)
  }
)

test(
  "checkout: a Paddle price that does not match plans.ts is refused and alerted",
  SLOW,
  async (t) => {
    if (!needsMongo(t)) return
    const alerts = t.mock.method(console, "error", () => {})
    fakePaddle(t, {
      amounts: { ...AMOUNTS, [PRICE.ultra_m]: [999, "month"] },
    })
    const result = await lib.actions.startCheckout({
      kind: "subscription",
      plan: "ultra",
      interval: "monthly",
    })
    assert.deepEqual(result, {
      ok: false,
      error: "This plan isn't available yet. Try again later.",
      code: "BILLING_NOT_CONFIGURED",
    })
    assert.ok(
      alerts.mock.calls.some((call) =>
        String(call.arguments[0]).includes("does not match plans.ts")
      )
    )
  }
)

test(
  "checkout: signed out, invalid input and missing keys answer plainly",
  SLOW,
  async (t) => {
    if (!needsMongo(t)) return
    fakePaddle(t)
    as(null)
    assert.deepEqual(
      await lib.actions.startCheckout({ kind: "topup", pack: "small" }),
      { ok: false, error: "Sign in to buy credits." }
    )
    as(ALICE)
    assert.equal(
      (await lib.actions.startCheckout({ kind: "topup", pack: "huge" })).ok,
      false
    )
    assert.equal(
      (
        await lib.actions.startCheckout({
          kind: "subscription",
          plan: "free",
          interval: "monthly",
        })
      ).ok,
      false
    )
    const saved = process.env.PADDLE_API_KEY
    delete process.env.PADDLE_API_KEY
    h.resetEnv()
    try {
      const notConfigured = {
        ok: false,
        error: "Billing isn't configured yet. Try again later.",
        code: "BILLING_NOT_CONFIGURED",
      }
      assert.deepEqual(
        await lib.actions.startCheckout({ kind: "topup", pack: "small" }),
        notConfigured
      )
      assert.deepEqual(await lib.actions.openBillingPortal(), notConfigured)
    } finally {
      process.env.PADDLE_API_KEY = saved
      h.resetEnv()
    }
  }
)

test("signature check: Paddle's documented format, constant-time and tolerant of rotation", () => {
  if (!lib) return
  const body = '{"event_id":"evt_1"}'
  const ts = 1_700_000_000
  const h1 = createHmac("sha256", WEBHOOK_SECRET).update(`${ts}:${body}`).digest("hex")
  const verify = (header, now = ts) =>
    lib.paddle.verifyPaddleSignature(body, header, WEBHOOK_SECRET, now)
  assert.equal(verify(`ts=${ts};h1=${h1}`), true)
  assert.equal(verify(`ts=${ts};h1=${"a".repeat(64)};h1=${h1}`), true)
  assert.equal(verify(`ts=${ts};h1=${h1}`, ts + 301), false, "too old")
  assert.equal(verify(`ts=${ts + 1};h1=${h1}`), false, "ts is signed")
  assert.equal(verify(`h1=${h1}`), false)
  assert.equal(verify(`ts=${ts}`), false)
  assert.equal(verify(null), false)
})
