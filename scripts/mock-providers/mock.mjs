/**
 * Mock direct providers (decision 13.33) for local development and tests:
 * the Gemini Interactions API, OpenAI's Images API, ElevenLabs' speech,
 * sound effect, music and voice endpoints and BytePlus ModelArk's Seedream
 * image generation, on one loopback port. Dev/test
 * tooling only: binds loopback only, and server.mjs refuses
 * NODE_ENV=production.
 *
 *   const mock = createMockProviders({ port: 0 })
 *   await mock.listen()   // mock.url === "http://127.0.0.1:<port>"
 *   mock.requests          // every call, base64 payloads shortened
 *   await mock.close()
 *
 * Request and response shapes follow docs/provider-model-schemas.json; the
 * media is fixture media (a placeholder PNG, tests/fixtures/mock-media
 * sample.wav for audio). Point the app at it with
 * GOOGLE_API_BASE_URL=<url>, OPENAI_API_BASE_URL=<url>/v1,
 * ELEVENLABS_API_BASE_URL=<url> and BYTEPLUS_API_BASE_URL=<url>/api/v3, and
 * the keys below.
 */
import { readFileSync } from "node:fs"
import { createServer } from "node:http"

import { outputSize, placeholderPng } from "../mock-higgsfield/png.mjs"

export const DEFAULT_PORT = 4020
export const DEFAULT_KEYS = {
  google: "mock-google-key",
  openai: "mock-openai-key",
  elevenlabs: "mock-elevenlabs-key",
  byteplus: "mock-byteplus-key",
}
export const LOOPBACK_HOSTS = new Set(["127.0.0.1", "localhost", "::1", "[::1]"])

/** Prompt triggers, written as `[mock:<name>]` anywhere in the text. */
export const TRIGGERS = new Map([
  ["nsfw", "the provider's documented refusal (Gemini 400 safety, OpenAI moderation_blocked, ElevenLabs Music bad_prompt, BytePlus OutputImageSensitiveContentDetected)"],
  ["fail", "a 500 internal error"],
  ["busy", "a 429 rate limit (Retry-After: 1)"],
  ["invalid", "a 400 validation error naming a parameter"],
  ["slow", "answer after 4 s"],
  ["overuse", "OpenAI: report token usage far above any reserve"],
])

const GOOGLE_MODELS = new Set(["gemini-nano-banana-2.1", "gemini-3-pro-image"])
const OPENAI_MODELS = new Set(["gpt-image-2", "gpt-image-2.5-flare", "gpt-image-2.5-sunburst"])
// The image generation guide's output-token calculator (decision 13.36).
const OPENAI_PATCHES = {
  "gpt-image-2": { low: 16, medium: 48, high: 96 },
  "gpt-image-2.5": { low: 16, medium: 24, high: 48, xhigh: 64, max: 96 },
}
function openAiOutputTokens(model, width, height, quality) {
  const patches = OPENAI_PATCHES[model.startsWith("gpt-image-2.5") ? "gpt-image-2.5" : "gpt-image-2"][quality] ?? 24
  const scaled = patches / (Math.max(width, height) / Math.min(width, height))
  const whole = Math.floor(scaled)
  const short = scaled - whole === 0.5 ? whole + (whole % 2) : Math.round(scaled)
  const grid = (width >= height ? patches : short) * (width >= height ? short : patches)
  return Math.ceil((grid * (2e6 + width * height)) / 4e6)
}
const SEEDREAM_MODELS = new Set(["dola-seedream-5-0-pro-260628", "dola-seedream-5-0-flash-260915"])
const SEEDREAM_SIZES = { "1K": 1024, "1.5K": 1536, "2K": 2048 }
const VOICES = [
  { voice_id: "mockVoiceAria01", name: "Aria", category: "premade", labels: { accent: "american", gender: "female", age: "young" } },
  { voice_id: "mockVoiceRoger02", name: "Roger", category: "premade", labels: { accent: "british", gender: "male", age: "middle_aged" } },
  { voice_id: "mockVoiceSage03", name: "Sage", category: "premade", labels: { gender: "neutral" } },
]
const SIZES = { "1K": 1024, "2K": 2048, "4K": 4096 }

export function createMockProviders(options = {}) {
  const host = options.host ?? "127.0.0.1"
  if (!LOOPBACK_HOSTS.has(host)) throw new Error(`refusing to bind ${host}: loopback only`)
  const keys = { ...DEFAULT_KEYS, ...(options.keys ?? {}) }
  const log = options.log ?? ((line) => console.log(line))
  const wav = readFileSync(new URL("../../tests/fixtures/mock-media/sample.wav", import.meta.url))
  const requests = []
  let seq = 0
  let url = ""

  const triggers = (text) => new Set([...String(text ?? "").toLowerCase().matchAll(/\[mock:([a-z-]+)\]/g)].map((m) => m[1]))
  const shorten = (value) =>
    JSON.parse(JSON.stringify(value ?? null, (_key, v) => (typeof v === "string" && v.length > 120 ? `${v.slice(0, 40)}…(${v.length})` : v)))

  function send(res, status, body, headers = {}) {
    if (Buffer.isBuffer(body)) {
      res.writeHead(status, { "Content-Length": body.length, ...headers })
      res.end(body)
      return
    }
    const text = JSON.stringify(body)
    res.writeHead(status, { "Content-Type": "application/json", "Content-Length": Buffer.byteLength(text), ...headers })
    res.end(text)
  }

  /** The shared triggers; returns true when it answered. */
  function common(res, found, errorBody) {
    if (found.has("fail")) return send(res, 500, errorBody(500, "internal_error", "Mock internal error.")), true
    if (found.has("busy")) return send(res, 429, errorBody(429, "rate_limit_exceeded", "Mock rate limit."), { "Retry-After": "1" }), true
    if (found.has("invalid")) return send(res, 400, errorBody(400, "invalid_parameters", "Mock validation error: a parameter is invalid.")), true
    return false
  }

  // --- Google: POST /v1beta/interactions --------------------------------------
  function google(req, res, body) {
    if (req.headers["x-goog-api-key"] !== keys.google)
      return send(res, 401, { error: { code: "unauthenticated", message: "API key not valid." } })
    const input = Array.isArray(body?.input) ? body.input : []
    const prompt = input.find((item) => item?.type === "text")?.text ?? ""
    if (!GOOGLE_MODELS.has(body?.model) || !prompt)
      return send(res, 400, { error: { code: "invalid_argument", message: "model and a text input are required." } })
    if (input.some((item) => item?.type === "image" && (typeof item.data !== "string" || !item.mime_type)))
      return send(res, 400, { error: { code: "invalid_argument", message: "image content needs data and mime_type." } })
    const found = triggers(prompt)
    const errorBody = (_status, code, message) => ({ error: { code, message } })
    if (found.has("nsfw"))
      return send(res, 400, { error: { code: "safety", message: "Request blocked due to safety violations (harmful content). Please modify your input and retry." } })
    if (common(res, found, errorBody)) return
    const format = body.response_format ?? {}
    if (format.image_size !== undefined && !SIZES[format.image_size])
      return send(res, 400, { error: { code: "invalid_argument", message: "image_size must be 1K, 2K or 4K." } })
    // A small placeholder in the requested aspect ratio.
    const { width, height } = outputSize({ aspectRatio: format.aspect_ratio ?? "1:1", resolution: "1k", kind: "image" })
    const png = placeholderPng(Math.round(width / 4), Math.round(height / 4), `${prompt}:${++seq}`)
    const at = new Date().toISOString()
    send(res, 200, {
      id: `mock-interaction-${seq}`,
      status: "completed",
      created: at,
      updated: at,
      model: body.model,
      object: "interaction",
      steps: [
        { type: "user_input", content: input.map((item) => (item.type === "image" ? { type: "image", mime_type: item.mime_type } : item)) },
        { type: "model_output", content: [{ type: "text", text: "Here is your image." }, { type: "image", mime_type: "image/png", data: png.toString("base64") }] },
      ],
      usage: { total_input_tokens: 12, total_output_tokens: 1120, total_tokens: 1132 },
    })
  }

  // --- OpenAI: POST /v1/images/generations | /v1/images/edits -----------------
  function openai(req, res, body, endpoint) {
    if (req.headers.authorization !== `Bearer ${keys.openai}`)
      return send(res, 401, { error: { code: "invalid_api_key", type: "invalid_request_error", message: "Incorrect API key provided.", param: null } })
    if (!OPENAI_MODELS.has(body?.model) || typeof body?.prompt !== "string" || !body.prompt)
      return send(res, 400, { error: { code: "invalid_value", type: "invalid_request_error", message: "model and prompt are required.", param: "prompt" } })
    if (endpoint === "edits" && (!Array.isArray(body.images) || !body.images.length || body.images.some((image) => !String(image?.image_url ?? "").startsWith("data:image/"))))
      return send(res, 400, { error: { code: "invalid_value", type: "invalid_request_error", message: "images[].image_url must be a URL or a base64 data URL.", param: "images" } })
    const found = triggers(body.prompt)
    const errorBody = (_status, code, message) => ({ error: { code, type: "invalid_request_error", message, param: null } })
    if (found.has("nsfw"))
      return send(res, 400, {
        error: {
          code: "moderation_blocked",
          type: "image_generation_user_error",
          message: "Your request was rejected by the safety system.",
          param: null,
          moderation_details: { moderation_stage: "input", categories: ["violence"] },
        },
      })
    if (common(res, found, errorBody)) return
    const [w, h] = String(body.size ?? "1024x1024").split("x").map(Number)
    const png = placeholderPng(Math.round((w || 1024) / 4), Math.round((h || 1024) / 4), `${body.prompt}:${++seq}`)
    send(res, 200, {
      created: Math.floor(Date.now() / 1000),
      background: "opaque",
      data: [{ b64_json: png.toString("base64") }],
      output_format: "png",
      quality: body.quality ?? "medium",
      size: body.size ?? "1024x1024",
      usage: openAiUsage(body, w || 1024, h || 1024, found),
    })
  }

  // Usage as the API reports it: text tokens about a quarter of the prompt's
  // characters, 1,500 tokens per input image, the calculator's output
  // tokens. `[mock:overuse]` reports far more than any reserve allows.
  function openAiUsage(body, width, height, found) {
    const images = Array.isArray(body.images) ? body.images.length : 0
    const text = Math.ceil(String(body.prompt).length / 4) + 8
    const image = images * 1500
    const output = openAiOutputTokens(String(body.model), width, height, body.quality ?? "medium") * (found.has("overuse") ? 40 : 1)
    return {
      input_tokens: text + image,
      input_tokens_details: { text_tokens: text, image_tokens: image },
      output_tokens: output,
      output_tokens_details: { image_tokens: output, text_tokens: 0 },
      total_tokens: text + image + output,
    }
  }

  // --- BytePlus ModelArk: POST /api/v3/images/generations ------------------
  function byteplus(req, res, body) {
    const fail = (status, code, message) => send(res, status, { error: { code, message, param: "", type: status === 401 ? "Unauthorized" : "BadRequest" } })
    if (req.headers.authorization !== `Bearer ${keys.byteplus}`) return fail(401, "AuthenticationError", "The API key is invalid.")
    if (!SEEDREAM_MODELS.has(body?.model) || typeof body?.prompt !== "string" || !body.prompt) return fail(400, "InvalidParameter", "model and prompt are required.")
    const images = body.image === undefined ? [] : [body.image].flat()
    if (images.length > 10 || images.some((image) => !String(image).startsWith("data:image/") || !String(image).includes(";base64,"))) return fail(400, "InvalidParameter", "image must be up to 10 data:image/<format>;base64 strings.")
    if (body.size !== undefined && !SEEDREAM_SIZES[body.size]) return fail(400, "InvalidParameter", "size is invalid.")
    const found = triggers(body.prompt)
    if (found.has("nsfw")) return fail(400, "OutputImageSensitiveContentDetected", "The request failed because the output image may contain sensitive information.")
    if (common(res, found, (_status, code, message) => ({ error: { code, message, param: "", type: "BadRequest" } }))) return
    const side = SEEDREAM_SIZES[body.size ?? "2K"]
    const png = placeholderPng(Math.round(side / 8), Math.round(side / 8), `${body.prompt}:${++seq}`)
    send(res, 200, {
      model: body.model,
      created: Math.floor(Date.now() / 1000),
      data: [body.response_format === "b64_json" ? { b64_json: png.toString("base64"), size: `${side}x${side}`, output_format: "png" } : { url: `${url}/mock-seedream/${seq}.png`, size: `${side}x${side}`, output_format: "png" }],
      usage: { generated_images: 1, input_images: images.length, output_tokens: Math.round((side * side) / 256), total_tokens: Math.round((side * side) / 256) },
    })
  }

  // --- ElevenLabs ---------------------------------------------------------------
  function elevenlabs(req, res, body, route, search) {
    if (req.headers["xi-api-key"] !== keys.elevenlabs)
      return send(res, 401, { detail: { type: "authentication_error", code: "invalid_api_key", message: "Invalid API key.", status: "invalid_api_key", request_id: `req${seq}` } })
    if (route.kind === "voices") {
      const size = Math.min(100, Math.max(1, Number(search.get("page_size") ?? 10)))
      return send(res, 200, { voices: VOICES.slice(0, size), has_more: false, total_count: VOICES.length, next_page_token: null })
    }
    const text = route.kind === "music" ? body?.prompt : body?.text
    const detail = (code, message, extra = {}) => ({ detail: { type: "validation_error", code, message, status: code, request_id: `req${++seq}`, ...extra } })
    if (typeof text !== "string" || !text.trim()) return send(res, 422, { detail: [{ loc: ["body", route.kind === "music" ? "prompt" : "text"], msg: "Field required", type: "missing" }] })
    if (route.kind === "tts" && !VOICES.some((voice) => voice.voice_id === route.voiceId))
      return send(res, 404, { detail: { type: "not_found", code: "voice_not_found", message: "A voice with this id was not found.", status: "voice_not_found", request_id: `req${++seq}` } })
    const found = triggers(text)
    const errorBody = (_status, code, message) => detail(code, message)
    if (route.kind === "music" && found.has("nsfw"))
      return send(res, 400, detail("bad_prompt", "The prompt contains copyrighted material.", { data: { prompt_suggestion: "An upbeat instrumental pop track with bright synths." } }))
    if (common(res, found, errorBody)) return
    send(res, 200, wav, { "Content-Type": "audio/wav", "request-id": `req${++seq}` })
  }

  function route(method, pathname) {
    if (method === "POST" && pathname === "/v1beta/interactions") return { provider: "google" }
    if (method === "POST" && pathname === "/v1/images/generations") return { provider: "openai", endpoint: "generations" }
    if (method === "POST" && pathname === "/v1/images/edits") return { provider: "openai", endpoint: "edits" }
    if (method === "POST" && pathname === "/api/v3/images/generations") return { provider: "byteplus" }
    let match
    if (method === "POST" && (match = pathname.match(/^\/v1\/text-to-speech\/([A-Za-z0-9]+)$/))) return { provider: "elevenlabs", kind: "tts", voiceId: match[1] }
    if (method === "POST" && pathname === "/v1/sound-generation") return { provider: "elevenlabs", kind: "sfx" }
    if (method === "POST" && pathname === "/v1/music") return { provider: "elevenlabs", kind: "music" }
    if (method === "GET" && pathname === "/v2/voices") return { provider: "elevenlabs", kind: "voices" }
    return null
  }

  const server = createServer((req, res) => {
    const chunks = []
    req.on("data", (chunk) => chunks.push(chunk))
    req.on("end", async () => {
      const target = new URL(req.url ?? "/", "http://mock")
      const found = route(req.method ?? "GET", target.pathname)
      if (!found) return send(res, 404, { error: { code: "not_found", message: "Unknown mock route." } })
      let body = null
      if (chunks.length) {
        try {
          body = JSON.parse(Buffer.concat(chunks).toString("utf8"))
        } catch {
          return send(res, 400, { error: { code: "invalid_argument", message: "Body must be JSON." } })
        }
      }
      requests.push({ provider: found.provider, method: req.method, path: target.pathname, query: Object.fromEntries(target.searchParams), body: shorten(body) })
      log(`[mock-providers] ${req.method} ${target.pathname}`)
      const text = JSON.stringify(body ?? "")
      if (/\[mock:slow\]/i.test(text)) await new Promise((done) => setTimeout(done, 4000))
      if (found.provider === "google") return google(req, res, body)
      if (found.provider === "openai") return openai(req, res, body, found.endpoint)
      if (found.provider === "byteplus") return byteplus(req, res, body)
      return elevenlabs(req, res, body, found, target.searchParams)
    })
  })

  return {
    requests,
    keys,
    get url() {
      return url
    },
    listen() {
      return new Promise((resolve, reject) => {
        server.once("error", reject)
        server.listen(options.port ?? DEFAULT_PORT, host.replace(/^\[|\]$/g, ""), () => {
          const address = server.address()
          const shown = host.includes(":") ? `[${host.replace(/^\[|\]$/g, "")}]` : host
          url = `http://${shown}:${address.port}`
          resolve(url)
        })
      })
    },
    close() {
      return new Promise((resolve) => server.close(() => resolve()))
    },
  }
}
