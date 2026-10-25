// The local Higgsfield mock (scripts/mock-higgsfield/): dev/test tooling that
// imitates the documented REST API (docs/higgsfield-api.md) so the generation
// lifecycle can be exercised without a real key. Runs in fast mode on an
// ephemeral port.
import assert from "node:assert/strict"
import { spawn } from "node:child_process"
import { createHmac, timingSafeEqual } from "node:crypto"
import { readFileSync } from "node:fs"
import { createServer } from "node:http"
import { after, before, describe, test } from "node:test"
import { fileURLToPath } from "node:url"
import { crc32, inflateSync } from "node:zlib"
import {
  createMockHiggsfield,
  DEFAULT_WEBHOOK_SECRET,
} from "../scripts/mock-higgsfield/mock.mjs"
import { placeholderPng } from "../scripts/mock-higgsfield/png.mjs"

const ROOT = new URL("../", import.meta.url)
const FIXTURES = new URL("tests/fixtures/mock-media/", ROOT)
const SAMPLE_MP4 = readFileSync(new URL("sample.mp4", FIXTURES))
const SAMPLE_PORTRAIT_MP4 = readFileSync(
  new URL("sample-portrait.mp4", FIXTURES)
)
const SAMPLE_WAV = readFileSync(new URL("sample.wav", FIXTURES))
const AUTH = { authorization: "Key mock_id:mock_secret" }
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/
const TERMINAL = new Set(["completed", "failed", "nsfw", "canceled"])
const SEEDANCE = "bytedance/seedance-2.5/text-to-video"
const SOUL2 = "higgsfield-ai/soul/v2/standard"

let mock
let base

before(async () => {
  // Fast timings; [mock:slow] and [mock:expire] get more slack so a loaded
  // machine (the whole suite runs in parallel) cannot race them.
  mock = createMockHiggsfield({
    port: 0,
    fast: true,
    log: false,
    slowMs: 10_000,
    expireMs: 800,
  })
  base = await mock.listen()
})
after(() => mock.close())

async function call(
  method,
  path,
  { body, headers = {}, auth = true, raw = false, root = base } = {}
) {
  const response = await fetch(
    path.startsWith("http") ? path : `${root}${path}`,
    {
      method,
      headers: {
        ...(auth ? AUTH : {}),
        ...(body !== undefined && !raw
          ? { "content-type": "application/json" }
          : {}),
        ...headers,
      },
      body: body === undefined ? undefined : raw ? body : JSON.stringify(body),
    }
  )
  const bytes = Buffer.from(await response.arrayBuffer())
  const text = bytes.toString("utf8")
  let json
  try {
    json = text ? JSON.parse(text) : undefined
  } catch {
    json = undefined
  }
  return {
    status: response.status,
    headers: response.headers,
    bytes,
    text,
    json,
  }
}

const submit = (endpoint, body, options = {}) =>
  call("POST", `/${endpoint}${options.query ?? ""}`, { body, ...options })

async function waitFor(
  requestId,
  predicate = (s) => TERMINAL.has(s.status),
  timeoutMs = 5000
) {
  const deadline = Date.now() + timeoutMs
  for (;;) {
    const { json } = await call("GET", `/requests/${requestId}/status`)
    if (predicate(json)) return json
    if (Date.now() > deadline)
      throw new Error(`timed out; last status ${JSON.stringify(json)}`)
    await new Promise((resolve) => setTimeout(resolve, 10))
  }
}

/** Parses a PNG, checking signature, chunk CRCs and the inflated IDAT size. */
function parsePng(bytes) {
  assert.deepEqual(
    [...bytes.subarray(0, 8)],
    [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]
  )
  let offset = 8
  let header
  const idat = []
  let ended = false
  while (offset < bytes.length) {
    const length = bytes.readUInt32BE(offset)
    const type = bytes.toString("latin1", offset + 4, offset + 8)
    const data = bytes.subarray(offset + 8, offset + 8 + length)
    const crc = bytes.readUInt32BE(offset + 8 + length)
    assert.equal(
      crc,
      crc32(bytes.subarray(offset + 4, offset + 8 + length)) >>> 0,
      `${type} CRC`
    )
    if (type === "IHDR")
      header = {
        width: data.readUInt32BE(0),
        height: data.readUInt32BE(4),
        depth: data[8],
        color: data[9],
      }
    if (type === "IDAT") idat.push(data)
    if (type === "IEND") ended = true
    offset += 12 + length
  }
  assert.ok(header && ended, "IHDR and IEND present")
  assert.equal(header.depth, 8)
  assert.equal(header.color, 2)
  const raw = inflateSync(Buffer.concat(idat))
  assert.equal(raw.length, header.height * (1 + header.width * 3))
  return header
}

/** Top-level MP4 box types. */
function mp4Boxes(bytes) {
  const types = []
  for (let offset = 0; offset + 8 <= bytes.length;) {
    const size = bytes.readUInt32BE(offset)
    types.push(bytes.toString("latin1", offset + 4, offset + 8))
    if (size < 8) break
    offset += size
  }
  return types
}

/** Standard Webhooks verification exactly as docs/higgsfield-api.md §11 describes it. */
function verifySignature(secret, headers, rawBody) {
  const key = Buffer.from(secret.replace(/^whsec_/, ""), "base64")
  const id = headers["webhook-id"]
  const timestamp = headers["webhook-timestamp"]
  const expected = createHmac("sha256", key)
    .update(`${id}.${timestamp}.${rawBody}`)
    .digest()
  const matches = (headers["webhook-signature"] ?? "")
    .split(" ")
    .some((entry) => {
      const [version, signature] = entry.split(",")
      if (version !== "v1" || !signature) return false
      const given = Buffer.from(signature, "base64")
      return (
        given.length === expected.length && timingSafeEqual(given, expected)
      )
    })
  return matches && Math.abs(Date.now() / 1000 - Number(timestamp)) <= 300
}

let Webhook
try {
  ;({ Webhook } = await import("standardwebhooks"))
} catch {
  Webhook = undefined // not installed: the manual verification above still runs
}

/** A local webhook receiver; `respond(n)` picks the status of the n-th delivery. */
async function receiver(respond = () => 204) {
  const deliveries = []
  const server = createServer((req, res) => {
    const chunks = []
    req.on("data", (chunk) => chunks.push(chunk))
    req.on("end", () => {
      const delivery = {
        url: req.url,
        headers: req.headers,
        raw: Buffer.concat(chunks).toString("utf8"),
      }
      deliveries.push(delivery)
      res.statusCode = respond(deliveries.length, delivery)
      res.end()
    })
  })
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve))
  return {
    url: `http://127.0.0.1:${server.address().port}/api/webhooks/higgsfield?gid=g1&t=token`,
    deliveries,
    close: () => {
      server.closeAllConnections()
      return new Promise((resolve) => server.close(resolve))
    },
  }
}

const hook = (url) => `?hf_webhook=${encodeURIComponent(url)}`

describe("auth and routing", () => {
  test("rejects missing, Bearer and wrong credentials with 401", async () => {
    for (const headers of [
      {},
      { authorization: "Bearer mock_id:mock_secret" },
      { authorization: "Key mock_id:wrong" },
      { authorization: "Key mock_id" },
    ]) {
      const res = await call("POST", `/${SOUL2}`, {
        body: { prompt: "x" },
        auth: false,
        headers,
      })
      assert.equal(res.status, 401, JSON.stringify(headers))
      assert.deepEqual(res.json, { detail: "Invalid credentials" })
    }
    const status = await call(
      "GET",
      "/requests/d7e6c0f3-6699-4f6c-bb45-2ad7fd9158ff/status",
      { auth: false }
    )
    assert.equal(status.status, 401)
  })

  test("accepts the legacy hf-api-key / hf-secret headers and sets X-Correlation-ID", async () => {
    const res = await call("GET", "/v1/text2image/soul-styles", {
      auth: false,
      headers: { "hf-api-key": "mock_id", "hf-secret": "mock_secret" },
    })
    assert.equal(res.status, 200)
    assert.match(res.headers.get("x-correlation-id"), UUID)
  })

  test("unknown paths 404, wrong methods 405", async () => {
    assert.equal((await submit("no-such/model", { prompt: "x" })).status, 404)
    assert.equal(
      (await call("POST", "/estimate/no-such/model", { body: {} })).status,
      404
    )
    assert.equal((await call("GET", `/${SOUL2}`)).status, 405)
    assert.equal(
      (await call("POST", "/v1/custom-references", { body: {} })).status,
      404
    )
  })

  test("routes every endpointId of both schema files (submit and estimate)", async () => {
    const ids = new Set()
    for (const file of [
      "docs/higgsfield-model-schemas.json",
      "docs/console-model-schemas.json",
    ])
      for (const record of JSON.parse(readFileSync(new URL(file, ROOT), "utf8"))
        .records)
        if (record.endpointId) ids.add(record.endpointId)
    assert.equal(mock.endpoints.size, ids.size)
    const before = mock.requests.size
    // An array is never a valid body, so nothing is created.
    const results = await Promise.all(
      [...ids].map(async (id) => [
        id,
        await submit(id, []),
        await call("POST", `/estimate/${id}`, { body: [] }),
      ])
    )
    for (const [id, res, estimate] of results) {
      assert.equal(res.status, 422, id)
      assert.equal(res.json.detail[0].type, "dict_type", id)
      assert.equal(estimate.status, 422, id)
    }
    assert.equal(mock.requests.size, before)
  })

  test("classifies image endpoints (images[]) apart from video endpoints (video)", () => {
    const images = [...mock.endpoints.values()]
      .filter((e) => e.kind === "image")
      .map((e) => e.id)
    assert.deepEqual(images.sort(), [
      "alibaba/qwen-image-3/edit",
      "alibaba/qwen-image-3/text-to-image",
      "higgsfield-ai/soul/cinema",
      "higgsfield-ai/soul/standard",
      "higgsfield-ai/soul/v2/image-to-image",
      "higgsfield-ai/soul/v2/standard",
      "higgsfield/ads-studio/v1.0",
      "higgsfield/ai-influencer",
      "ideogram/v4.0",
      "marketing-studio/image",
      "marketing-studio/image/flare",
      "marketing-studio/image/sunburst",
      "recraft/v4.1/pro/text-to-image",
      "recraft/v4.1/text-to-image",
      "recraft/v4.1/utility/pro/text-to-image",
      "recraft/v4.1/utility/text-to-image",
      "xai/grok-imagine-image-2.0",
      "z-image/turbo",
    ])
    for (const endpoint of mock.endpoints.values())
      assert.ok(["image", "video"].includes(endpoint.kind), endpoint.id)
  })
})

describe("schema validation", () => {
  test("422 lists FastAPI-style items for every problem (allErrors)", async () => {
    const res = await submit(SOUL2, {
      prompt: 42,
      batch_size: 3,
      aspect_ratio: "5:5",
    })
    assert.equal(res.status, 422)
    const byField = Object.fromEntries(
      res.json.detail.map((item) => [item.loc.join("."), item])
    )
    assert.equal(byField["body.prompt"].type, "string_type")
    assert.equal(byField["body.batch_size"].type, "enum")
    assert.equal(byField["body.aspect_ratio"].type, "enum")
    for (const item of res.json.detail) assert.equal(typeof item.msg, "string")
  })

  test("missing required fields, extra fields and broken JSON", async () => {
    const missing = await submit(SEEDANCE, {})
    assert.deepEqual(
      missing.json.detail.map((d) => [d.type, d.loc]),
      [["missing", ["body", "prompt"]]]
    )
    const extra = await submit(SEEDANCE, { prompt: "x", foo: 1 })
    assert.deepEqual(
      extra.json.detail.map((d) => [d.type, d.loc]),
      [["extra_forbidden", ["body", "foo"]]]
    )
    const range = await submit(SEEDANCE, { prompt: "x", duration: 99 })
    assert.equal(range.json.detail[0].type, "less_than_equal")
    const broken = await submit(SEEDANCE, "{not json", {
      raw: true,
      headers: { "content-type": "application/json" },
    })
    assert.equal(broken.status, 422)
    assert.equal(broken.json.detail[0].type, "json_invalid")
    const none = await call("POST", `/${SEEDANCE}`)
    assert.equal(none.status, 422)
    assert.deepEqual(none.json.detail[0].loc, ["body"])
  })

  test("Hf-Expires-After and hf_webhook are checked at submit", async () => {
    const short = await submit(
      SEEDANCE,
      { prompt: "x" },
      { headers: { "hf-expires-after": "60" } }
    )
    assert.equal(short.status, 422)
    assert.deepEqual(short.json.detail[0].loc, ["header", "hf-expires-after"])
    const ok = await submit(
      SEEDANCE,
      { prompt: "x" },
      { headers: { "hf-expires-after": "3600" } }
    )
    assert.equal(ok.json.expires_after, 3600)
    for (const url of [
      "http://example.com/hook",
      "https://user:pw@example.com/hook",
      "ftp://x",
    ]) {
      const res = await submit(SEEDANCE, { prompt: "x" }, { query: hook(url) })
      assert.equal(res.status, 422, url)
      assert.deepEqual(res.json.detail[0].loc, ["query", "hf_webhook"])
    }
    for (const url of [
      "https://example.com/hook",
      "http://localhost:3000/hook",
      "http://127.0.0.1:9/x",
    ])
      assert.equal(
        (
          await submit(
            SEEDANCE,
            { prompt: "[mock:no-webhook]" },
            { query: hook(url) }
          )
        ).status,
        200,
        url
      )
  })
})

describe("generation lifecycle", () => {
  test("Seedance 2.5 text-to-video: receipt, queued -> in_progress -> completed, MP4 download", async () => {
    const res = await submit(SEEDANCE, {
      prompt: "A paper boat drifting down a rainy street",
      duration: 5,
      resolution: "720p",
      aspect_ratio: "16:9",
    })
    assert.equal(res.status, 200)
    const receipt = res.json
    assert.equal(receipt.status, "queued")
    assert.match(receipt.request_id, UUID)
    assert.equal(
      receipt.status_url,
      `${base}/requests/${receipt.request_id}/status`
    )
    assert.equal(
      receipt.cancel_url,
      `${base}/requests/${receipt.request_id}/cancel`
    )
    assert.equal(receipt.expires_after, 604800)

    // Fast mode leaves queued after 30 ms, so the first poll may already see in_progress.
    const early = (await call("GET", new URL(receipt.status_url).pathname)).json
    if (early.status !== "completed")
      assert.deepEqual(early, {
        status: early.status,
        request_id: receipt.request_id,
        status_url: receipt.status_url,
        cancel_url: receipt.cancel_url,
      })
    const running = await waitFor(
      receipt.request_id,
      (s) => s.status !== "queued"
    )
    assert.ok(["in_progress", "completed"].includes(running.status))
    const done = await waitFor(receipt.request_id)
    assert.equal(done.status, "completed")
    assert.equal(done.images, undefined)
    const expires = Date.parse(done.expires_at) - Date.now()
    assert.ok(
      expires > 6.9 * 86400_000 && expires <= 7 * 86400_000,
      done.expires_at
    )

    const video = await call("GET", done.video.url, { auth: false })
    assert.equal(video.status, 200)
    assert.equal(video.headers.get("content-type"), "video/mp4")
    assert.ok(video.bytes.equals(SAMPLE_MP4))
    const boxes = mp4Boxes(video.bytes)
    assert.equal(boxes[0], "ftyp")
    assert.ok(boxes.includes("moov") && boxes.includes("mdat"), boxes.join(","))
    assert.ok(video.bytes.includes("avcC"), "H.264 decoder config present")

    const part = await call("GET", done.video.url, {
      auth: false,
      headers: { range: "bytes=0-99" },
    })
    assert.equal(part.status, 206)
    assert.equal(part.bytes.length, 100)
    assert.equal(
      part.headers.get("content-range"),
      `bytes 0-99/${SAMPLE_MP4.length}`
    )
  })

  test("portrait video requests get the portrait fixture", async () => {
    const { json } = await submit(SEEDANCE, {
      prompt: "tall",
      aspect_ratio: "9:16",
    })
    const done = await waitFor(json.request_id)
    assert.ok(
      (await call("GET", done.video.url, { auth: false })).bytes.equals(
        SAMPLE_PORTRAIT_MP4
      )
    )
  })

  test("Soul 2.0 batch of 4: indexed images, valid PNGs sized from aspect ratio and resolution", async () => {
    const { json } = await submit(SOUL2, {
      prompt: "Editorial portrait in soft daylight",
      aspect_ratio: "9:16",
      resolution: "720p",
      batch_size: 4,
    })
    const done = await waitFor(json.request_id)
    assert.equal(done.status, "completed")
    assert.equal(done.video, undefined)
    assert.deepEqual(
      done.images.map((image) => image.index),
      [0, 1, 2, 3]
    )
    assert.equal(new Set(done.images.map((image) => image.url)).size, 4)
    for (const image of [done.images[0], done.images[3]]) {
      const res = await call("GET", image.url, { auth: false })
      assert.equal(res.status, 200)
      assert.equal(res.headers.get("content-type"), "image/png")
      assert.deepEqual(parsePng(res.bytes), {
        width: 720,
        height: 1280,
        depth: 8,
        color: 2,
      })
    }
    const head = await call("HEAD", done.images[1].url, { auth: false })
    assert.equal(head.status, 200)
    assert.equal(head.bytes.length, 0)
  })

  test("non-batched image endpoints return one image without index", async () => {
    const { json } = await submit("z-image/turbo", {
      prompt: "lake",
      aspect_ratio: "16:9",
      resolution: "1k",
    })
    const done = await waitFor(json.request_id)
    assert.equal(done.images.length, 1)
    assert.deepEqual(Object.keys(done.images[0]), ["url"])
    const png = parsePng(
      (await call("GET", done.images[0].url, { auth: false })).bytes
    )
    assert.deepEqual([png.width, png.height], [1024, 576])
  })

  test("Ads Studio batches carry index and errors[]; [mock:partial] fails the last slot", async () => {
    const full = await submit("higgsfield/ads-studio/v1.0", {
      prompt: "Sneaker ad",
      batch_size: 3,
    })
    const done = await waitFor(full.json.request_id)
    assert.deepEqual(
      done.images.map((image) => image.index),
      [0, 1, 2]
    )
    assert.deepEqual(done.errors, [])
    const partial = await submit("higgsfield/ads-studio/v1.0", {
      prompt: "Sneaker ad [mock:partial]",
      batch_size: 3,
    })
    const some = await waitFor(partial.json.request_id)
    assert.deepEqual(
      some.images.map((image) => image.index),
      [0, 1]
    )
    assert.deepEqual(some.errors, [{ index: 2, error: "Generation failed" }])
  })

  test("[mock:fail] and [mock:nsfw] (case-insensitive) end without media", async () => {
    const failed = await submit(SOUL2, { prompt: "boom [MOCK:FAIL]" })
    const f = await waitFor(failed.json.request_id)
    assert.equal(f.status, "failed")
    assert.equal(f.error, "Generation failed")
    assert.equal(f.images, undefined)
    assert.ok(f.expires_at)
    const nsfw = await submit(SEEDANCE, { prompt: "[mock:nsfw] nope" })
    const n = await waitFor(nsfw.json.request_id)
    assert.equal(n.status, "nsfw")
    assert.equal(n.error, null)
    assert.equal(n.video, undefined)
  })

  test("[mock:hang] stays in_progress: cancel 400, delete 409", async () => {
    const { json } = await submit(SOUL2, { prompt: "[mock:hang]" })
    await waitFor(json.request_id, (s) => s.status === "in_progress")
    await new Promise((resolve) =>
      setTimeout(resolve, mock.config.runningMs * 3)
    )
    assert.equal(
      (await call("GET", `/requests/${json.request_id}/status`)).json.status,
      "in_progress"
    )
    assert.equal(
      (await call("POST", `/requests/${json.request_id}/cancel`)).status,
      400
    )
    assert.equal(
      (await call("DELETE", `/requests/${json.request_id}`)).status,
      409
    )
  })

  test("[mock:expire] outputs expire: expires_at passes and media 404s", async () => {
    const { json } = await submit(SOUL2, { prompt: "[mock:expire]" })
    const done = await waitFor(json.request_id)
    assert.equal(
      (await call("GET", done.images[0].url, { auth: false })).status,
      200
    )
    await new Promise((resolve) =>
      setTimeout(resolve, Date.parse(done.expires_at) - Date.now() + 20)
    )
    assert.equal(
      (await call("GET", done.images[0].url, { auth: false })).status,
      404
    )
    assert.equal(
      (await call("GET", `/requests/${json.request_id}/status`)).json.status,
      "completed"
    )
  })
})

describe("idempotency", () => {
  test("same key + same fingerprint replays the request_id without a new job", async () => {
    const key = "idem-replay-1"
    const query = hook("https://example.com/hook?gid=1")
    const first = await submit(
      SOUL2,
      { prompt: "lake [mock:no-webhook]", batch_size: 1, seed: 7 },
      { query, headers: { "idempotency-key": key } }
    )
    assert.equal(first.status, 200)
    const count = mock.requests.size
    // Object field order does not matter.
    const again = await submit(
      SOUL2,
      { seed: 7, batch_size: 1, prompt: "lake [mock:no-webhook]" },
      { query, headers: { "idempotency-key": key } }
    )
    assert.equal(again.status, 200)
    assert.equal(again.json.request_id, first.json.request_id)
    assert.equal(mock.requests.size, count)
    // The debug view shows the received body and key (for request checks).
    const debug = (await call("GET", `/__mock/requests/${first.json.request_id}`))
      .json
    assert.deepEqual(debug.body, {
      prompt: "lake [mock:no-webhook]",
      batch_size: 1,
      seed: 7,
    })
    assert.equal(debug.idempotency_key, key)
    await waitFor(first.json.request_id)
    const late = await submit(
      SOUL2,
      { prompt: "lake [mock:no-webhook]", batch_size: 1, seed: 7 },
      { query, headers: { "idempotency-key": key } }
    )
    assert.equal(late.json.request_id, first.json.request_id)
    assert.equal(
      late.json.status,
      "queued",
      "a replay receipt says queued even when finished"
    )
  })

  test("same key + different body, webhook, Hf-Expires-After or endpoint is a 422", async () => {
    const key = "idem-mismatch-1"
    const headers = { "idempotency-key": key }
    assert.equal(
      (await submit(SOUL2, { prompt: "a" }, { headers })).status,
      200
    )
    const mismatch = {
      detail:
        "Idempotency-Key was already used with different request parameters",
    }
    for (const res of [
      await submit(SOUL2, { prompt: "b" }, { headers }),
      // An explicit null is a different fingerprint than an omitted field.
      await submit(
        SOUL2,
        { prompt: "a", custom_reference_id: null },
        { headers }
      ),
      await submit(
        SOUL2,
        { prompt: "a" },
        { headers, query: hook("https://example.com/x") }
      ),
      await submit(
        SOUL2,
        { prompt: "a" },
        { headers: { ...headers, "hf-expires-after": "3600" } }
      ),
      await submit("higgsfield-ai/soul/standard", { prompt: "a" }, { headers }),
    ]) {
      assert.equal(res.status, 422)
      assert.deepEqual(res.json, mismatch)
    }
  })

  test("a rejected request does not consume the key; malformed keys are refused", async () => {
    const headers = { "idempotency-key": "idem-unconsumed-1" }
    assert.equal((await submit(SOUL2, { prompt: 1 }, { headers })).status, 422)
    assert.equal(
      (await submit(SOUL2, { prompt: "ok" }, { headers, auth: false })).status,
      401
    )
    const ok = await submit(SOUL2, { prompt: "ok" }, { headers })
    assert.equal(ok.status, 200)
    assert.equal(
      (await submit(SOUL2, { prompt: "ok" }, { headers })).json.request_id,
      ok.json.request_id
    )
    const bad = await submit(
      SOUL2,
      { prompt: "ok" },
      { headers: { "idempotency-key": "has space" } }
    )
    assert.equal(bad.status, 422)
    assert.deepEqual(bad.json.detail[0].loc, ["header", "idempotency-key"])
  })

  test("[mock:lost-response]: 500 after acceptance, the retry with the same key replays it", async () => {
    const headers = { "idempotency-key": "idem-lost-1" }
    const count = mock.requests.size
    const lost = await submit(
      SOUL2,
      { prompt: "[mock:lost-response]" },
      { headers }
    )
    assert.equal(lost.status, 500)
    assert.equal(mock.requests.size, count + 1)
    const retry = await submit(
      SOUL2,
      { prompt: "[mock:lost-response]" },
      { headers }
    )
    assert.equal(retry.status, 200)
    assert.equal(mock.requests.size, count + 1)
    assert.equal(
      (await submit(SOUL2, { prompt: "[mock:lost-response]" }, { headers }))
        .json.request_id,
      retry.json.request_id
    )
  })
})

describe("cancel and delete", () => {
  test("cancel is 202 with an empty body while queued, 400 afterwards; delete is idempotent", async () => {
    const { json } = await submit(SEEDANCE, { prompt: "[mock:slow] wait" })
    assert.deepEqual(
      (await call("GET", new URL(json.status_url).pathname)).json,
      {
        status: "queued",
        request_id: json.request_id,
        status_url: json.status_url,
        cancel_url: json.cancel_url,
      }
    )
    assert.equal(
      (await call("DELETE", `/requests/${json.request_id}`)).status,
      409
    )
    const canceled = await call("POST", new URL(json.cancel_url).pathname)
    assert.equal(canceled.status, 202)
    assert.equal(canceled.text, "")
    const status = (await call("GET", `/requests/${json.request_id}/status`))
      .json
    assert.equal(status.status, "canceled")
    assert.ok(status.expires_at)
    assert.equal(
      (await call("POST", `/requests/${json.request_id}/cancel`)).status,
      400
    )
    for (let i = 0; i < 2; i++) {
      const deleted = await call("DELETE", `/requests/${json.request_id}`)
      assert.equal(deleted.status, 200)
      assert.deepEqual(deleted.json, {
        request_id: json.request_id,
        status: "deleted",
      })
    }
  })

  test("cancel once processing started is 400 (in_progress and completed)", async () => {
    const { json } = await submit(SEEDANCE, { prompt: "go" })
    await waitFor(json.request_id, (s) => s.status !== "queued")
    const res = await call("POST", `/requests/${json.request_id}/cancel`)
    assert.equal(res.status, 400)
    assert.equal(typeof res.json.detail, "string")
    await waitFor(json.request_id)
    assert.equal(
      (await call("POST", `/requests/${json.request_id}/cancel`)).status,
      400
    )
  })

  test("deleting a completed request removes its media; the status keeps the request", async () => {
    const { json } = await submit(SOUL2, { prompt: "delete me" })
    const done = await waitFor(json.request_id)
    assert.equal(
      (await call("GET", done.images[0].url, { auth: false })).status,
      200
    )
    assert.equal(
      (await call("DELETE", `/requests/${json.request_id}`)).status,
      200
    )
    assert.equal(
      (await call("GET", done.images[0].url, { auth: false })).status,
      404
    )
    const status = (await call("GET", `/requests/${json.request_id}/status`))
      .json
    assert.equal(status.status, "completed")
    assert.equal(status.images, undefined)
    const debug = (await call("GET", `/__mock/requests/${json.request_id}`))
      .json
    assert.equal(debug.deleted, true)
    assert.equal(debug.body, null)
  })

  test("unknown ids are 404, malformed ids 422", async () => {
    const id = "00000000-0000-4000-8000-000000000000"
    assert.equal((await call("GET", `/requests/${id}/status`)).status, 404)
    assert.equal((await call("POST", `/requests/${id}/cancel`)).status, 404)
    assert.equal((await call("DELETE", `/requests/${id}`)).status, 404)
    assert.equal((await call("GET", "/requests/not-a-uuid/status")).status, 422)
  })
})

describe("webhooks", () => {
  test("completed image: one signed delivery with the documented envelope", async () => {
    const sink = await receiver()
    try {
      const { json } = await submit(
        SOUL2,
        { prompt: "signed" },
        { query: hook(sink.url) }
      )
      await waitFor(json.request_id)
      await mock.idle()
      assert.equal(sink.deliveries.length, 1)
      const [delivery] = sink.deliveries
      assert.equal(delivery.url, "/api/webhooks/higgsfield?gid=g1&t=token")
      assert.equal(delivery.headers["content-type"], "application/json")
      assert.match(delivery.headers["webhook-id"], /^msg_[0-9a-f]{32}$/)
      assert.match(delivery.headers["webhook-timestamp"], /^\d+$/)
      assert.match(
        delivery.headers["webhook-signature"],
        /^v1,[A-Za-z0-9+/]+=*$/
      )
      assert.ok(
        verifySignature(DEFAULT_WEBHOOK_SECRET, delivery.headers, delivery.raw)
      )
      assert.ok(
        !verifySignature(
          "whsec_" + Buffer.from("wrong").toString("base64"),
          delivery.headers,
          delivery.raw
        )
      )
      assert.ok(
        !verifySignature(
          DEFAULT_WEBHOOK_SECRET,
          delivery.headers,
          delivery.raw + " "
        )
      )
      const body = JSON.parse(delivery.raw)
      assert.deepEqual(Object.keys(body), [
        "request_id",
        "status",
        "error",
        "expires_at",
        "payload",
      ])
      assert.equal(body.request_id, json.request_id)
      assert.equal(body.status, "completed")
      assert.equal(body.error, null)
      assert.match(body.expires_at, /^\d{4}-\d\d-\d\dT/)
      assert.equal(body.payload.images.length, 1)
      assert.equal(body.payload.images[0].content_type, "image/png")
      assert.equal(body.payload.images[0].index, 0)
      parsePng(
        (await call("GET", body.payload.images[0].url, { auth: false })).bytes
      )
      if (Webhook) {
        const event = new Webhook(DEFAULT_WEBHOOK_SECRET).verify(
          delivery.raw,
          delivery.headers
        )
        assert.equal(event.request_id, json.request_id)
      }
    } finally {
      await sink.close()
    }
  })

  test("video payload, failed and nsfw envelopes; no webhook for canceled or [mock:no-webhook]", async () => {
    const sink = await receiver()
    try {
      const ids = {}
      for (const [name, endpoint, prompt] of [
        ["video", SEEDANCE, "clip"],
        ["failed", SEEDANCE, "[mock:fail]"],
        ["nsfw", SOUL2, "[mock:nsfw]"],
        ["silent", SOUL2, "[mock:no-webhook]"],
        ["canceled", SOUL2, "[mock:slow]"],
      ])
        ids[name] = (
          await submit(endpoint, { prompt }, { query: hook(sink.url) })
        ).json.request_id
      assert.equal(
        (await call("POST", `/requests/${ids.canceled}/cancel`)).status,
        202
      )
      for (const name of ["video", "failed", "nsfw", "silent"])
        await waitFor(ids[name])
      await mock.idle()
      const byId = Object.fromEntries(
        sink.deliveries.map((d) => [JSON.parse(d.raw).request_id, d])
      )
      assert.equal(sink.deliveries.length, 3)
      assert.equal(byId[ids.silent], undefined)
      assert.equal(byId[ids.canceled], undefined)
      for (const delivery of sink.deliveries)
        assert.ok(
          verifySignature(
            DEFAULT_WEBHOOK_SECRET,
            delivery.headers,
            delivery.raw
          )
        )
      const video = JSON.parse(byId[ids.video].raw)
      assert.equal(video.payload.video.content_type, "video/mp4")
      assert.ok(
        (
          await call("GET", video.payload.video.url, { auth: false })
        ).bytes.equals(SAMPLE_MP4)
      )
      const failed = JSON.parse(byId[ids.failed].raw)
      assert.deepEqual(
        [failed.status, failed.error, failed.payload],
        ["failed", "Generation failed", null]
      )
      const nsfw = JSON.parse(byId[ids.nsfw].raw)
      assert.deepEqual(
        [nsfw.status, nsfw.error, nsfw.payload],
        ["nsfw", null, null]
      )
    } finally {
      await sink.close()
    }
  })

  test("[mock:dup-webhook] delivers the same event twice (same webhook-id)", async () => {
    const sink = await receiver()
    try {
      const { json } = await submit(
        SOUL2,
        { prompt: "[mock:dup-webhook]" },
        { query: hook(sink.url) }
      )
      await waitFor(json.request_id)
      await mock.idle()
      assert.equal(sink.deliveries.length, 2)
      const [a, b] = sink.deliveries
      assert.equal(a.headers["webhook-id"], b.headers["webhook-id"])
      assert.equal(a.raw, b.raw)
      for (const d of [a, b])
        assert.ok(verifySignature(DEFAULT_WEBHOOK_SECRET, d.headers, d.raw))
    } finally {
      await sink.close()
    }
  })

  test("retries 5xx with the same webhook-id, never 4xx", async () => {
    const flaky = await receiver((n) => (n === 1 ? 503 : 204))
    const rejecting = await receiver(() => 400)
    try {
      const one = (
        await submit(SOUL2, { prompt: "retry" }, { query: hook(flaky.url) })
      ).json.request_id
      const two = (
        await submit(
          SOUL2,
          { prompt: "no retry" },
          { query: hook(rejecting.url) }
        )
      ).json.request_id
      await Promise.all([waitFor(one), waitFor(two)])
      await mock.idle()
      assert.equal(flaky.deliveries.length, 2)
      assert.equal(
        flaky.deliveries[0].headers["webhook-id"],
        flaky.deliveries[1].headers["webhook-id"]
      )
      assert.equal(rejecting.deliveries.length, 1)
      const debug = (await call("GET", `/__mock/requests/${one}`)).json
      assert.deepEqual(
        debug.webhook.deliveries.map((d) => d.status),
        [503, 204]
      )
    } finally {
      await flaky.close()
      await rejecting.close()
    }
  })

  test("unsigned mode and secret rotation", async () => {
    const rotated =
      "whsec_" +
      Buffer.from("a-second-mock-signing-key-32byte").toString("base64")
    const unsigned = createMockHiggsfield({
      port: 0,
      fast: true,
      log: false,
      webhookSecret: "none",
    })
    const rotating = createMockHiggsfield({
      port: 0,
      fast: true,
      log: false,
      webhookSecret: `${DEFAULT_WEBHOOK_SECRET},${rotated}`,
    })
    const sink = await receiver()
    try {
      for (const instance of [unsigned, rotating]) {
        const root = await instance.listen()
        const { json } = await submit(
          SOUL2,
          { prompt: "x" },
          { root, query: hook(sink.url) }
        )
        const deadline = Date.now() + 5000
        while (
          !TERMINAL.has(
            (await call("GET", `/requests/${json.request_id}/status`, { root }))
              .json.status
          )
        ) {
          if (Date.now() > deadline) throw new Error("timeout")
          await new Promise((resolve) => setTimeout(resolve, 10))
        }
        await instance.idle()
      }
      const [plain, both] = sink.deliveries
      assert.equal(plain.headers["webhook-signature"], undefined)
      assert.match(plain.headers["webhook-id"], /^msg_/)
      assert.equal(both.headers["webhook-signature"].split(" ").length, 2)
      assert.ok(verifySignature(DEFAULT_WEBHOOK_SECRET, both.headers, both.raw))
      assert.ok(verifySignature(rotated, both.headers, both.raw))
    } finally {
      await Promise.all([unsigned.close(), rotating.close(), sink.close()])
    }
  })
})

describe("uploads", () => {
  test("ticket shape, exact upload headers, no credentials, round trip", async () => {
    const png = placeholderPng(64, 48, "upload")
    const ticket = await call("POST", "/files/generate-upload-url", {
      body: { content_type: "image/png" },
    })
    assert.equal(ticket.status, 200)
    const { upload_url, public_url, content_type, upload_headers } = ticket.json
    assert.equal(content_type, "image/png")
    assert.deepEqual(upload_headers, {
      "Content-Type": "image/png",
      "x-amz-tagging": "retention=temporary",
    })
    assert.ok(
      upload_url.startsWith(`${base}/`) && public_url.startsWith(`${base}/`)
    )
    assert.ok(public_url.endsWith(".png"))
    assert.equal((await call("GET", public_url, { auth: false })).status, 404)

    const put = (headers, url = upload_url) =>
      call("PUT", url, { auth: false, raw: true, body: png, headers })
    assert.equal((await put({ "content-type": "image/png" })).status, 403)
    assert.equal(
      (await put({ ...upload_headers, "content-type": "image/jpeg" })).status,
      403
    )
    assert.equal((await put({ ...upload_headers, ...AUTH })).status, 400)
    assert.equal(
      (
        await put(
          upload_headers,
          upload_url.replace(/Signature=\w+/, "Signature=bad")
        )
      ).status,
      403
    )
    const ok = await put(upload_headers)
    assert.equal(ok.status, 200)
    assert.match(ok.headers.get("etag"), /^"[0-9a-f]{32}"$/)

    const got = await call("GET", public_url, { auth: false })
    assert.equal(got.status, 200)
    assert.equal(got.headers.get("content-type"), "image/png")
    assert.ok(got.bytes.equals(png))

    // The public URL works as model input.
    const i2v = await submit("bytedance/seedance-2.5/image-to-video", {
      prompt: "move",
      image_url: public_url,
    })
    assert.equal(i2v.status, 200)
  })

  test("WAV and MP4 fixtures round-trip; other types are refused", async () => {
    for (const [type, bytes] of [
      ["audio/wav", SAMPLE_WAV],
      ["audio/x-wav", SAMPLE_WAV],
      ["video/mp4", SAMPLE_MP4],
    ]) {
      const { json } = await call("POST", "/files/generate-upload-url", {
        body: { content_type: type },
      })
      const put = await call("PUT", json.upload_url, {
        auth: false,
        raw: true,
        body: bytes,
        headers: json.upload_headers,
      })
      assert.equal(put.status, 200, type)
      const got = await call("GET", json.public_url, { auth: false })
      assert.equal(got.headers.get("content-type"), type)
      assert.ok(got.bytes.equals(bytes), type)
    }
    assert.equal(SAMPLE_WAV.toString("latin1", 0, 4), "RIFF")
    assert.equal(SAMPLE_WAV.toString("latin1", 8, 12), "WAVE")
    for (const body of [
      { content_type: "audio/mpeg" },
      { content_type: "video/webm" },
      {},
    ]) {
      const res = await call("POST", "/files/generate-upload-url", { body })
      assert.equal(res.status, 422, JSON.stringify(body))
      assert.deepEqual(res.json.detail[0].loc, ["body", "content_type"])
    }
    assert.equal(
      (
        await call("POST", "/files/generate-upload-url", {
          body: { content_type: "image/png" },
          auth: false,
        })
      ).status,
      401
    )
  })
})

describe("estimate", () => {
  test('returns {"usd": "<decimal string>"} without creating a request', async () => {
    const count = mock.requests.size
    const small = await call("POST", `/estimate/${SEEDANCE}`, {
      body: { prompt: "x", duration: 5, resolution: "480p" },
    })
    const large = await call("POST", `/estimate/${SEEDANCE}`, {
      body: { prompt: "x", duration: 10, resolution: "1080p" },
    })
    for (const res of [small, large]) {
      assert.equal(res.status, 200)
      assert.deepEqual(Object.keys(res.json), ["usd"])
      assert.match(res.json.usd, /^\d+\.\d+$/)
    }
    assert.equal(small.json.usd, "0.72") // 0.144 $/s at 480p x 5 s (console price list)
    assert.ok(Number(large.json.usd) > Number(small.json.usd))
    const one = await call("POST", `/estimate/${SOUL2}`, {
      body: { prompt: "x" },
    })
    const four = await call("POST", `/estimate/${SOUL2}`, {
      body: { prompt: "x", batch_size: 4 },
    })
    assert.ok(Math.abs(Number(four.json.usd) - 4 * Number(one.json.usd)) < 1e-9)
    assert.equal(
      (await call("POST", `/estimate/${SEEDANCE}`, { body: { prompt: 5 } }))
        .status,
      422
    )
    assert.equal(mock.requests.size, count)
  })
})

describe("failure injection", () => {
  test("X-Mock-Fail: 429 | 500 | 503 on submit", async () => {
    const count = mock.requests.size
    const full = await submit(
      SOUL2,
      { prompt: "x" },
      { headers: { "x-mock-fail": "429" } }
    )
    assert.equal(full.status, 429)
    assert.equal(full.headers.get("retry-after"), "1")
    assert.deepEqual(full.json, {
      detail: {
        code: "account_queue_full",
        message: "Too many queued generations for this account",
        retryable: true,
        limit: 40,
        retry_after_seconds: 1,
      },
    })
    const crash = await submit(
      SOUL2,
      { prompt: "x" },
      { headers: { "x-mock-fail": "500" } }
    )
    assert.equal(crash.status, 500)
    const busy = await submit(
      SOUL2,
      { prompt: "x" },
      { headers: { "x-mock-fail": "503" } }
    )
    assert.equal(busy.status, 503)
    assert.equal(busy.json.detail.code, "admission_control_unavailable")
    assert.equal(busy.json.detail.retryable, true)
    assert.equal(mock.requests.size, count)
  })

  test("[mock:429] / [mock:503] fail the first attempt only; the same key then succeeds", async () => {
    for (const code of ["429", "503", "500"]) {
      const headers = { "idempotency-key": `idem-inject-${code}` }
      const first = await submit(
        SOUL2,
        { prompt: `[mock:${code}]` },
        { headers }
      )
      assert.equal(first.status, Number(code))
      const second = await submit(
        SOUL2,
        { prompt: `[mock:${code}]` },
        { headers }
      )
      assert.equal(second.status, 200, code)
    }
  })
})

describe("lookups", () => {
  test("Soul styles (v1 and v2) are bare arrays of {id, name, description, preview_url}", async () => {
    for (const path of [
      "/v1/text2image/soul-styles",
      "/v1/text2image/soul-styles/v2",
    ]) {
      const res = await call("GET", path)
      assert.equal(res.status, 200)
      assert.ok(Array.isArray(res.json) && res.json.length > 0)
      for (const style of res.json) {
        assert.deepEqual(Object.keys(style), [
          "id",
          "name",
          "description",
          "preview_url",
        ])
        assert.match(style.id, UUID)
      }
    }
    const v2 = (await call("GET", "/v1/text2image/soul-styles/v2")).json
    // The schema's default style_id is listed.
    assert.ok(
      v2.some((style) => style.id === "3db34ab5-3439-4317-9e03-08dc30852e69")
    )
    const preview = await call("GET", v2[0].preview_url, { auth: false })
    assert.deepEqual(parsePng(preview.bytes), {
      width: 256,
      height: 256,
      depth: 8,
      color: 2,
    })
    assert.equal(
      (await call("GET", "/v1/text2image/soul-styles", { auth: false })).status,
      401
    )
  })

  test("Marketing Studio presets page by cursor", async () => {
    const seen = []
    let cursor = 0
    for (let page = 0; page < 10 && cursor !== null; page++) {
      const res = await call(
        "GET",
        `/marketing-studio/image/presets?size=3&cursor=${cursor}`
      )
      assert.equal(res.status, 200)
      assert.equal(res.json.total, 7)
      for (const item of res.json.items) {
        assert.deepEqual(Object.keys(item), [
          "id",
          "type",
          "name",
          "cover_image",
          "metadata",
          "format_slugs",
        ])
        seen.push(item.id)
      }
      cursor = res.json.cursor
    }
    assert.equal(cursor, null)
    assert.equal(new Set(seen).size, 7)
    const search = await call(
      "GET",
      "/marketing-studio/image/presets?search=studio"
    )
    assert.ok(search.json.items.length >= 1 && search.json.items.length < 7)
    assert.equal(
      (await call("GET", "/marketing-studio/image/presets?size=0")).status,
      422
    )
    assert.equal(
      (await call("GET", "/marketing-studio/image/presets?cursor=-1")).status,
      422
    )
  })

  test("Genjutsu restyle presets are {model, items}", async () => {
    const res = await call(
      "GET",
      "/models/higgsfield/genjutsu/restyle/v1.0/presets"
    )
    assert.equal(res.json.model, "higgsfield/genjutsu/restyle/v1.0")
    assert.ok(
      res.json.items.some(
        (item) => item.id === "c2143317-f28d-4c3c-a0b8-39bd547e08a7"
      )
    )
    for (const item of res.json.items)
      assert.deepEqual(Object.keys(item), ["id", "name", "preview_url"])
  })
})

describe("CLI", () => {
  const script = fileURLToPath(
    new URL("scripts/mock-higgsfield/server.mjs", ROOT)
  )

  test("refuses NODE_ENV=production", async () => {
    const child = spawn(process.execPath, [script, "--port", "0"], {
      env: { ...process.env, NODE_ENV: "production" },
      stdio: ["ignore", "ignore", "pipe"],
    })
    let stderr = ""
    child.stderr.on("data", (chunk) => (stderr += chunk))
    const code = await new Promise((resolve) => child.on("exit", resolve))
    assert.equal(code, 1)
    assert.match(stderr, /production/)
  })

  test("starts on loopback, prints the app settings and answers", async () => {
    const child = spawn(
      process.execPath,
      [script, "--port", "0", "--fast", "--quiet"],
      {
        env: { ...process.env, NODE_ENV: "development" },
        stdio: ["ignore", "pipe", "pipe"],
      }
    )
    try {
      let stdout = ""
      const url = await new Promise((resolve, reject) => {
        const timer = setTimeout(
          () => reject(new Error(`no banner: ${stdout}`)),
          10_000
        )
        child.stdout.on("data", (chunk) => {
          stdout += chunk
          const match = /HF_API_BASE_URL=(\S+)/.exec(stdout)
          if (match && stdout.includes("--help")) {
            clearTimeout(timer)
            resolve(match[1])
          }
        })
        child.on("exit", (code) => reject(new Error(`exited ${code}`)))
      })
      assert.match(url, /^http:\/\/127\.0\.0\.1:\d+$/)
      assert.ok(stdout.includes("HF_CREDENTIALS=mock_id:mock_secret"))
      assert.ok(
        stdout.includes(`HF_WEBHOOK_SIGNING_SECRET=${DEFAULT_WEBHOOK_SECRET}`)
      )
      const health = await fetch(`${url}/__mock/health`)
      assert.equal(health.status, 200)
      const styles = await fetch(`${url}/v1/text2image/soul-styles/v2`, {
        headers: AUTH,
      })
      assert.equal(styles.status, 200)
    } finally {
      child.kill()
    }
  })
})
