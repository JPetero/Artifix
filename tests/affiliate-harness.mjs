// Shared setup for the affiliate and payout tests (decisions 13.30, 13.39):
// the generation harness (a real MongoDB replica set, stubbed session), a
// session stub that also answers getCurrentUser (role from the user
// document, as in admin-actions.test.mjs), a fake network for Paddle,
// PayPal and Xendit behind a stubbed fetch, and signed Paddle events.
import assert from "node:assert/strict"
import { createHmac } from "node:crypto"
import { registerHooks } from "node:module"

import { SLOW, as, newUser, startHarness } from "./generation-harness.mjs"

export { SLOW, as }

export const ADMIN = "64e000000000000000000001"
export const ALICE = "64e000000000000000000002" // the affiliate
export const BOB = "64e000000000000000000003" // a customer
export const CAROL = "64e000000000000000000004" // another customer / affiliate
export const API_KEY =
  "pdl_sdbx_apikey_01affiliatekey00000000000_affiliatekey0000000000_abc"
export const WEBHOOK_SECRET = "pdl_ntfset_01affiliate_0123456789abcdefghij"
const pri = (name) => `pri_${name}${"0".repeat(26)}`.slice(0, 30)
export const PRICE = {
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
export const PRICES = {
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
const PADDLE_HOST = "sandbox-api.paddle.com"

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
    PADDLE_ENV: "sandbox",
    PADDLE_API_KEY: API_KEY,
    PADDLE_WEBHOOK_SECRET: WEBHOOK_SECRET,
    NEXT_PUBLIC_PADDLE_CLIENT_TOKEN: "test_affiliatetoken0123",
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
    "billingEvents",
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
    paddleCustomerId: "ctm_bob",
  })
  await newUser(collections, ObjectId, CAROL, undefined, {
    email: "carol@example.com",
    plan: "free",
    paddleCustomerId: "ctm_carol",
  })
  as(null)
  delete globalThis.__mockPayout
}

/**
 * Answers the Paddle API (and, when given, other hosts) from memory;
 * records every call as { host, method, path, query, json, headers }.
 * Discounts persist per call to fakeNetwork, listable by `code`.
 */
export function fakeNetwork(t, handlers = {}) {
  const calls = []
  const discounts = []
  let transactions = 0
  t.mock.method(globalThis, "fetch", async (input, init = {}) => {
    const url = new URL(String(input))
    const headers = new Headers(init.headers)
    const text = typeof init.body === "string" ? init.body : ""
    const call = {
      host: url.host,
      method: init.method ?? "GET",
      path: url.pathname,
      query: url.searchParams,
      headers,
      json: text.startsWith("{") ? JSON.parse(text) : null,
    }
    calls.push(call)
    const json = (body, status = 200) =>
      new Response(JSON.stringify(body), {
        status,
        headers: { "content-type": "application/json" },
      })
    if (handlers[url.host]) return handlers[url.host](call, json)
    assert.equal(url.host, PADDLE_HOST, `unexpected request to ${url.host}`)
    assert.equal(headers.get("authorization"), `Bearer ${API_KEY}`)
    const data = (value, status = 200) => json({ data: value, meta: {} }, status)
    let match
    if ((match = url.pathname.match(/^\/prices\/(.+)$/))) {
      const [cents, interval] = AMOUNTS[match[1]]
      return data({
        id: match[1],
        status: "active",
        billing_cycle: interval ? { interval, frequency: 1 } : null,
        unit_price: { amount: String(cents), currency_code: "USD" },
      })
    }
    if (url.pathname === "/discounts" && call.method === "GET") {
      const code = url.searchParams.get("code")
      return data(discounts.filter((d) => d.code === code))
    }
    if (url.pathname === "/discounts" && call.method === "POST") {
      const discount = {
        id: `dsc_${String(discounts.length + 1).padStart(26, "0")}`,
        status: "active",
        ...call.json,
      }
      discounts.push(discount)
      return data(discount, 201)
    }
    if (url.pathname === "/transactions" && call.method === "POST")
      return data({ id: `txn_new_${++transactions}`, status: "draft" }, 201)
    if (url.pathname.endsWith("/portal-sessions"))
      return data({
        urls: {
          general: { overview: "https://customer-portal.paddle.com/cpl_1" },
          subscriptions: [],
        },
      })
    return json({ error: { code: "not_found" } }, 404)
  })
  return calls
}

let seq = 0

/** A Paddle webhook request for `data` as event `type`, signed with the test secret. */
export function signed(type, data, occurredAt = new Date()) {
  const payload = JSON.stringify({
    event_id: `evt_aff_${++seq}_${Date.now()}`,
    event_type: type,
    occurred_at: occurredAt.toISOString(),
    notification_id: `ntf_aff_${seq}`,
    data,
  })
  const ts = Math.floor(Date.now() / 1000)
  const h1 = createHmac("sha256", WEBHOOK_SECRET)
    .update(`${ts}:${payload}`)
    .digest("hex")
  return () =>
    new Request("https://app.test/api/webhooks/paddle", {
      method: "POST",
      headers: {
        "paddle-signature": `ts=${ts};h1=${h1}`,
        "content-type": "application/json",
      },
      body: payload,
    })
}

function totals({ paid, discount, tax }) {
  return {
    subtotal: String(paid - tax + discount),
    discount: String(discount),
    tax: String(tax),
    total: String(paid),
    grand_total: String(paid),
    currency_code: "USD",
  }
}

/** A completed Plus monthly renewal for BOB (or `customer`). */
export function invoice(
  id,
  {
    customer = "ctm_bob",
    userId = BOB,
    amountPaid = 2700,
    discount = 300,
    tax = 0,
    code,
    paidAt = new Date(),
    origin = "subscription_recurring",
  } = {}
) {
  return {
    id,
    status: "completed",
    origin,
    customer_id: customer,
    subscription_id: `sub_${customer}`,
    currency_code: "USD",
    custom_data: { userId, ...(code ? { affiliateCode: code } : {}) },
    billing_period: {
      starts_at: "2026-01-01T00:00:00.000Z",
      ends_at: "2027-01-01T00:00:00.000Z",
    },
    items: [{ price: { id: PRICE.plus_m }, quantity: 1 }],
    details: { totals: totals({ paid: amountPaid, discount, tax }) },
    billed_at: paidAt.toISOString(),
  }
}

/** A completed small-pack transaction for `userId`. */
export function topupSession(
  id,
  { userId, customer, code, total = 900, discount = 100, tax = 0 }
) {
  return {
    id,
    status: "completed",
    origin: "web",
    customer_id: customer,
    subscription_id: null,
    currency_code: "USD",
    custom_data: {
      userId,
      kind: "topup",
      pack: "small",
      ...(code ? { affiliateCode: code } : {}),
    },
    billing_period: null,
    items: [{ price: { id: PRICE.pack_s }, quantity: 1 }],
    details: { totals: totals({ paid: total, discount, tax }) },
    billed_at: new Date().toISOString(),
  }
}

/** An approved refund (or chargeback) of `amount` cents on a transaction. */
export function refund(id, transactionId, amount, action = "refund") {
  return {
    id,
    action,
    type: "partial",
    status: "approved",
    transaction_id: transactionId,
    customer_id: "ctm_bob",
    totals: {
      subtotal: String(amount),
      tax: "0",
      total: String(amount),
      currency_code: "USD",
    },
  }
}

export const DAY = 24 * 60 * 60 * 1000

export { SLOW as SLOW_TIMEOUT }
