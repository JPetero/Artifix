// Shared setup for the affiliate and payout tests (decision 13.30): the
// generation harness (a real MongoDB replica set, stubbed session), a
// session stub that also answers getCurrentUser (role from the user
// document, as in admin-actions.test.mjs), a fake network for Stripe,
// PayPal and Xendit behind a stubbed fetch, and signed Stripe events.
import assert from "node:assert/strict"
import { registerHooks } from "node:module"

import Stripe from "stripe"

import { SLOW, as, newUser, startHarness } from "./generation-harness.mjs"

export { SLOW, as }

export const ADMIN = "64e000000000000000000001"
export const ALICE = "64e000000000000000000002" // the affiliate
export const BOB = "64e000000000000000000003" // a customer
export const CAROL = "64e000000000000000000004" // another customer / affiliate
export const WEBHOOK_SECRET = "whsec_test_affiliate_0123456789abcdefghij"
export const PRICES = {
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

const root = new URL("../", import.meta.url)
const href = (path) => new URL(path, root).href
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
  const role = user.role === "admin" || user.role === "support" ? user.role : "user";
  return { id, email: user.email, role, isAdmin: role === "admin" };
}
`)}`

/** Starts everything; returns `{ skip }` when MongoDB is unavailable. */
export async function startAffiliateHarness(dbName, env = {}) {
  const h = await startHarness(dbName, {
    STRIPE_SECRET_KEY: "sk_test_fakeKey123",
    STRIPE_WEBHOOK_SECRET: WEBHOOK_SECRET,
    AFFILIATE_HOLD_DAYS: "14",
    AFFILIATE_MIN_WITHDRAWAL_USD: "20",
    ...PRICES,
    ...env,
  })
  if (h.skip) return h
  registerHooks({
    resolve(specifier, context, nextResolve) {
      if (specifier === "@/lib/auth/current-user")
        return { url: CURRENT_USER_STUB, shortCircuit: true }
      return nextResolve(specifier, context)
    },
  })
  globalThis.__ObjectId = h.ObjectId
  return h
}

export async function resetAffiliateData(h) {
  const { collections, ObjectId } = h
  for (const name of [
    "users",
    "creditLedger",
    "stripeEvents",
    "rateLimits",
    "affiliateCodes",
    "affiliateReferrals",
    "affiliateEarnings",
    "affiliateAccounts",
    "billingPayments",
    "payoutMethods",
    "payoutRequests",
  ])
    await collections[name].deleteMany({})
  await newUser(collections, ObjectId, ADMIN, undefined, {
    role: "admin",
    adminSource: "manual",
    email: "admin@example.com",
  })
  await newUser(collections, ObjectId, ALICE, undefined, {
    email: "alice@example.com",
    plan: "free",
  })
  await newUser(collections, ObjectId, BOB, undefined, {
    email: "bob@example.com",
    plan: "free",
    stripeCustomerId: "cus_bob",
  })
  await newUser(collections, ObjectId, CAROL, undefined, {
    email: "carol@example.com",
    plan: "free",
    stripeCustomerId: "cus_carol",
  })
  as(null)
  delete globalThis.__mockPayout
}

/**
 * Answers Stripe (and, when given, other hosts) from memory; records every
 * call as { host, method, path, form, json, headers }.
 */
export function fakeNetwork(t, handlers = {}) {
  const calls = []
  let promos = 0
  const coupons = new Set()
  t.mock.method(globalThis, "fetch", async (input, init = {}) => {
    const url = new URL(String(input))
    const headers = new Headers(init.headers)
    const text = typeof init.body === "string" ? init.body : ""
    const call = {
      host: url.host,
      method: init.method ?? "GET",
      path: url.pathname,
      headers,
      form:
        url.host === "api.stripe.com" && text
          ? Object.fromEntries(new URLSearchParams(text))
          : {},
      json: text.startsWith("{") ? JSON.parse(text) : null,
    }
    calls.push(call)
    const json = (body, status = 200) =>
      new Response(JSON.stringify(body), {
        status,
        headers: { "content-type": "application/json", "request-id": "req_1" },
      })
    if (handlers[url.host]) return handlers[url.host](call, json)
    assert.equal(
      url.host,
      "api.stripe.com",
      `unexpected request to ${url.host}`
    )
    let match
    if ((match = url.pathname.match(/^\/v1\/prices\/(.+)$/))) {
      const [cents, interval] = AMOUNTS[match[1]]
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
    if ((match = url.pathname.match(/^\/v1\/coupons\/(.+)$/))) {
      if (coupons.has(match[1])) return json({ id: match[1], object: "coupon" })
      return json(
        {
          error: {
            type: "invalid_request_error",
            code: "resource_missing",
            message: "No such coupon",
          },
        },
        404
      )
    }
    if (url.pathname === "/v1/coupons") {
      coupons.add(call.form.id)
      return json({ id: call.form.id, object: "coupon" })
    }
    if (url.pathname === "/v1/promotion_codes")
      return json({
        id: `promo_${++promos}`,
        object: "promotion_code",
        code: call.form.code,
      })
    if (url.pathname.startsWith("/v1/promotion_codes/"))
      return json({
        id: url.pathname.split("/").pop(),
        object: "promotion_code",
      })
    if (url.pathname === "/v1/customers")
      return json({ id: "cus_new", object: "customer" })
    if (url.pathname === "/v1/checkout/sessions")
      return json({
        id: "cs_new",
        object: "checkout.session",
        url: "https://checkout.stripe.test/c/pay/cs_new",
      })
    if (url.pathname === "/v1/billing_portal/sessions")
      return json({ id: "bps_1", url: "https://billing.stripe.test/p" })
    if (url.pathname === "/v1/invoice_payments")
      return json({
        object: "list",
        data: handlers.invoicePayments ? handlers.invoicePayments(call) : [],
        has_more: false,
      })
    return json({ error: { message: "not found" } }, 404)
  })
  return calls
}

let seq = 0

/** A signed Stripe webhook request for `object` as event `type`. */
export function signed(type, object, created = Math.floor(Date.now() / 1000)) {
  const payload = JSON.stringify({
    id: `evt_aff_${++seq}_${Date.now()}`,
    object: "event",
    type,
    created,
    api_version: Stripe.API_VERSION,
    data: { object },
  })
  const header = Stripe.webhooks.generateTestHeaderString({
    payload,
    secret: WEBHOOK_SECRET,
  })
  return () =>
    new Request("https://app.test/api/webhooks/stripe", {
      method: "POST",
      headers: {
        "stripe-signature": header,
        "content-type": "application/json",
      },
      body: payload,
    })
}

/** A paid subscription invoice for BOB (or `customer`) on Plus monthly. */
export function invoice(
  id,
  {
    customer = "cus_bob",
    userId = BOB,
    amountPaid = 2700,
    discount = 300,
    tax = 0,
    code,
    paidAt = new Date(),
    reason = "subscription_cycle",
    paymentIntent,
  } = {}
) {
  return {
    id,
    object: "invoice",
    billing_reason: reason,
    customer,
    currency: "usd",
    amount_paid: amountPaid,
    total: amountPaid,
    total_discount_amounts: discount ? [{ amount: discount }] : [],
    total_taxes: tax ? [{ amount: tax }] : [],
    status_transitions: { paid_at: Math.floor(paidAt.getTime() / 1000) },
    ...(paymentIntent
      ? {
          payments: {
            object: "list",
            data: [
              {
                payment: {
                  type: "payment_intent",
                  payment_intent: paymentIntent,
                },
              },
            ],
          },
        }
      : {}),
    parent: {
      type: "subscription_details",
      subscription_details: {
        subscription: `sub_${customer}`,
        metadata: { userId, ...(code ? { affiliateCode: code } : {}) },
      },
    },
    lines: {
      object: "list",
      data: [
        {
          id: `il_${id}`,
          period: { start: 1_700_000_000, end: 1_800_000_000 },
          pricing: {
            type: "price_details",
            price_details: { price: "price_plus_m", product: "prod_x" },
          },
        },
      ],
    },
  }
}

/** A paid top-up Checkout Session for `userId`. */
export function topupSession(
  id,
  {
    userId,
    customer,
    code,
    total = 900,
    discount = 100,
    tax = 0,
    paymentIntent = `pi_${id}`,
  }
) {
  return {
    id,
    object: "checkout.session",
    mode: "payment",
    payment_status: "paid",
    amount_total: total,
    amount_subtotal: total + discount,
    total_details: {
      amount_discount: discount,
      amount_tax: tax,
      amount_shipping: 0,
    },
    currency: "usd",
    customer,
    client_reference_id: userId,
    payment_intent: paymentIntent,
    metadata: {
      userId,
      kind: "topup",
      pack: "small",
      credits: "1000",
      plan: "free",
      ...(code ? { affiliateCode: code } : {}),
    },
  }
}

export const DAY = 24 * 60 * 60 * 1000

export { SLOW as SLOW_TIMEOUT }
