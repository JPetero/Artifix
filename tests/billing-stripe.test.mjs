import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { readdir, readFile } from "node:fs/promises"
import { registerHooks } from "node:module"
import { join } from "node:path"
import { after, before, beforeEach, test } from "node:test"
import { fileURLToPath } from "node:url"

import Stripe from "stripe"
import ts from "typescript"

import {
  SLOW,
  as,
  balance,
  newUser,
  startHarness,
} from "./generation-harness.mjs"

// Stripe billing (brief §8, §10; decision 13.28) with no network: Checkout
// and the Portal against a fake Stripe API behind a stubbed fetch, and the
// webhook with events signed by stripe.webhooks.generateTestHeaderString.
const ALICE = "64b000000000000000000031"
const BOB = "64b000000000000000000032"
const WEBHOOK_SECRET = "whsec_test_0123456789abcdefghijklmnopqrstuv"
const PRICES = {
  STRIPE_PRICE_STARTER_MONTHLY: "price_starter_m",
  STRIPE_PRICE_STARTER_ANNUAL: "price_starter_y",
  STRIPE_PRICE_PLUS_MONTHLY: "price_plus_m",
  STRIPE_PRICE_PLUS_ANNUAL: "price_plus_y",
  STRIPE_PRICE_ULTRA_MONTHLY: "price_ultra_m",
  STRIPE_PRICE_ULTRA_ANNUAL: "price_ultra_y",
  STRIPE_PRICE_TOPUP_SMALL: "price_pack_s",
  STRIPE_PRICE_TOPUP_MEDIUM: "price_pack_m",
  STRIPE_PRICE_TOPUP_LARGE: "price_pack_l",
}
const AMOUNTS = {
  price_starter_m: [1000, "month"],
  price_starter_y: [9600, "year"],
  price_plus_m: [3000, "month"],
  price_plus_y: [28800, "year"],
  price_ultra_m: [7500, "month"],
  price_ultra_y: [72000, "year"],
  price_pack_s: [1000, null],
  price_pack_m: [2500, null],
  price_pack_l: [5000, null],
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
  h = await startHarness("artifix-test-billing-stripe", {
    STRIPE_SECRET_KEY: "sk_test_fakeKey123",
    STRIPE_WEBHOOK_SECRET: WEBHOOK_SECRET,
    ...PRICES,
  })
  if (h.skip) return
  lib = {
    webhook: await import("../lib/billing/webhook.ts"),
    actions: await import("../lib/billing/actions.ts"),
    stripe: await import("../lib/billing/stripe.ts"),
    route: await import("../app/api/webhooks/stripe/route.ts"),
  }
}, SLOW)

after(async () => {
  if (h && !h.skip) await h.stop()
})

beforeEach(async () => {
  if (!h || h.skip) return
  const { collections, ObjectId } = h
  await Promise.all([
    collections.users.deleteMany({}),
    collections.creditLedger.deleteMany({}),
    collections.stripeEvents.deleteMany({}),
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
let seq = 0

/** A signed webhook request for `object` as event `type`. */
function signed(
  type,
  object,
  {
    id = `evt_${++seq}`,
    created = Math.floor(Date.now() / 1000),
    secret = WEBHOOK_SECRET,
  } = {}
) {
  const payload = JSON.stringify({
    id,
    object: "event",
    type,
    created,
    api_version: lib.stripe.STRIPE_API_VERSION,
    data: { object },
  })
  const header = Stripe.webhooks.generateTestHeaderString({ payload, secret })
  return {
    id,
    request: () =>
      new Request("https://app.test/api/webhooks/stripe", {
        method: "POST",
        headers: {
          "stripe-signature": header,
          "content-type": "application/json",
        },
        body: payload,
      }),
  }
}

async function deliver(event, deferred = []) {
  const response = await lib.webhook.handleStripeWebhook(event.request(), {
    defer: (task) => deferred.push(task),
  })
  return { status: response.status, body: await response.json() }
}

const topupSession = (overrides = {}) => ({
  id: "cs_test_topup_1",
  object: "checkout.session",
  mode: "payment",
  payment_status: "paid",
  amount_total: 1000,
  currency: "usd",
  customer: "cus_alice",
  client_reference_id: ALICE,
  payment_intent: "pi_alice_1",
  metadata: {
    userId: ALICE,
    kind: "topup",
    pack: "small",
    credits: "1000",
    plan: "free",
  },
  ...overrides,
})

const invoice = (
  id,
  reason,
  price,
  { customer = "cus_bob", amountPaid = 3000, periodEnd = 1_800_000_000 } = {}
) => ({
  id,
  object: "invoice",
  billing_reason: reason,
  customer,
  amount_paid: amountPaid,
  parent: {
    type: "subscription_details",
    subscription_details: {
      subscription: "sub_bob",
      metadata: { userId: BOB },
    },
  },
  lines: {
    object: "list",
    data: [
      {
        id: `il_${id}`,
        period: { start: periodEnd - 2_592_000, end: periodEnd },
        pricing: {
          type: "price_details",
          price_details: { price, product: "prod_x" },
        },
      },
    ],
  },
})

const subscription = (status, overrides = {}) => ({
  id: "sub_bob",
  object: "subscription",
  customer: "cus_bob",
  status,
  cancel_at_period_end: false,
  metadata: { userId: BOB },
  items: {
    object: "list",
    data: [
      {
        id: "si_1",
        price: { id: "price_plus_m" },
        current_period_end: 1_800_000_000,
      },
    ],
  },
  ...overrides,
})

// ---------------------------------------------------------------- webhook

test(
  "webhook: a bad or missing signature is 400 and changes nothing",
  SLOW,
  async (t) => {
    if (!needsMongo(t)) return
    const forged = signed("checkout.session.completed", topupSession(), {
      secret: "whsec_someone_else_0123456789abcdef",
    })
    assert.equal((await deliver(forged)).status, 400)
    const missing = await lib.webhook.handleStripeWebhook(
      new Request("https://app.test/api/webhooks/stripe", {
        method: "POST",
        body: "{}",
      })
    )
    assert.equal(missing.status, 400)
    assert.equal(await h.collections.stripeEvents.countDocuments({}), 0)
    assert.equal((await ledger()).length, 0)
  }
)

test(
  "webhook: a top-up grants its credits once, even when the event is delivered twice, and emails a receipt",
  SLOW,
  async (t) => {
    if (!needsMongo(t)) return
    await h.collections.users.updateOne(
      { _id: new h.ObjectId(ALICE) },
      { $set: { stripeCustomerId: "cus_alice" } }
    )
    t.mock.method(console, "info", () => {})
    const event = signed("checkout.session.completed", topupSession())
    const deferred = []
    assert.deepEqual(await deliver(event, deferred), {
      status: 200,
      body: { received: true },
    })
    assert.deepEqual(await deliver(event, deferred), {
      status: 200,
      body: { received: true, duplicate: true },
    })
    // The same session again under another event (async payment): no second grant.
    assert.equal(
      (
        await deliver(
          signed("checkout.session.async_payment_succeeded", topupSession()),
          deferred
        )
      ).status,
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
        e.stripePaymentIntentId,
      ]),
      [
        [
          "topup_purchase",
          "topup",
          1000,
          "stripe_checkout_session",
          "cs_test_topup_1",
          "pi_alice_1",
        ],
      ]
    )
    assert.deepEqual(await balance(h.collections, h.ObjectId, ALICE), {
      subscription: 0,
      topup: 1000,
    })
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
    const stored = await h.collections.stripeEvents.findOne({ _id: event.id })
    assert.equal(stored.status, "processed")
  }
)

test(
  "webhook: an unpaid session or one without our metadata grants nothing",
  SLOW,
  async (t) => {
    if (!needsMongo(t)) return
    t.mock.method(console, "error", () => {})
    assert.equal(
      (
        await deliver(
          signed(
            "checkout.session.completed",
            topupSession({ payment_status: "unpaid" })
          )
        )
      ).status,
      200
    )
    const odd = await deliver(
      signed(
        "checkout.session.completed",
        topupSession({
          id: "cs_2",
          metadata: {
            kind: "topup",
            pack: "small",
            credits: "999999",
            userId: ALICE,
          },
        })
      )
    )
    assert.deepEqual(odd, {
      status: 200,
      body: { received: true, applied: false },
    })
    assert.equal((await ledger()).length, 0)
  }
)

test(
  "webhook: paid invoices reset the plan bucket to the allowance; pack credits never expire",
  SLOW,
  async (t) => {
    if (!needsMongo(t)) return
    await h.collections.users.updateOne(
      { _id: new h.ObjectId(BOB) },
      {
        $set: {
          stripeCustomerId: "cus_bob",
          plan: "free",
          credits: { subscription: 0, topup: 400 },
        },
      }
    )
    assert.equal(
      (
        await deliver(
          signed(
            "invoice.paid",
            invoice("in_1", "subscription_create", "price_plus_m")
          )
        )
      ).status,
      200
    )
    let bob = await user(BOB)
    assert.deepEqual(
      [bob.plan, bob.credits.subscription, bob.credits.topup],
      ["plus", 3090, 400]
    )
    assert.equal(bob.planRenewsAt.getTime(), 1_800_000_000_000)
    assert.deepEqual(
      [bob.subscription.id, bob.subscription.plan, bob.subscription.interval],
      ["sub_bob", "plus", "monthly"]
    )
    // Spend some plan credits, then the next cycle resets (not adds).
    await h.collections.users.updateOne(
      { _id: new h.ObjectId(BOB) },
      { $set: { "credits.subscription": 90 } }
    )
    const cycle = signed(
      "invoice.paid",
      invoice("in_2", "subscription_cycle", "price_plus_m")
    )
    await deliver(cycle)
    bob = await user(BOB)
    assert.deepEqual([bob.credits.subscription, bob.credits.topup], [3090, 400])
    // The same invoice again, as a new event: nothing changes.
    await h.collections.users.updateOne(
      { _id: new h.ObjectId(BOB) },
      { $set: { "credits.subscription": 50 } }
    )
    await deliver(
      signed(
        "invoice.paid",
        invoice("in_2", "subscription_cycle", "price_plus_m")
      )
    )
    assert.equal((await user(BOB)).credits.subscription, 50)
    // An annual invoice grants the year's credits up front; above it, a reset lowers the bucket.
    await deliver(
      signed(
        "invoice.paid",
        invoice("in_3", "subscription_cycle", "price_plus_y")
      )
    )
    assert.equal((await user(BOB)).credits.subscription, 3090 * 12)
    await deliver(
      signed(
        "invoice.paid",
        invoice("in_4", "subscription_cycle", "price_starter_m")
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
        ["in_1", 3090, 3090],
        ["in_2", 3000, 3090],
        ["in_3", 37030, 37080],
        ["in_4", -36080, 1000],
      ]
    )
    // Invoices that are not renewals change nothing; an unpaid proration either.
    await deliver(
      signed("invoice.paid", invoice("in_5", "manual", "price_plus_m"))
    )
    await deliver(
      signed(
        "invoice.paid",
        invoice("in_6", "subscription_update", "price_ultra_m", {
          amountPaid: 0,
        })
      )
    )
    assert.equal((await user(BOB)).credits.subscription, 1000)
    // A paid upgrade resets to the new plan at once.
    await deliver(
      signed(
        "invoice.paid",
        invoice("in_7", "subscription_update", "price_ultra_m", {
          amountPaid: 4500,
        })
      )
    )
    assert.deepEqual(
      [(await user(BOB)).credits.subscription, (await user(BOB)).plan],
      [7950, "ultra"]
    )
  }
)

test(
  "webhook: subscription updates sync the plan; at the end the account drops to Free and plan credits go",
  SLOW,
  async (t) => {
    if (!needsMongo(t)) return
    await h.collections.users.updateOne(
      { _id: new h.ObjectId(BOB) },
      {
        $set: {
          stripeCustomerId: "cus_bob",
          plan: "free",
          credits: { subscription: 0, topup: 250 },
        },
      }
    )
    const now = Math.floor(Date.now() / 1000)
    await deliver(
      signed("customer.subscription.created", subscription("active"), {
        created: now - 100,
      })
    )
    await deliver(
      signed(
        "invoice.paid",
        invoice("in_10", "subscription_create", "price_plus_m"),
        { created: now - 90 }
      )
    )
    await deliver(
      signed(
        "customer.subscription.updated",
        subscription("active", { cancel_at_period_end: true }),
        { created: now - 50 }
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
      signed(
        "customer.subscription.updated",
        subscription("active", { cancel_at_period_end: false }),
        { created: now - 80 }
      )
    )
    assert.equal((await user(BOB)).subscription.cancelAtPeriodEnd, true)
    await deliver(
      signed(
        "customer.subscription.deleted",
        subscription("canceled", { cancel_at_period_end: true }),
        { created: now }
      )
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
    const ended = await ledger({ refType: "stripe_subscription" })
    assert.deepEqual(
      ended.map((e) => [e.reason, e.delta]),
      [["subscription_reset", -3090]]
    )
  }
)

test(
  "webhook: charge.refunded claws back the top-up, never below 0, and flags the account",
  SLOW,
  async (t) => {
    if (!needsMongo(t)) return
    const alerts = t.mock.method(console, "error", () => {})
    await h.collections.users.updateOne(
      { _id: new h.ObjectId(ALICE) },
      { $set: { stripeCustomerId: "cus_alice" } }
    )
    await deliver(signed("checkout.session.completed", topupSession()))
    // Alice spends 700 of the 1,000 pack credits; the payment is refunded in full.
    await h.collections.users.updateOne(
      { _id: new h.ObjectId(ALICE) },
      { $set: { "credits.topup": 300 } }
    )
    const charge = {
      id: "ch_1",
      object: "charge",
      amount: 1000,
      amount_refunded: 1000,
      payment_intent: "pi_alice_1",
      customer: "cus_alice",
      refunded: true,
    }
    const event = signed("charge.refunded", charge)
    assert.equal((await deliver(event)).status, 200)
    await deliver(event)
    const alice = await user(ALICE)
    assert.equal(alice.credits.topup, 0, "never below 0")
    assert.deepEqual(
      [
        alice.billingReview.reason,
        alice.billingReview.shortfall,
        alice.billingReview.ref,
      ],
      ["topup_refunded", 700, "ch_1"]
    )
    assert.deepEqual(
      (await ledger({ reason: "stripe_refund" })).map((e) => [
        e.delta,
        e.bucket,
      ]),
      [[-300, "topup"]]
    )
    assert.ok(
      alerts.mock.calls.some((call) =>
        String(call.arguments[0]).includes("clawback short")
      )
    )
    // A partial refund claws back its share.
    await h.collections.users.updateOne(
      { _id: new h.ObjectId(BOB) },
      { $set: { stripeCustomerId: "cus_bob" } }
    )
    await deliver(
      signed(
        "checkout.session.completed",
        topupSession({
          id: "cs_bob",
          customer: "cus_bob",
          client_reference_id: BOB,
          payment_intent: "pi_bob",
          metadata: {
            userId: BOB,
            kind: "topup",
            pack: "small",
            credits: "1020",
            plan: "plus",
          },
        })
      )
    )
    await deliver(
      signed("charge.refunded", {
        ...charge,
        id: "ch_2",
        amount_refunded: 500,
        payment_intent: "pi_bob",
        customer: "cus_bob",
      })
    )
    assert.equal((await user(BOB)).credits.topup, 510)
    await deliver(
      signed("charge.refunded", {
        ...charge,
        id: "ch_2",
        amount_refunded: 1000,
        payment_intent: "pi_bob",
        customer: "cus_bob",
      })
    )
    assert.equal((await user(BOB)).credits.topup, 0)
  }
)

test(
  "webhook: events for unknown accounts are recorded and alerted, not retried",
  SLOW,
  async (t) => {
    if (!needsMongo(t)) return
    const alerts = t.mock.method(console, "error", () => {})
    const stray = {
      ...invoice("in_x", "subscription_cycle", "price_plus_m", {
        customer: "cus_nobody",
      }),
      parent: null,
    }
    assert.deepEqual(await deliver(signed("invoice.paid", stray)), {
      status: 200,
      body: { received: true, applied: false },
    })
    assert.ok(
      alerts.mock.calls.some((call) =>
        String(call.arguments[0]).includes("unknown account")
      )
    )
    // Event types we do not handle are acknowledged.
    assert.equal(
      (
        await deliver(
          signed("customer.created", { id: "cus_new", object: "customer" })
        )
      ).status,
      200
    )
  }
)

test(
  "webhook route: Node runtime, and 503 when the signing secret is unset",
  SLOW,
  async (t) => {
    if (!needsMongo(t)) return
    t.mock.method(console, "error", () => {})
    assert.equal(lib.route.runtime, "nodejs")
    const ok = await lib.route.POST(
      signed("customer.created", {
        id: "cus_new",
        object: "customer",
      }).request()
    )
    assert.equal(ok.status, 200)
    const saved = process.env.STRIPE_WEBHOOK_SECRET
    delete process.env.STRIPE_WEBHOOK_SECRET
    h.resetEnv()
    try {
      const res = await lib.route.POST(
        signed("customer.created", {
          id: "cus_new",
          object: "customer",
        }).request()
      )
      assert.equal(res.status, 503)
    } finally {
      process.env.STRIPE_WEBHOOK_SECRET = saved
      h.resetEnv()
    }
  }
)

// ---------------------------------------------------------------- checkout

function fakeStripe(t, { amounts = AMOUNTS } = {}) {
  const calls = []
  let customers = 0
  t.mock.method(globalThis, "fetch", async (input, init = {}) => {
    const url = new URL(String(input))
    assert.equal(
      url.origin,
      "https://api.stripe.com",
      `unexpected request to ${url.origin}`
    )
    const headers = new Headers(init.headers)
    assert.equal(headers.get("authorization"), "Bearer sk_test_fakeKey123")
    const form = init.body
      ? Object.fromEntries(new URLSearchParams(String(init.body)))
      : {}
    calls.push({
      method: init.method ?? "GET",
      path: url.pathname,
      form,
      idempotencyKey: headers.get("idempotency-key"),
    })
    const json = (body) =>
      new Response(JSON.stringify(body), {
        status: 200,
        headers: { "content-type": "application/json", "request-id": "req_1" },
      })
    let match
    if ((match = url.pathname.match(/^\/v1\/prices\/(.+)$/))) {
      const [cents, interval] = amounts[match[1]]
      return json({
        id: match[1],
        object: "price",
        active: true,
        currency: "usd",
        unit_amount: cents,
        type: interval ? "recurring" : "one_time",
        recurring: interval ? { interval, interval_count: 1 } : null,
      })
    }
    if (url.pathname === "/v1/customers")
      return json({
        id: `cus_new_${++customers}`,
        object: "customer",
        email: form.email,
        metadata: { userId: form["metadata[userId]"] },
      })
    if (url.pathname === "/v1/checkout/sessions")
      return json({
        id: "cs_new",
        object: "checkout.session",
        url: "https://checkout.stripe.test/c/pay/cs_new",
      })
    if (url.pathname === "/v1/billing_portal/sessions")
      return json({
        id: "bps_1",
        object: "billing_portal.session",
        url: "https://billing.stripe.test/p/session",
      })
    return new Response(JSON.stringify({ error: { message: "not found" } }), {
      status: 404,
    })
  })
  return calls
}

test(
  "checkout: a credit pack, with the customer created once and the plan's credits in the metadata",
  SLOW,
  async (t) => {
    if (!needsMongo(t)) return
    const calls = fakeStripe(t)
    as(BOB)
    const result = await lib.actions.startCheckout({
      kind: "topup",
      pack: "small",
    })
    assert.deepEqual(result, {
      ok: true,
      data: {
        url: "https://checkout.stripe.test/c/pay/cs_new",
        kind: "checkout",
      },
    })
    const customer = calls.find((c) => c.path === "/v1/customers")
    assert.deepEqual(
      [
        customer.form.email,
        customer.form["metadata[userId]"],
        customer.idempotencyKey,
      ],
      ["bob@example.com", BOB, `customer-${BOB}`]
    )
    assert.equal((await user(BOB)).stripeCustomerId, "cus_new_1")
    const session = calls.find((c) => c.path === "/v1/checkout/sessions").form
    assert.equal(session.mode, "payment")
    assert.equal(session.customer, "cus_new_1")
    assert.equal(session.client_reference_id, BOB)
    assert.equal(session["line_items[0][price]"], "price_pack_s")
    assert.deepEqual(
      [
        session["metadata[kind]"],
        session["metadata[pack]"],
        session["metadata[credits]"],
        session["metadata[userId]"],
      ],
      ["topup", "small", "1020", BOB],
      "Plus: $1 = 102 credits"
    )
    assert.equal(session["payment_intent_data[metadata][credits]"], "1020")
    assert.match(
      session.success_url,
      /\/account\/billing\?checkout=success&session_id=\{CHECKOUT_SESSION_ID\}$/
    )
    assert.match(session.cancel_url, /\/account\/billing\?checkout=canceled$/)
    // The second checkout reuses the customer.
    await lib.actions.startCheckout({ kind: "topup", pack: "large" })
    assert.equal(calls.filter((c) => c.path === "/v1/customers").length, 1)
  }
)

test(
  "checkout: a plan subscription; an active subscriber is sent to the portal instead",
  SLOW,
  async (t) => {
    if (!needsMongo(t)) return
    const calls = fakeStripe(t)
    const result = await lib.actions.startCheckout({
      kind: "subscription",
      plan: "plus",
      interval: "annual",
    })
    assert.equal(result.ok, true)
    const session = calls.find((c) => c.path === "/v1/checkout/sessions").form
    assert.deepEqual(
      [
        session.mode,
        session["line_items[0][price]"],
        session["metadata[plan]"],
        session["metadata[interval]"],
        session["subscription_data[metadata][userId]"],
      ],
      ["subscription", "price_plus_y", "plus", "annual", ALICE]
    )
    await h.collections.users.updateOne(
      { _id: new h.ObjectId(ALICE) },
      {
        $set: {
          subscription: {
            id: "sub_a",
            status: "active",
            plan: "plus",
            interval: "annual",
            priceId: "price_plus_y",
            cancelAtPeriodEnd: false,
            eventAt: new Date(),
          },
        },
      }
    )
    const again = await lib.actions.startCheckout({
      kind: "subscription",
      plan: "ultra",
      interval: "monthly",
    })
    assert.deepEqual(again, {
      ok: true,
      data: { url: "https://billing.stripe.test/p/session", kind: "portal" },
    })
    assert.deepEqual(await lib.actions.openBillingPortal(), {
      ok: true,
      data: { url: "https://billing.stripe.test/p/session", kind: "portal" },
    })
  }
)

test(
  "checkout: a Stripe price that does not match plans.ts is refused and alerted",
  SLOW,
  async (t) => {
    if (!needsMongo(t)) return
    const alerts = t.mock.method(console, "error", () => {})
    fakeStripe(t, { amounts: { ...AMOUNTS, price_ultra_m: [999, "month"] } })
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
    fakeStripe(t)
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
    const saved = process.env.STRIPE_SECRET_KEY
    delete process.env.STRIPE_SECRET_KEY
    h.resetEnv()
    try {
      assert.deepEqual(
        await lib.actions.startCheckout({ kind: "topup", pack: "small" }),
        {
          ok: false,
          error: "Billing isn't configured yet. Try again later.",
          code: "BILLING_NOT_CONFIGURED",
        }
      )
      assert.deepEqual(await lib.actions.openBillingPortal(), {
        ok: false,
        error: "Billing isn't configured yet. Try again later.",
        code: "BILLING_NOT_CONFIGURED",
      })
    } finally {
      process.env.STRIPE_SECRET_KEY = saved
      h.resetEnv()
    }
  }
)
