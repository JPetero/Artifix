import "server-only"

import { asRecord, parseJson, ProviderError, providerFetch, text } from "./http"
import type {
  Provider,
  ProviderCallOptions,
  ProviderResult,
  ProviderSubmission,
} from "./types"

/**
 * ElevenLabs (decision 13.33; https://api.elevenlabs.io/openapi.json and
 * docs/provider-model-schemas.json, retrieved 2026-10-25). Every call is
 * synchronous and answers the audio file itself:
 *
 *   POST /v1/text-to-speech/{voice_id}   text to speech (audio/mpeg)
 *   POST /v1/sound-generation            sound effects (audio/mpeg)
 *   POST /v1/music                       music (audio/* in output_format)
 *   GET  /v2/voices                      the voice list behind the picker
 *   header xi-api-key: {ELEVENLABS_API_KEY}
 *
 * The stored body is the documented JSON body plus the path and query
 * parameters the schema marks `x-in` (`voice_id`, `output_format`), which
 * move into the URL here.
 *
 * Refusals: the errors page documents no content-moderation code for
 * speech or sound effects, so their 4xx answers fail (refunded) with the
 * provider's message. Music refuses copyrighted material with a
 * `bad_prompt` (or `bad_composition_plan`) error in `detail.status` (music
 * quickstart), which becomes our `nsfw`.
 */

type Endpoint = {
  url: (params: Record<string, string>) => string
  pathParams: readonly string[]
  queryParams: readonly string[]
}

const VOICE_ID = /^[A-Za-z0-9]{1,64}$/

const ENDPOINTS: Readonly<Record<string, Endpoint>> = {
  "elevenlabs/text-to-speech": {
    url: (params) =>
      `/v1/text-to-speech/${encodeURIComponent(params.voice_id ?? "")}`,
    pathParams: ["voice_id"],
    queryParams: ["output_format"],
  },
  "elevenlabs/sound-generation": {
    url: () => "/v1/sound-generation",
    pathParams: [],
    queryParams: ["output_format"],
  },
  "elevenlabs/music": {
    url: () => "/v1/music",
    pathParams: [],
    queryParams: ["output_format"],
  },
}

const MUSIC_REFUSALS: ReadonlySet<string> = new Set([
  "bad_prompt",
  "bad_composition_plan",
])

export type ElevenLabsOptions = {
  baseUrl: string
  apiKey: string
  fetch?: typeof fetch
  sleep?: (ms: number) => Promise<void>
}

export function createElevenLabsProvider(options: ElevenLabsOptions): Provider {
  const base = options.baseUrl.replace(/\/+$/, "")
  return {
    id: "elevenlabs",
    async submit(
      path: string,
      body: string,
      call: ProviderCallOptions
    ): Promise<ProviderSubmission> {
      const endpoint = ENDPOINTS[path]
      if (!endpoint) throw new Error(`Not an ElevenLabs path: ${path}`)
      const { url, json } = splitRequest(endpoint, asRecord(JSON.parse(body)))
      try {
        const response = await providerFetch({
          provider: "elevenlabs",
          method: "POST",
          url: `${base}${url}`,
          headers: {
            "Content-Type": "application/json",
            Accept: "audio/*",
            "xi-api-key": options.apiKey,
          },
          body: JSON.stringify(json),
          timeoutMs: path === "elevenlabs/music" ? 240_000 : 120_000,
          ...(call.deadlineMs ? { deadlineMs: call.deadlineMs } : {}),
          errorOf: elevenLabsError,
          ...(options.fetch ? { fetch: options.fetch } : {}),
          ...(options.sleep ? { sleep: options.sleep } : {}),
        })
        if (
          !response.contentType.startsWith("audio/") ||
          !response.bytes.length
        )
          throw new ProviderError({
            provider: "elevenlabs",
            kind: "invalid_response",
            status: response.status,
          })
        const result: ProviderResult = {
          status: "completed",
          outputs: [
            {
              kind: "audio",
              contentType: response.contentType,
              bytes: response.bytes,
            },
          ],
          error: null,
        }
        return { kind: "done", result }
      } catch (caught) {
        if (
          path === "elevenlabs/music" &&
          caught instanceof ProviderError &&
          caught.code &&
          MUSIC_REFUSALS.has(caught.code)
        )
          return {
            kind: "done",
            result: {
              status: "nsfw",
              outputs: [],
              error: null,
              code: caught.code,
            },
          }
        throw caught
      }
    },
  }
}

/** The documented URL (path and query parameters) and the JSON body. */
export function splitRequest(
  endpoint: Endpoint,
  request: Record<string, unknown>
): { url: string; json: Record<string, unknown> } {
  const json: Record<string, unknown> = { ...request }
  const params: Record<string, string> = {}
  for (const name of endpoint.pathParams) {
    const value = json[name]
    delete json[name]
    if (typeof value !== "string" || !VOICE_ID.test(value))
      throw new ProviderError({
        provider: "elevenlabs",
        kind: "input",
        detail: "Choose a voice and try again.",
      })
    params[name] = value
  }
  const query = new URLSearchParams()
  for (const name of endpoint.queryParams) {
    const value = json[name]
    delete json[name]
    if (typeof value === "string" && value) query.set(name, value)
  }
  const search = query.toString()
  return { url: `${endpoint.url(params)}${search ? `?${search}` : ""}`, json }
}

/**
 * `{ detail: { type, code, message, status, request_id, param } }` (errors
 * page); music refusals name themselves in `detail.status`; a validation
 * list (422) keeps its first message.
 */
function elevenLabsError(payload: unknown): {
  code?: string
  message?: string
} {
  const detail = asRecord(payload).detail
  if (Array.isArray(detail)) {
    const first = asRecord(detail[0])
    const message = text(first.msg) ?? text(first.message)
    return message ? { message } : {}
  }
  const record = asRecord(detail)
  const status = text(record.status)
  const code =
    status && MUSIC_REFUSALS.has(status)
      ? status
      : (text(record.code) ?? status)
  const message = text(record.message) ?? text(detail)
  return { ...(code ? { code } : {}), ...(message ? { message } : {}) }
}

/** One voice of the picker. */
export type VoiceOption = { value: string; label: string }

/**
 * The account's voices for the picker: GET /v2/voices, 100 per page,
 * following `next_page_token` while `has_more`, at most `maxPages`.
 */
export async function listElevenLabsVoices(
  options: ElevenLabsOptions & { maxPages?: number }
): Promise<VoiceOption[]> {
  const base = options.baseUrl.replace(/\/+$/, "")
  const out: VoiceOption[] = []
  const seen = new Set<string>()
  let token: string | undefined
  for (let page = 0; page < (options.maxPages ?? 5); page++) {
    const query = new URLSearchParams({ page_size: "100" })
    if (token) query.set("next_page_token", token)
    const response = await providerFetch({
      provider: "elevenlabs",
      method: "GET",
      url: `${base}/v2/voices?${query}`,
      headers: { "xi-api-key": options.apiKey },
      timeoutMs: 10_000,
      deadlineMs: 20_000,
      errorOf: elevenLabsError,
      ...(options.fetch ? { fetch: options.fetch } : {}),
      ...(options.sleep ? { sleep: options.sleep } : {}),
    })
    const data = asRecord(parseJson(response.bytes))
    for (const item of Array.isArray(data.voices) ? data.voices : []) {
      const voice = asRecord(item)
      const id = text(voice.voice_id)
      const name = text(voice.name)
      if (!id || !name || !VOICE_ID.test(id) || seen.has(id)) continue
      seen.add(id)
      out.push({ value: id, label: voiceLabel(name, asRecord(voice.labels)) })
    }
    token = text(data.next_page_token)
    if (data.has_more !== true || !token) break
  }
  return out
}

/** "Rachel · American, female" from the documented `labels` map. */
function voiceLabel(name: string, labels: Record<string, unknown>): string {
  const traits = ["accent", "gender", "age"]
    .map((key) => text(labels[key]))
    .filter((value): value is string => Boolean(value))
    .map((value) => value.replace(/[_-]+/g, " "))
  const label = traits.length ? `${name} · ${traits.join(", ")}` : name
  return label.slice(0, 80)
}
