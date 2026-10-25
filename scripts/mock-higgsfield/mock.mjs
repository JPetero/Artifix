/**
 * A local mock of the Higgsfield REST API (dev/test tooling only, never part
 * of the app). It follows docs/higgsfield-api.md: `Authorization: Key id:secret`,
 * schema-validated submits for every endpointId in the two schema files,
 * the /requests lifecycle (status, cancel, delete), Idempotency-Key replays,
 * Hf-Expires-After, signed Standard Webhooks deliveries, presigned uploads,
 * /estimate and the helper lookup lists. Outputs are served by the mock
 * itself under /media. See README.md "Mock Higgsfield API (local dev)".
 *
 *   const mock = createMockHiggsfield({ port: 0, fast: true, log: false })
 *   await mock.listen()   // mock.url === "http://127.0.0.1:<port>"
 *   ...
 *   await mock.close()
 */
import {
  createHash,
  randomBytes,
  randomUUID,
  timingSafeEqual,
} from "node:crypto"
import { readFileSync } from "node:fs"
import { createServer } from "node:http"
import { lookupRoutes } from "./lookups.mjs"
import { outputSize, parseAspect, placeholderPng } from "./png.mjs"
import { estimateUsd, loadPriceList } from "./pricing.mjs"
import { effective, loadEndpoints, validateBody } from "./schemas.mjs"
import {
  DEFAULT_WEBHOOK_SECRET,
  deliver,
  newWebhookId,
  redactUrl,
  secretKey,
  sleep,
} from "./webhooks.mjs"

export { DEFAULT_WEBHOOK_SECRET }
export const DEFAULT_CREDENTIALS = "mock_id:mock_secret"
export const DEFAULT_PORT = 4010
export const LOOPBACK_HOSTS = new Set([
  "127.0.0.1",
  "localhost",
  "::1",
  "[::1]",
])

/** Prompt triggers, written as `[mock:<name>]` anywhere in the prompt (in order). */
export const TRIGGERS = new Map([
  ["fail", 'finish as failed with error "Generation failed"'],
  ["nsfw", "finish as nsfw (no media, error null)"],
  [
    "slow",
    "stay queued for the slow delay (default 20 s) so cancel can be tested",
  ],
  ["hang", "go in_progress and never finish (reconciler timeout tests)"],
  ["dup-webhook", "deliver the terminal webhook twice (same webhook-id)"],
  ["no-webhook", "never deliver a webhook"],
  [
    "partial",
    "batched endpoints: the last slot fails and is listed in errors[]",
  ],
  [
    "expire",
    "outputs expire a few seconds after finishing (expires_at, media 404)",
  ],
  [
    "429",
    "first submit attempt answers 429 account_queue_full, a retry succeeds",
  ],
  [
    "500",
    "first submit attempt answers 500 (nothing created), a retry succeeds",
  ],
  [
    "503",
    "first submit attempt answers 503 admission_control_unavailable, a retry succeeds",
  ],
  [
    "lost-response",
    "first attempt creates the request but answers 500; a retry with the same Idempotency-Key replays it",
  ],
])

const TIMINGS = {
  normal: {
    queuedMs: 1000,
    runningMs: 3000,
    slowMs: 20_000,
    expireMs: 5000,
    retryAfterSeconds: 2,
    webhookBackoffMs: [500, 2000, 5000, 10_000],
  },
  fast: {
    queuedMs: 30,
    runningMs: 60,
    slowMs: 2000,
    expireMs: 400,
    retryAfterSeconds: 1,
    webhookBackoffMs: [20, 50, 100, 200],
  },
}

/** https://docs.higgsfield.ai/docs/concepts/file-uploads ("Supported content types"). */
export const UPLOAD_TYPES = {
  "image/jpeg": "jpeg",
  "image/jpg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
  "image/gif": "gif",
  "audio/wav": "wav",
  "audio/x-wav": "wav",
  "video/mp4": "mp4",
}

const FIXTURES = new URL("../../tests/fixtures/mock-media/", import.meta.url)
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const IDEMPOTENCY_KEY = /^[\x21-\x7e]{1,255}$/
const IDEMPOTENCY_MISMATCH =
  "Idempotency-Key was already used with different request parameters"
const TERMINAL = new Set(["completed", "failed", "nsfw", "canceled"])
const MAX_JSON_BYTES = 2 * 1024 * 1024
const MEDIA_CACHE_BYTES = 128 * 1024 * 1024
const UPLOAD_TTL_MS = 60 * 60 * 1000

/** Normalizes options (see server.mjs for the CLI/env names). */
export function resolveConfig(options = {}) {
  const timings = { ...(options.fast ? TIMINGS.fast : TIMINGS.normal) }
  for (const key of Object.keys(timings))
    if (options[key] !== undefined) timings[key] = options[key]
  const host = options.host ?? "127.0.0.1"
  if (!LOOPBACK_HOSTS.has(host))
    throw new Error(
      `the mock only binds loopback hosts (127.0.0.1, localhost, ::1), not "${host}"`
    )
  const credentials = [options.credentials ?? DEFAULT_CREDENTIALS]
    .flat()
    .flatMap((value) => String(value).split(","))
    .map((value) => value.trim())
    .filter(Boolean)
  if (
    !credentials.length ||
    credentials.some((pair) => !/^[^:\s]+:\S+$/.test(pair))
  )
    throw new Error(
      "credentials must look like key_id:key_secret (comma-separated for several)"
    )
  const secretOption = options.webhookSecret || DEFAULT_WEBHOOK_SECRET
  const secrets =
    secretOption === "none"
      ? []
      : [secretOption]
          .flat()
          .flatMap((value) => String(value).split(/[\s,]+/))
          .filter(Boolean)
  const keys = secrets.map(secretKey)
  return {
    host,
    port: options.port ?? DEFAULT_PORT,
    publicUrl: options.publicUrl?.replace(/\/+$/, ""),
    credentials,
    secrets,
    keys,
    accountRetentionSeconds: options.accountRetentionSeconds ?? 7 * 24 * 3600,
    maxUploadBytes: options.maxUploadBytes ?? 512 * 1024 * 1024,
    log:
      options.log === false
        ? () => {}
        : (options.log ?? ((line) => console.log(line))),
    ...timings,
  }
}

function canonical(value) {
  if (Array.isArray(value)) return value.map(canonical)
  if (value && typeof value === "object")
    return Object.fromEntries(
      Object.keys(value)
        .sort()
        .map((key) => [key, canonical(value[key])])
    )
  return value
}

function safeEqual(a, b) {
  const left = Buffer.from(a)
  const right = Buffer.from(b)
  return left.length === right.length && timingSafeEqual(left, right)
}

function collectStrings(value, out = []) {
  if (typeof value === "string") out.push(value)
  else if (Array.isArray(value))
    value.forEach((item) => collectStrings(item, out))
  else if (value && typeof value === "object")
    Object.values(value).forEach((item) => collectStrings(item, out))
  return out
}

/** `[mock:x]` triggers from the prompt (or every string when there is no prompt field). */
export function triggersOf(body) {
  const text =
    body && typeof body.prompt === "string"
      ? body.prompt
      : collectStrings(body).join("\n")
  const found = new Set()
  for (const match of text.matchAll(/\[mock:([a-z0-9-]+)\]/gi))
    found.add(match[1].toLowerCase())
  return found
}

function json(res, status, body, headers = {}) {
  const text = JSON.stringify(body)
  res.writeHead(status, {
    "content-type": "application/json",
    "content-length": Buffer.byteLength(text),
    ...headers,
  })
  res.end(text)
}

function empty(res, status, headers = {}) {
  res.writeHead(status, { "content-length": 0, ...headers })
  res.end()
}

function s3Error(res, status, code, message) {
  const text = `<?xml version="1.0" encoding="UTF-8"?>\n<Error><Code>${code}</Code><Message>${message}</Message></Error>`
  res.writeHead(status, {
    "content-type": "application/xml",
    "content-length": Buffer.byteLength(text),
    "access-control-allow-origin": "*",
  })
  res.end(text)
}

function readBody(req, limit) {
  return new Promise((resolve, reject) => {
    let chunks = []
    let size = 0
    req.on("data", (chunk) => {
      size += chunk.length
      // Past the limit the rest is drained and dropped, so a 413 can still be sent.
      if (size > limit) chunks = null
      else chunks?.push(chunk)
    })
    req.on("end", () =>
      chunks
        ? resolve(Buffer.concat(chunks))
        : reject(Object.assign(new Error("body too large"), { tooLarge: true }))
    )
    req.on("error", reject)
  })
}

const validationError = (loc, msg, input, type = "value_error") => ({
  detail: [{ type, loc, msg, input }],
})

/** Serves bytes with single-range support (browsers range-request video). */
function sendBytes(req, res, bytes, contentType, extra = {}) {
  const headers = {
    "content-type": contentType,
    "accept-ranges": "bytes",
    "access-control-allow-origin": "*",
    "cache-control": "no-store",
    ...extra,
  }
  const range = req.headers.range
  const match = range && /^bytes=(\d*)-(\d*)$/.exec(range.trim())
  if (range && match && (match[1] || match[2])) {
    let start
    let end
    if (match[1]) {
      start = Number(match[1])
      end = match[2]
        ? Math.min(Number(match[2]), bytes.length - 1)
        : bytes.length - 1
    } else {
      start = Math.max(0, bytes.length - Number(match[2]))
      end = bytes.length - 1
    }
    if (start > end || start >= bytes.length) {
      res.writeHead(416, {
        ...headers,
        "content-range": `bytes */${bytes.length}`,
        "content-length": 0,
      })
      return res.end()
    }
    const part = bytes.subarray(start, end + 1)
    res.writeHead(206, {
      ...headers,
      "content-range": `bytes ${start}-${end}/${bytes.length}`,
      "content-length": part.length,
    })
    return res.end(req.method === "HEAD" ? undefined : part)
  }
  res.writeHead(200, { ...headers, "content-length": bytes.length })
  res.end(req.method === "HEAD" ? undefined : bytes)
}

/** Creates (but does not start) a mock server. */
export function createMockHiggsfield(options = {}) {
  const config = resolveConfig(options)
  const endpoints = loadEndpoints()
  const prices = loadPriceList()
  const fixtures = {
    landscape: readFileSync(new URL("sample.mp4", FIXTURES)),
    portrait: readFileSync(new URL("sample-portrait.mp4", FIXTURES)),
    square: readFileSync(new URL("sample-square.mp4", FIXTURES)),
  }
  const requests = new Map()
  const idempotency = new Map()
  const failedOnce = new Set()
  const uploads = new Map()
  const mediaCache = new Map()
  let mediaCacheBytes = 0
  const timers = new Set()
  const deliveries = new Set()
  const shutdown = new AbortController()
  let baseUrl = config.publicUrl ?? ""
  let closed = false

  const lookups = lookupRoutes((id) => `${baseUrl}/media/previews/${id}.png`)
  const now = () => Date.now()
  const iso = (ms) => new Date(ms).toISOString()

  function later(ms, fn) {
    const timer = setTimeout(() => {
      timers.delete(timer)
      fn()
    }, ms)
    timers.add(timer)
    return timer
  }

  function schedule(job, ms, fn) {
    if (job.timer) {
      clearTimeout(job.timer)
      timers.delete(job.timer)
    }
    job.timer = later(ms, () => {
      job.timer = null
      fn()
    })
  }

  function authorized(req) {
    let pair
    const header = req.headers.authorization
    if (typeof header === "string") {
      const match = /^Key ([^\s:]+:\S+)$/.exec(header.trim())
      if (match) pair = match[1]
    } else if (req.headers["hf-api-key"] && req.headers["hf-secret"]) {
      // Legacy headers, still accepted (https://docs.higgsfield.ai/docs/authentication).
      pair = `${req.headers["hf-api-key"]}:${req.headers["hf-secret"]}`
    }
    return (
      Boolean(pair) &&
      config.credentials.some((accepted) => safeEqual(accepted, pair))
    )
  }

  // ---- requests -----------------------------------------------------------

  function urlsOf(job) {
    return {
      status_url: `${baseUrl}/requests/${job.id}/status`,
      cancel_url: `${baseUrl}/requests/${job.id}/cancel`,
    }
  }

  function receipt(job) {
    return {
      status: "queued",
      request_id: job.id,
      ...urlsOf(job),
      expires_after: job.expiresAfter,
    }
  }

  function createJob(
    endpoint,
    body,
    triggers,
    { webhookUrl, expiresAfter, idempotencyKey }
  ) {
    const job = {
      id: randomUUID(),
      endpoint,
      body,
      triggers,
      status: "queued",
      createdAt: now(),
      startedAt: null,
      finishedAt: null,
      expiresAfter,
      expiresAt: null,
      webhookUrl,
      idempotencyKey,
      error: null,
      outputs: null,
      errors: [],
      deleted: false,
      timer: null,
      webhook: null,
    }
    requests.set(job.id, job)
    schedule(job, triggers.has("slow") ? config.slowMs : config.queuedMs, () =>
      start(job)
    )
    return job
  }

  function start(job) {
    if (job.status !== "queued") return
    job.status = "in_progress"
    job.startedAt = now()
    if (job.triggers.has("hang")) return
    schedule(job, config.runningMs, () => finish(job))
  }

  function buildOutputs(job) {
    const { endpoint, body } = job
    const aspectRatio = effective(endpoint, body, "aspect_ratio")
    const resolution = effective(endpoint, body, "resolution")
    if (endpoint.kind === "video") {
      const [w, h] = parseAspect(aspectRatio) ?? [16, 9]
      return {
        video: { fixture: w > h ? "landscape" : w < h ? "portrait" : "square" },
      }
    }
    const batch = Number(effective(endpoint, body, "batch_size"))
    const count =
      endpoint.batched && Number.isInteger(batch) && batch > 0 ? batch : 1
    const size = outputSize({ aspectRatio, resolution, kind: "image" })
    const images = Array.from({ length: count }, (_, index) => ({
      index,
      ...size,
    }))
    if (job.triggers.has("partial") && count > 1) {
      const failed = images.pop()
      job.errors = [{ index: failed.index, error: "Generation failed" }]
    }
    return { images }
  }

  function finish(job) {
    if (job.status !== "in_progress") return
    const { triggers } = job
    job.finishedAt = now()
    const retentionMs = triggers.has("expire")
      ? config.expireMs
      : job.expiresAfter * 1000
    job.expiresAt = job.finishedAt + retentionMs
    if (triggers.has("fail")) {
      job.status = "failed"
      job.error = "Generation failed"
    } else if (triggers.has("nsfw")) {
      job.status = "nsfw"
    } else {
      job.status = "completed"
      job.outputs = buildOutputs(job)
    }
    if (job.webhookUrl && !triggers.has("no-webhook")) sendWebhook(job)
  }

  function mediaList(job, withType) {
    const out = {}
    if (!job.outputs || job.deleted) return out
    if (job.outputs.images) {
      out.images = job.outputs.images.map((image) => ({
        ...(job.endpoint.batched ? { index: image.index } : {}),
        url: `${baseUrl}/media/${job.id}/${image.index}.png`,
        ...(withType ? { content_type: "image/png" } : {}),
      }))
      if (job.endpoint.reportsErrors || job.errors.length)
        out.errors = job.errors
    }
    if (job.outputs.video)
      out.video = {
        url: `${baseUrl}/media/${job.id}/video.mp4`,
        ...(withType ? { content_type: "video/mp4" } : {}),
      }
    return out
  }

  /** GET /requests/{id}/status body (media at the top level). */
  function statusBody(job) {
    const body = { status: job.status, request_id: job.id, ...urlsOf(job) }
    if (job.status === "failed") body.error = job.error
    if (job.status === "nsfw") body.error = null
    if (job.finishedAt) body.expires_at = iso(job.expiresAt)
    if (job.status === "completed") Object.assign(body, mediaList(job, false))
    return body
  }

  /** The documented webhook envelope (media nested under payload). */
  function envelope(job) {
    const media = job.status === "completed" ? mediaList(job, true) : null
    return {
      request_id: job.id,
      status: job.status,
      error: job.status === "failed" ? job.error : null,
      expires_at: iso(job.expiresAt),
      payload: media,
    }
  }

  function sendWebhook(job) {
    const id = newWebhookId()
    const rawBody = JSON.stringify(envelope(job))
    job.webhook = { id, deliveries: [] }
    const times = job.triggers.has("dup-webhook") ? 2 : 1
    const run = async () => {
      for (let round = 1; round <= times; round++) {
        if (round > 1) await sleep(config.webhookBackoffMs[0], shutdown.signal)
        await deliver({
          url: job.webhookUrl,
          id,
          rawBody,
          keys: config.keys,
          backoffMs: config.webhookBackoffMs,
          signal: shutdown.signal,
          shouldStop: () => closed || job.deleted,
          onAttempt: (entry) => {
            job.webhook.deliveries.push({ round, ...entry })
            config.log(
              `[mock-hf] webhook ${job.id} ${job.status} -> ${redactUrl(job.webhookUrl)} ${entry.status ?? entry.error} (attempt ${entry.attempt}${times > 1 ? `, delivery ${round}/${times}` : ""})`
            )
          },
        })
      }
    }
    const promise = run().catch(() => {})
    deliveries.add(promise)
    promise.finally(() => deliveries.delete(promise))
  }

  function checkWebhookUrl(raw) {
    let url
    try {
      url = new URL(raw)
    } catch {
      return "Webhook URL is not a valid URL"
    }
    if (url.username || url.password)
      return "Webhook URL must not contain credentials"
    if (url.protocol === "https:") return null
    // Local development only: plain http to loopback receivers.
    if (url.protocol === "http:" && LOOPBACK_HOSTS.has(url.hostname))
      return null
    return "Webhook URL must use HTTPS and resolve only to public IP addresses"
  }

  function failure(res, code) {
    if (code === "429")
      return json(
        res,
        429,
        {
          detail: {
            code: "account_queue_full",
            message: "Too many queued generations for this account",
            retryable: true,
            limit: 40,
            retry_after_seconds: config.retryAfterSeconds,
          },
        },
        { "retry-after": String(config.retryAfterSeconds) }
      )
    if (code === "503")
      return json(res, 503, {
        detail: {
          code: "admission_control_unavailable",
          message: "Queue admission is temporarily unavailable",
          retryable: true,
        },
      })
    return json(res, 500, { detail: "Internal Server Error" })
  }

  async function parseJsonBody(req, res) {
    let raw
    try {
      raw = await readBody(req, MAX_JSON_BYTES)
    } catch (error) {
      if (error.tooLarge) json(res, 413, { detail: "Request body too large" })
      return { done: true }
    }
    if (!raw.length) return { body: undefined }
    try {
      return { body: JSON.parse(raw.toString("utf8")) }
    } catch (error) {
      json(res, 422, {
        detail: [
          {
            type: "json_invalid",
            loc: ["body", 0],
            msg: "JSON decode error",
            input: {},
            ctx: { error: error.message },
          },
        ],
      })
      return { done: true }
    }
  }

  async function submit(req, res, endpoint, url) {
    const parsed = await parseJsonBody(req, res)
    if (parsed.done) return
    const { body } = parsed
    const invalid = validateBody(endpoint, body)
    if (invalid) return json(res, 422, { detail: invalid })

    const expiresHeader = req.headers["hf-expires-after"]
    let expiresAfter = config.accountRetentionSeconds
    if (expiresHeader !== undefined) {
      const value = /^\d+$/.test(expiresHeader.trim())
        ? Number(expiresHeader.trim())
        : NaN
      if (!(value >= 3600 && value <= config.accountRetentionSeconds))
        return json(
          res,
          422,
          validationError(
            ["header", "hf-expires-after"],
            `Value error, Hf-Expires-After must be between 3600 and ${config.accountRetentionSeconds} seconds`,
            expiresHeader
          )
        )
      expiresAfter = value
    }

    const webhookUrl = url.searchParams.get("hf_webhook") ?? undefined
    if (webhookUrl !== undefined) {
      const problem = checkWebhookUrl(webhookUrl)
      if (problem)
        return json(
          res,
          422,
          validationError(
            ["query", "hf_webhook"],
            `Value error, ${problem}`,
            webhookUrl
          )
        )
    }

    const key = req.headers["idempotency-key"]
    if (key !== undefined && !IDEMPOTENCY_KEY.test(key))
      return json(
        res,
        422,
        validationError(
          ["header", "idempotency-key"],
          "Value error, Idempotency-Key must be 1-255 visible ASCII characters without whitespace",
          key
        )
      )

    const injected = req.headers["x-mock-fail"]
    if (injected !== undefined) {
      if (!["429", "500", "503"].includes(injected.trim()))
        return json(res, 400, { detail: "X-Mock-Fail must be 429, 500 or 503" })
      return failure(res, injected.trim())
    }

    const fingerprint = createHash("sha256")
      .update(
        JSON.stringify([
          endpoint.id,
          canonical(body),
          webhookUrl ?? null,
          expiresHeader?.trim() ?? null,
        ])
      )
      .digest("hex")
    const intent = `${endpoint.id}|${key ?? fingerprint}`
    const triggers = triggersOf(body)
    for (const code of ["429", "500", "503"])
      if (triggers.has(code) && !failedOnce.has(`${intent}|${code}`)) {
        failedOnce.add(`${intent}|${code}`)
        return failure(res, code)
      }

    if (key !== undefined) {
      const previous = idempotency.get(key)
      if (previous) {
        if (previous.fingerprint !== fingerprint)
          return json(res, 422, { detail: IDEMPOTENCY_MISMATCH })
        // A replay receipt says "queued" even when the request has finished (docs).
        return json(res, 200, receipt(requests.get(previous.requestId)), {
          "x-mock-idempotent-replay": "true",
        })
      }
    }

    const job = createJob(endpoint, body, triggers, {
      webhookUrl,
      expiresAfter,
      idempotencyKey: key,
    })
    if (key !== undefined)
      idempotency.set(key, { fingerprint, requestId: job.id })
    if (triggers.has("lost-response") && !failedOnce.has(`${intent}|lost`)) {
      failedOnce.add(`${intent}|lost`)
      return json(res, 500, { detail: "Internal Server Error" })
    }
    return json(res, 200, receipt(job))
  }

  async function estimate(req, res, endpoint) {
    const parsed = await parseJsonBody(req, res)
    if (parsed.done) return
    const invalid = validateBody(endpoint, parsed.body)
    if (invalid) return json(res, 422, { detail: invalid })
    return json(res, 200, { usd: estimateUsd(prices, endpoint, parsed.body) })
  }

  function findJob(res, id) {
    if (!UUID.test(id)) {
      json(
        res,
        422,
        validationError(
          ["path", "request_id"],
          "Input should be a valid UUID",
          id,
          "uuid_parsing"
        )
      )
      return undefined
    }
    const job = requests.get(id.toLowerCase())
    if (!job) json(res, 404, { detail: "Request not found" })
    return job
  }

  function cancel(res, job) {
    if (job.status !== "queued")
      return json(res, 400, {
        detail:
          job.status === "canceled"
            ? "Request is already canceled"
            : "Request has already started and can no longer be canceled",
      })
    if (job.timer) {
      clearTimeout(job.timer)
      timers.delete(job.timer)
      job.timer = null
    }
    job.status = "canceled"
    job.finishedAt = now()
    job.expiresAt = job.finishedAt + job.expiresAfter * 1000
    // No webhook for canceled requests (only completed, failed and nsfw are documented).
    return empty(res, 202)
  }

  function remove(res, job) {
    if (!TERMINAL.has(job.status))
      return json(res, 409, {
        detail: "Request is still queued or in progress",
      })
    if (!job.deleted) {
      job.deleted = true
      job.body = null
      job.webhookUrl = null
      for (const key of [...mediaCache.keys()])
        if (key.startsWith(`${job.id}/`)) {
          mediaCacheBytes -= mediaCache.get(key).length
          mediaCache.delete(key)
        }
    }
    return json(res, 200, { request_id: job.id, status: "deleted" })
  }

  function debugView(job) {
    return {
      request_id: job.id,
      endpoint: job.endpoint.id,
      status: job.status,
      triggers: [...job.triggers],
      created_at: iso(job.createdAt),
      started_at: job.startedAt ? iso(job.startedAt) : null,
      finished_at: job.finishedAt ? iso(job.finishedAt) : null,
      expires_at: job.expiresAt ? iso(job.expiresAt) : null,
      deleted: job.deleted,
      idempotency_key: job.idempotencyKey ?? null,
      // The JSON body the submit carried (null once the request is deleted).
      body: job.body ?? null,
      webhook: job.webhook
        ? { webhook_id: job.webhook.id, deliveries: job.webhook.deliveries }
        : null,
    }
  }

  // ---- uploads -------------------------------------------------------------

  async function createUpload(req, res) {
    const parsed = await parseJsonBody(req, res)
    if (parsed.done) return
    const body = parsed.body
    if (!body || typeof body !== "object" || Array.isArray(body))
      return json(
        res,
        422,
        validationError(
          ["body"],
          "Input should be a valid dictionary",
          body ?? null,
          "dict_type"
        )
      )
    const type = body.content_type
    if (type === undefined)
      return json(
        res,
        422,
        validationError(
          ["body", "content_type"],
          "Field required",
          body,
          "missing"
        )
      )
    if (!Object.hasOwn(UPLOAD_TYPES, type)) {
      const list = Object.keys(UPLOAD_TYPES).map((t) => `'${t}'`)
      return json(
        res,
        422,
        validationError(
          ["body", "content_type"],
          `Input should be ${list.slice(0, -1).join(", ")} or ${list.at(-1)}`,
          type,
          "enum"
        )
      )
    }
    const id = randomUUID()
    const token = randomBytes(16).toString("hex")
    const upload = {
      id,
      token,
      contentType: type,
      expiresAt: now() + UPLOAD_TTL_MS,
      headers: { "Content-Type": type, "x-amz-tagging": "retention=temporary" },
      bytes: null,
    }
    uploads.set(id, upload)
    return json(res, 200, {
      public_url: `${baseUrl}/cdn/input/${id}.${UPLOAD_TYPES[type]}`,
      upload_url: `${baseUrl}/storage/upload/${id}?X-Amz-Expires=3600&X-Amz-Signature=${token}`,
      content_type: type,
      upload_headers: upload.headers,
    })
  }

  async function putUpload(req, res, id, url) {
    const upload = uploads.get(id)
    if (req.headers.authorization || req.headers["hf-api-key"])
      return s3Error(
        res,
        400,
        "InvalidArgument",
        "Do not send API credentials to the presigned upload URL"
      )
    if (
      !upload ||
      !safeEqual(url.searchParams.get("X-Amz-Signature") ?? "", upload.token)
    )
      return s3Error(
        res,
        403,
        "SignatureDoesNotMatch",
        "The request signature does not match"
      )
    if (now() > upload.expiresAt)
      return s3Error(res, 403, "AccessDenied", "Request has expired")
    for (const [name, value] of Object.entries(upload.headers))
      if (req.headers[name.toLowerCase()] !== value)
        return s3Error(
          res,
          403,
          "SignatureDoesNotMatch",
          `Header ${name} must be sent exactly as returned in upload_headers`
        )
    let bytes
    try {
      bytes = await readBody(req, config.maxUploadBytes)
    } catch (error) {
      if (error.tooLarge)
        s3Error(
          res,
          413,
          "EntityTooLarge",
          "Your proposed upload exceeds the maximum allowed size"
        )
      return
    }
    upload.bytes = bytes
    return empty(res, 200, {
      etag: `"${createHash("md5").update(bytes).digest("hex")}"`,
      "access-control-allow-origin": "*",
      "access-control-expose-headers": "ETag",
    })
  }

  // ---- media ---------------------------------------------------------------

  function cachedPng(key, width, height) {
    let bytes = mediaCache.get(key)
    if (!bytes) {
      bytes = placeholderPng(width, height, key)
      mediaCache.set(key, bytes)
      mediaCacheBytes += bytes.length
      for (const [oldKey, oldBytes] of mediaCache) {
        if (mediaCacheBytes <= MEDIA_CACHE_BYTES) break
        mediaCache.delete(oldKey)
        mediaCacheBytes -= oldBytes.length
      }
    }
    return bytes
  }

  function serveMedia(req, res, segments) {
    const notFound = () => json(res, 404, { detail: "Not Found" })
    if (segments[0] === "previews" && segments.length === 2) {
      const id = segments[1].replace(/\.png$/, "")
      if (!UUID.test(id) || !segments[1].endsWith(".png")) return notFound()
      return sendBytes(
        req,
        res,
        cachedPng(`previews/${id}`, 256, 256),
        "image/png"
      )
    }
    if (segments.length !== 2) return notFound()
    const [id, file] = segments
    const job = requests.get(id)
    if (
      !job ||
      job.deleted ||
      job.status !== "completed" ||
      now() > job.expiresAt
    )
      return notFound()
    if (file === "video.mp4" && job.outputs.video)
      return sendBytes(
        req,
        res,
        fixtures[job.outputs.video.fixture],
        "video/mp4"
      )
    const match = /^(\d+)\.png$/.exec(file)
    const image =
      match &&
      job.outputs.images?.find((item) => item.index === Number(match[1]))
    if (!image) return notFound()
    return sendBytes(
      req,
      res,
      cachedPng(`${job.id}/${image.index}`, image.width, image.height),
      "image/png"
    )
  }

  function serveFile(req, res, name) {
    const id = name.replace(/\.[a-z0-9]+$/, "")
    const upload = uploads.get(id)
    if (!upload?.bytes || name !== `${id}.${UPLOAD_TYPES[upload.contentType]}`)
      return s3Error(res, 404, "NoSuchKey", "The specified key does not exist.")
    return sendBytes(req, res, upload.bytes, upload.contentType)
  }

  function preflight(req, res) {
    return empty(res, 204, {
      "access-control-allow-origin": "*",
      "access-control-allow-methods": "GET, HEAD, PUT",
      "access-control-allow-headers":
        req.headers["access-control-request-headers"] ?? "content-type",
      "access-control-max-age": "600",
    })
  }

  // ---- routing -------------------------------------------------------------

  async function route(req, res) {
    const url = new URL(req.url, "http://mock.invalid")
    const path = url.pathname
    const method = req.method

    if (path === "/__mock/health" && method === "GET")
      return json(res, 200, {
        ok: true,
        service: "mock-higgsfield",
        requests: requests.size,
      })

    // Public storage/CDN-like paths: no API credentials.
    const isStorage = /^\/(media|storage\/upload|cdn\/input)\//.test(path)
    if (isStorage && method === "OPTIONS") return preflight(req, res)
    if (path.startsWith("/media/")) {
      if (method !== "GET" && method !== "HEAD")
        return json(res, 405, { detail: "Method Not Allowed" })
      return serveMedia(req, res, path.slice("/media/".length).split("/"))
    }
    if (path.startsWith("/storage/upload/")) {
      if (method !== "PUT")
        return s3Error(
          res,
          405,
          "MethodNotAllowed",
          "Use PUT with the presigned URL"
        )
      return putUpload(req, res, path.slice("/storage/upload/".length), url)
    }
    if (path.startsWith("/cdn/input/")) {
      if (method !== "GET" && method !== "HEAD")
        return s3Error(res, 405, "MethodNotAllowed", "Use GET")
      return serveFile(req, res, path.slice("/cdn/input/".length))
    }

    if (!authorized(req))
      return json(res, 401, { detail: "Invalid credentials" })

    let match
    if ((match = /^\/requests\/([^/]+)\/status$/.exec(path))) {
      if (method !== "GET")
        return json(res, 405, { detail: "Method Not Allowed" })
      const job = findJob(res, match[1])
      return job && json(res, 200, statusBody(job))
    }
    if ((match = /^\/requests\/([^/]+)\/cancel$/.exec(path))) {
      if (method !== "POST")
        return json(res, 405, { detail: "Method Not Allowed" })
      const job = findJob(res, match[1])
      return job && cancel(res, job)
    }
    if ((match = /^\/requests\/([^/]+)$/.exec(path))) {
      if (method !== "DELETE")
        return json(res, 405, { detail: "Method Not Allowed" })
      const job = findJob(res, match[1])
      return job && remove(res, job)
    }
    if (
      (match = /^\/__mock\/requests\/([^/]+)$/.exec(path)) &&
      method === "GET"
    ) {
      const job = findJob(res, match[1])
      return job && json(res, 200, debugView(job))
    }
    if (
      path === "/files/generate-upload-url" ||
      path === "/files/generate-upload-url/"
    ) {
      if (method !== "POST")
        return json(res, 405, { detail: "Method Not Allowed" })
      return createUpload(req, res)
    }
    if (Object.hasOwn(lookups, path)) {
      if (method !== "GET")
        return json(res, 405, { detail: "Method Not Allowed" })
      const { status, body } = lookups[path](url.searchParams)
      return json(res, status, body)
    }
    if (path.startsWith("/estimate/")) {
      const endpoint = endpoints.get(path.slice("/estimate/".length))
      if (!endpoint) return json(res, 404, { detail: "Model not found" })
      if (method !== "POST")
        return json(res, 405, { detail: "Method Not Allowed" })
      return estimate(req, res, endpoint)
    }
    const endpoint = endpoints.get(path.slice(1))
    if (endpoint) {
      if (method !== "POST")
        return json(res, 405, { detail: "Method Not Allowed" })
      return submit(req, res, endpoint, url)
    }
    return json(res, 404, { detail: "Not Found" })
  }

  const server = createServer((req, res) => {
    const started = now()
    res.setHeader("x-correlation-id", randomUUID())
    res.on("finish", () => {
      // Path only: query strings can hold webhook tokens or upload signatures.
      const path = (req.url ?? "").split("?")[0]
      config.log(
        `[mock-hf] ${req.method} ${path} ${res.statusCode} ${now() - started}ms`
      )
    })
    route(req, res).catch((error) => {
      config.log(`[mock-hf] internal error: ${error?.message ?? error}`)
      if (!res.headersSent) json(res, 500, { detail: "Internal Server Error" })
      else res.destroy()
    })
  })

  return {
    config,
    endpoints,
    requests,
    server,
    get url() {
      return baseUrl
    },
    /** Starts listening; resolves with the base URL. */
    listen() {
      return new Promise((resolve, reject) => {
        server.once("error", reject)
        server.listen(config.port, config.host.replace(/^\[|\]$/g, ""), () => {
          server.off("error", reject)
          const { port } = server.address()
          const host =
            config.host.includes(":") || config.host === "[::1]"
              ? "[::1]"
              : config.host
          if (!config.publicUrl) baseUrl = `http://${host}:${port}`
          resolve(baseUrl)
        })
      })
    },
    /** Resolves once every pending webhook delivery has finished. */
    async idle() {
      while (deliveries.size) await Promise.allSettled([...deliveries])
    },
    /** Stops timers and deliveries, then closes the server. */
    async close() {
      closed = true
      shutdown.abort()
      for (const timer of timers) clearTimeout(timer)
      timers.clear()
      await Promise.allSettled([...deliveries])
      server.closeAllConnections()
      await new Promise((resolve) => server.close(() => resolve()))
    },
  }
}
