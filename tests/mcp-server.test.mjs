import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { after, before, beforeEach, test } from "node:test"

import {
  APP,
  SLOW,
  as,
  balance,
  fakeHiggsfield,
  instantClient,
  newUser,
  startHarness,
  unwrapOk,
} from "./generation-harness.mjs"

// The MCP endpoint end to end over MongoDB (decision 13.73): API key
// actions, the bearer check (a revoked key is refused), ownership (user A's
// key cannot read user B's generation), the monthly cap, get_balance, and a
// generate that goes through submitForUser with real pricing and a fake
// Higgsfield. Never calls a real provider.
const ALICE = "64b000000000000000000031"
const BOB = "64b000000000000000000032"

let h
let lib

before(async () => {
  h = await startHarness("artifix-test-mcp", {}, { realPricing: true })
  if (h.skip) return
  lib = {
    server: await import("../lib/mcp/server.ts"),
    actions: await import("../lib/api-keys/actions.ts"),
    keys: await import("../lib/api-keys/keys.ts"),
    seed: await import("../lib/billing/pricing-seed.ts"),
    store: await import("../lib/billing/pricing-store.ts"),
    table: await import("../lib/billing/pricing-table.ts"),
    catalog: await import("../generation/catalog/index.ts"),
  }
  const snapshot = JSON.parse(
    readFileSync(
      new URL(
        "../docs/research/console-2026-10-24/pricing-p1.json",
        import.meta.url
      ),
      "utf8"
    )
  )
  const { docs } = lib.seed.buildPricingSeed(snapshot, lib.catalog.MODELS)
  await lib.store.applyPricingSeed(h.collections.modelPricing, docs)
}, SLOW)

after(async () => {
  if (h && !h.skip) await h.stop()
})

beforeEach(async () => {
  if (!h || h.skip) return
  const { collections, ObjectId } = h
  await Promise.all([
    collections.users.deleteMany({}),
    collections.generations.deleteMany({}),
    collections.creditLedger.deleteMany({}),
    collections.apiKeys.deleteMany({}),
    collections.rateLimits.deleteMany({}),
  ])
  await newUser(collections, ObjectId, ALICE, { subscription: 0, topup: 20 })
  await newUser(collections, ObjectId, BOB, { subscription: 0, topup: 20 })
  lib.table.invalidatePricingCache()
})

function needsMongo(t) {
  if (h.skip) {
    t.skip(h.skip)
    return false
  }
  return true
}

/** Creates a key through the server action, as `userId`. */
async function createKey(userId, monthlyCreditCap = null, name = "Test key") {
  as(userId)
  const created = unwrapOk(
    await lib.actions.createApiKey({ name, monthlyCreditCap })
  )
  return created
}

let seq = 0
/** POSTs one legacy-era JSON-RPC body to the endpoint. */
async function post(body, { key, headers = {} } = {}) {
  const request = new Request(`${APP}/api/mcp`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Accept: "application/json, text/event-stream",
      "MCP-Protocol-Version": "2025-06-18",
      ...(key ? { Authorization: `Bearer ${key}` } : {}),
      ...headers,
    },
    body: typeof body === "string" ? body : JSON.stringify(body),
  })
  return lib.server.handleMcpPost(request, {
    submitDeps: { client: await instantClient() },
  })
}

async function call(key, name, args = {}) {
  const response = await post(
    {
      jsonrpc: "2.0",
      id: ++seq,
      method: "tools/call",
      params: { name, arguments: args },
    },
    { key }
  )
  assert.equal(response.status, 200)
  const body = await response.json()
  assert.ok(body.result, JSON.stringify(body))
  return body.result
}

test(
  "the key actions: create shows the key once, list hides it, another user's key is not found",
  SLOW,
  async (t) => {
    if (!needsMongo(t)) return
    const created = await createKey(ALICE, 50, "Laptop")
    assert.match(created.key, /^afx_[A-Za-z0-9_-]{43}$/)
    assert.equal(created.record.prefix, created.key.slice(0, 12))
    const stored = await h.collections.apiKeys.findOne({
      _id: created.record.id,
    })
    assert.equal(stored.hash, lib.keys.hashApiKey(created.key))
    assert.ok(!JSON.stringify(stored).includes(created.key))
    const listed = unwrapOk(await lib.actions.listApiKeys())
    assert.equal(listed.length, 1)
    assert.ok(!JSON.stringify(listed).includes(created.key))
    assert.ok(!("hash" in listed[0]))
    // Bob can neither revoke nor change Alice's key: it reads as not found.
    as(BOB)
    assert.deepEqual(
      await lib.actions.revokeApiKey({ id: created.record.id }),
      {
        ok: false,
        error: "API key not found.",
      }
    )
    assert.deepEqual(
      await lib.actions.setApiKeyCap({
        id: created.record.id,
        monthlyCreditCap: 1,
      }),
      { ok: false, error: "API key not found." }
    )
    assert.deepEqual(unwrapOk(await lib.actions.listApiKeys()), [])
    // Signed out: refused.
    as(null)
    assert.equal((await lib.actions.createApiKey({ name: "x" })).ok, false)
  }
)

test(
  "no key, a wrong key or a revoked key gets 401 with WWW-Authenticate; GET is 405; a foreign Origin is 403",
  SLOW,
  async (t) => {
    if (!needsMongo(t)) return
    const ping = { jsonrpc: "2.0", id: 1, method: "ping" }
    const missing = await post(ping)
    assert.equal(missing.status, 401)
    assert.match(missing.headers.get("www-authenticate"), /^Bearer/)
    assert.equal((await missing.json()).error.code, -31001)

    const wrong = await post(ping, { key: lib.keys.generateApiKey().key })
    assert.equal(wrong.status, 401)
    assert.match(wrong.headers.get("www-authenticate"), /invalid_token/)

    const { key, record } = await createKey(ALICE)
    assert.equal((await post(ping, { key })).status, 200)
    as(ALICE)
    unwrapOk(await lib.actions.revokeApiKey({ id: record.id }))
    const revoked = await post(ping, { key })
    assert.equal(revoked.status, 401)

    const { key: other } = await createKey(ALICE)
    const foreign = await post(ping, {
      key: other,
      headers: { Origin: "https://evil.example" },
    })
    assert.equal(foreign.status, 403)
    assert.equal(lib.server.methodNotAllowed().status, 405)
    // lastUsedAt is recorded by an accepted request, not by a refused one.
    const used = await h.collections.apiKeys.findOne({ _id: record.id })
    assert.ok(used.lastUsedAt instanceof Date)
    const refused = await h.collections.apiKeys.findOne({
      prefix: other.slice(0, 12),
    })
    assert.equal(refused.lastUsedAt, null)
  }
)

test(
  "the protocol over HTTP: initialize, notifications get 202, tools/list, parse errors, modern discover",
  SLOW,
  async (t) => {
    if (!needsMongo(t)) return
    const { key } = await createKey(ALICE)
    const init = await post(
      {
        jsonrpc: "2.0",
        id: 1,
        method: "initialize",
        params: {
          protocolVersion: "2025-06-18",
          capabilities: {},
          clientInfo: { name: "test", version: "1" },
        },
      },
      { key, headers: { "MCP-Protocol-Version": "" } }
    )
    assert.equal(init.status, 200)
    assert.equal(init.headers.get("content-type"), "application/json")
    assert.equal(init.headers.get("mcp-session-id"), null)
    const initBody = await init.json()
    assert.equal(initBody.result.protocolVersion, "2025-06-18")
    assert.deepEqual(initBody.result.capabilities, { tools: {} })
    assert.equal(initBody.result.serverInfo.name, "artifix")

    const note = await post(
      { jsonrpc: "2.0", method: "notifications/initialized" },
      { key }
    )
    assert.equal(note.status, 202)
    assert.equal(await note.text(), "")

    const list = await (
      await post({ jsonrpc: "2.0", id: 2, method: "tools/list" }, { key })
    ).json()
    assert.equal(list.result.tools.length, 6)

    const parse = await post("{nope", { key })
    assert.equal(parse.status, 400)
    assert.equal((await parse.json()).error.code, -32700)

    const unknown = await (
      await post({ jsonrpc: "2.0", id: 3, method: "resources/list" }, { key })
    ).json()
    assert.equal(unknown.error.code, -32601)

    const badTool = await (
      await post(
        {
          jsonrpc: "2.0",
          id: 4,
          method: "tools/call",
          params: { name: "nope" },
        },
        { key }
      )
    ).json()
    assert.equal(badTool.error.code, -32602)

    const batch = await post(
      [
        { jsonrpc: "2.0", id: 5, method: "ping" },
        { jsonrpc: "2.0", method: "notifications/initialized" },
      ],
      { key, headers: { "MCP-Protocol-Version": "2025-03-26" } }
    )
    assert.deepEqual(await batch.json(), [
      { jsonrpc: "2.0", id: 5, result: {} },
    ])

    const meta = {
      "io.modelcontextprotocol/protocolVersion": "2026-07-28",
      "io.modelcontextprotocol/clientCapabilities": {},
    }
    const discover = await post(
      {
        jsonrpc: "2.0",
        id: 6,
        method: "server/discover",
        params: { _meta: meta },
      },
      {
        key,
        headers: {
          "MCP-Protocol-Version": "2026-07-28",
          "Mcp-Method": "server/discover",
        },
      }
    )
    assert.equal(discover.status, 200)
    const discovered = await discover.json()
    assert.equal(discovered.result.resultType, "complete")
    assert.ok(discovered.result.supportedVersions.includes("2026-07-28"))

    const modernUnknown = await post(
      {
        jsonrpc: "2.0",
        id: 7,
        method: "prompts/list",
        params: { _meta: meta },
      },
      {
        key,
        headers: {
          "MCP-Protocol-Version": "2026-07-28",
          "Mcp-Method": "prompts/list",
        },
      }
    )
    assert.equal(modernUnknown.status, 404)
    assert.equal((await modernUnknown.json()).error.code, -32601)

    const balanceCall = await post(
      {
        jsonrpc: "2.0",
        id: 8,
        method: "tools/call",
        params: { name: "get_balance", arguments: {}, _meta: meta },
      },
      {
        key,
        headers: {
          "MCP-Protocol-Version": "2026-07-28",
          "Mcp-Method": "tools/call",
          "Mcp-Name": "get_balance",
        },
      }
    )
    const balanceBody = await balanceCall.json()
    assert.equal(balanceBody.result.resultType, "complete")
    assert.equal(balanceBody.result.isError, false)
  }
)

test("get_balance shows the credits and the key's cap", SLOW, async (t) => {
  if (!needsMongo(t)) return
  const { key } = await createKey(ALICE, 40)
  const result = await call(key, "get_balance")
  assert.equal(result.isError, false)
  assert.deepEqual(result.structuredContent.credits, {
    total: 20,
    plan: 0,
    top_up: 20,
  })
  assert.equal(result.structuredContent.api_key.monthly_credit_cap, 40)
  assert.equal(result.structuredContent.api_key.spent_this_month, 0)
  assert.equal(result.content[0].type, "text")
  assert.match(result.content[0].text, /20 credits available/)
})

test(
  "list_models and estimate_cost use the catalog and the live prices",
  SLOW,
  async (t) => {
    if (!needsMongo(t)) return
    const { key } = await createKey(ALICE)
    const listed = await call(key, "list_models", { surface: "image" })
    assert.equal(listed.isError, false)
    const zImage = listed.structuredContent.models.find(
      (m) => m.id === "z-image-turbo"
    )
    assert.ok(zImage, "z-image-turbo is offered")
    assert.ok(zImage.settings.some((s) => s.key === "aspectRatio"))
    assert.ok(
      listed.structuredContent.models.every((m) => m.surface === "image")
    )
    const quote = await call(key, "estimate_cost", {
      model: "z-image-turbo",
      settings: { aspectRatio: "1:1", resolution: "1k" },
    })
    assert.equal(quote.isError, false)
    assert.equal(quote.structuredContent.credits, 3)
    const bad = await call(key, "estimate_cost", {
      model: "z-image-turbo",
      settings: { resolution: "9k" },
    })
    assert.equal(bad.isError, true)
    const missing = await call(key, "estimate_cost", { model: "no-such-model" })
    assert.equal(missing.isError, true)
    assert.match(missing.content[0].text, /list_models/)
  }
)

test(
  "generate goes through submitForUser: charged, tagged with the key, readable by its owner only",
  SLOW,
  async (t) => {
    if (!needsMongo(t)) return
    const hf = fakeHiggsfield(t)
    const { key: aliceKey, record } = await createKey(ALICE)
    const { key: bobKey } = await createKey(BOB)
    const started = await call(aliceKey, "generate", {
      model: "z-image-turbo",
      prompt: "A red fox in snow",
      settings: { aspectRatio: "1:1", resolution: "1k" },
    })
    assert.equal(started.isError, false, started.content[0].text)
    const id = started.structuredContent.generation_id
    assert.equal(started.structuredContent.credits_charged, 3)
    assert.equal(hf.submits.length, 1)
    const doc = await h.collections.generations.findOne({ _id: id })
    assert.equal(doc.userId, ALICE)
    assert.equal(doc.apiKeyId, record.id)
    assert.equal(doc.cost, 3)
    assert.deepEqual(await balance(h.collections, h.ObjectId, ALICE), {
      subscription: 0,
      topup: 17,
    })

    const own = await call(aliceKey, "get_generation", { id })
    assert.equal(own.isError, false)
    assert.equal(own.structuredContent.id, id)

    // Bob's key cannot read Alice's run: exactly like a missing one.
    const theirs = await call(bobKey, "get_generation", { id })
    assert.equal(theirs.isError, true)
    assert.equal(theirs.content[0].text, "Generation not found.")
    const bobList = await call(bobKey, "list_generations", {})
    assert.deepEqual(bobList.structuredContent.generations, [])
    const aliceList = await call(aliceKey, "list_generations", { limit: 5 })
    assert.deepEqual(
      aliceList.structuredContent.generations.map((g) => g.id),
      [id]
    )

    // A model that needs media is refused before anything is charged.
    const edit = lib.catalog.MODELS.find((m) => m.id === "seedance-2.5-edit")
    if (edit) {
      const refused = await call(aliceKey, "generate", {
        model: edit.id,
        prompt: "x",
      })
      assert.equal(refused.isError, true)
    }
    assert.equal(hf.submits.length, 1)
  }
)

test(
  "the monthly cap refuses a run that would exceed it, and nothing is charged or sent",
  SLOW,
  async (t) => {
    if (!needsMongo(t)) return
    const hf = fakeHiggsfield(t)
    const { key } = await createKey(ALICE, 5)
    const args = {
      model: "z-image-turbo",
      prompt: "A red fox in snow",
      settings: { aspectRatio: "1:1", resolution: "1k" },
    }
    const first = await call(key, "generate", args)
    assert.equal(first.isError, false, first.content[0].text)
    const second = await call(key, "generate", args)
    assert.equal(second.isError, true)
    assert.match(
      second.content[0].text,
      /monthly cap is 5 credits and only 2 remain/
    )
    assert.match(second.content[0].text, /API_KEY_CAP_REACHED/)
    assert.equal(hf.submits.length, 1)
    assert.equal(await h.collections.generations.countDocuments({}), 1)
    assert.deepEqual(await balance(h.collections, h.ObjectId, ALICE), {
      subscription: 0,
      topup: 17,
    })
    // A refunded run no longer counts against the cap.
    await h.collections.generations.updateMany(
      {},
      { $set: { status: "failed" } }
    )
    const third = await call(key, "generate", args)
    assert.equal(third.isError, false, third.content[0].text)
    const balanceResult = await call(key, "get_balance")
    assert.equal(balanceResult.structuredContent.api_key.spent_this_month, 3)
  }
)
