import assert from "node:assert/strict"
import { registerHooks } from "node:module"
import { test } from "node:test"

// The optional promo bar (ui-inventory §3.2, decision 6.13): off by default,
// generator pages and signed-out visitors by default, a time window, and a
// per-browser dismissal that survives a missing or throwing localStorage.
registerHooks({
  resolve(specifier, context, nextResolve) {
    try {
      return nextResolve(specifier, context)
    } catch (error) {
      if (error.code === "ERR_MODULE_NOT_FOUND" && specifier.startsWith(".")) return nextResolve(`${specifier}.ts`, context)
      throw error
    }
  },
})

const promo = await import("../lib/site/promo.ts")

const base = {
  id: "launch-2026",
  message: "Our own launch offer.",
  pages: "generators",
  audience: "signed-out",
}
const now = Date.parse("2026-11-01T12:00:00Z")

function memoryStorage() {
  const map = new Map()
  return {
    map,
    getItem: (key) => (map.has(key) ? map.get(key) : null),
    setItem: (key, value) => map.set(key, String(value)),
  }
}

test("no promo is configured by default, so the bar renders nothing", () => {
  assert.equal(promo.PROMO, null)
  assert.equal(promo.shouldShowPromo(promo.PROMO, { pathname: "/image", signedIn: false, now, dismissed: false }), false)
})

test("generator pages and signed-out visitors only, unless configured otherwise", () => {
  const show = (p, pathname, signedIn) => promo.shouldShowPromo(p, { pathname, signedIn, now, dismissed: false })
  for (const path of ["/image", "/video?model=kling-3", "/audio"]) assert.equal(show(base, path, false), true, path)
  for (const path of ["/", "/pricing", "/effects", "/imagery"]) assert.equal(show(base, path, false), false, path)
  assert.equal(show(base, "/image", true), false)
  const everywhere = { ...base, pages: "all", audience: "everyone" }
  assert.equal(show(everywhere, "/", true), true)
  assert.equal(show(everywhere, "/pricing", false), true)
})

test("the optional window bounds the promo; a bad date hides it", () => {
  const show = (p) => promo.shouldShowPromo(p, { pathname: "/video", signedIn: false, now, dismissed: false })
  assert.equal(show({ ...base, startsAt: "2026-10-01T00:00:00Z", endsAt: "2026-12-01T00:00:00Z" }), true)
  assert.equal(show({ ...base, startsAt: "2026-11-02T00:00:00Z" }), false)
  assert.equal(show({ ...base, endsAt: "2026-11-01T12:00:00Z" }), false)
  assert.equal(show({ ...base, endsAt: "not a date" }), false)
})

test("a dismissal is remembered per promo id", () => {
  const storage = memoryStorage()
  assert.equal(promo.isPromoDismissed(storage, base.id), false)
  assert.equal(promo.dismissPromo(storage, base.id), true)
  assert.equal(storage.map.get(promo.promoDismissKey(base.id)), "1")
  assert.equal(promo.isPromoDismissed(storage, base.id), true)
  assert.equal(promo.isPromoDismissed(storage, "next-promo"), false)
  assert.equal(promo.shouldShowPromo(base, { pathname: "/image", signedIn: false, now, dismissed: true }), false)
})

test("a missing or throwing store never breaks the page", () => {
  const throwing = {
    getItem() {
      throw new Error("SecurityError")
    },
    setItem() {
      throw new Error("QuotaExceededError")
    },
  }
  assert.equal(promo.isPromoDismissed(throwing, base.id), false)
  assert.equal(promo.dismissPromo(throwing, base.id), false)
  assert.equal(promo.isPromoDismissed(null, base.id), false)
  assert.equal(promo.dismissPromo(undefined, base.id), false)
  // No window in node: no storage.
  assert.equal(promo.browserLocalStorage(), null)
})
