// Lookup lists (decision 3.14): signed-in only, allowlisted documented GET
// endpoints, called with the server key, cached, display fields only.
import assert from "node:assert/strict"
import { test } from "node:test"

import { registerTsResolver } from "./catalog-harness.mjs"

registerTsResolver()

const { GET } = await import("../app/api/lookups/[source]/route.ts")
const { loadLookup, LookupError, LOOKUP_ENDPOINTS } = await import(
  "../generation/lookups.ts"
)
const { resetEnvCache } = await import("../lib/env.ts")

const context = (source) => ({ params: Promise.resolve({ source }) })
const ID = "c2143317-f28d-4c3c-a0b8-39bd547e08a7"

function withEnv(t, values) {
  const saved = {}
  for (const [key, value] of Object.entries(values)) {
    saved[key] = process.env[key]
    if (value === undefined) delete process.env[key]
    else process.env[key] = value
  }
  resetEnvCache()
  t.after(() => {
    for (const [key, value] of Object.entries(saved)) {
      if (value === undefined) delete process.env[key]
      else process.env[key] = value
    }
    resetEnvCache()
  })
}

test("signed out, a lookup answers 401 before any platform call", async (t) => {
  const fetch = t.mock.method(globalThis, "fetch", async () => Response.json([]))
  const response = await GET(
    new Request("http://localhost:3000/api/lookups/soul-styles"),
    context("soul-styles")
  )
  assert.equal(response.status, 401)
  assert.equal(response.headers.get("cache-control"), "no-store")
  assert.match((await response.json()).error, /Sign in/)
  assert.equal(fetch.mock.callCount(), 0)
})

test("only documented lists are proxied", async () => {
  assert.deepEqual(Object.keys(LOOKUP_ENDPOINTS).sort(), [
    "genjutsu-restyle-presets",
    "marketing-studio-presets",
    "soul-styles",
    "soul-styles-v2",
  ])
  await assert.rejects(
    loadLookup("../requests"),
    (error) => error instanceof LookupError && error.status === 404
  )
  await assert.rejects(
    loadLookup("toString"),
    (error) => error instanceof LookupError && error.status === 404
  )
})

test("without a platform key the list is unavailable, not an error page", async (t) => {
  withEnv(t, { HF_CREDENTIALS: undefined })
  const fetch = t.mock.method(globalThis, "fetch", async () => Response.json([]))
  await assert.rejects(
    loadLookup("soul-styles", { now: 1 }),
    (error) =>
      error instanceof LookupError &&
      error.status === 503 &&
      /unavailable/.test(error.message)
  )
  assert.equal(fetch.mock.callCount(), 0)
})

test("a list is fetched with the server key, parsed and cached", async (t) => {
  withEnv(t, {
    HF_CREDENTIALS: "key-id:key-secret",
    HF_API_BASE_URL: "https://api.example.test",
  })
  const fetch = t.mock.method(globalThis, "fetch", async () =>
    Response.json({
      model: "higgsfield/genjutsu/restyle/v1.0",
      items: [{ id: ID, name: "Cel-Shaded CG Anime", preview_url: "https://cdn.example.test/p.webp" }],
    })
  )
  const first = await loadLookup("genjutsu-restyle-presets", { now: 1_000 })
  assert.deepEqual(first, [
    { value: ID, label: "Cel-Shaded CG Anime", preview: "https://cdn.example.test/p.webp" },
  ])
  const [url, init] = fetch.mock.calls[0].arguments
  assert.equal(
    url,
    "https://api.example.test/models/higgsfield/genjutsu/restyle/v1.0/presets"
  )
  assert.equal(init.method, "GET")
  assert.equal(init.headers.Authorization, "Key key-id:key-secret")
  // Cached for ten minutes.
  await loadLookup("genjutsu-restyle-presets", { now: 1_000 + 60_000 })
  assert.equal(fetch.mock.callCount(), 1)
})

test("a platform failure becomes a plain unavailable message", async (t) => {
  withEnv(t, {
    HF_CREDENTIALS: "key-id:key-secret",
    HF_API_BASE_URL: "https://api.example.test",
  })
  t.mock.method(console, "error", () => undefined)
  t.mock.method(globalThis, "fetch", async () =>
    Response.json({ detail: "Forbidden" }, { status: 403 })
  )
  await assert.rejects(
    loadLookup("soul-styles-v2", { now: 5 }),
    (error) =>
      error instanceof LookupError &&
      error.status === 503 &&
      !/Forbidden|key/.test(error.message)
  )
})

test("Marketing Studio presets page by cursor until it is null", async (t) => {
  withEnv(t, {
    HF_CREDENTIALS: "key-id:key-secret",
    HF_API_BASE_URL: "https://api.example.test",
  })
  const ids = [ID, "6f1c2a1e-3b9d-4c2a-9f0e-1a2b3c4d5e6f"]
  const fetch = t.mock.method(globalThis, "fetch", async (url) => {
    const cursor = Number(new URL(String(url)).searchParams.get("cursor"))
    return Response.json(
      cursor === 0
        ? { total: 2, cursor: 100, items: [{ id: ids[0], type: "product", name: "Studio shelf", cover_image: "https://cdn.example.test/a.webp" }] }
        : { total: 2, cursor: null, items: [{ id: ids[1], name: "Beach day", cover_image: "http://cdn.example.test/b.webp" }] }
    )
  })
  const options = await loadLookup("marketing-studio-presets", { now: 50_000_000 })
  assert.deepEqual(options, [
    { value: ids[0], label: "Studio shelf", preview: "https://cdn.example.test/a.webp" },
    { value: ids[1], label: "Beach day" },
  ])
  assert.deepEqual(
    fetch.mock.calls.map((call) => String(call.arguments[0])),
    [
      "https://api.example.test/marketing-studio/image/presets?size=100&cursor=0",
      "https://api.example.test/marketing-studio/image/presets?size=100&cursor=100",
    ]
  )
})
