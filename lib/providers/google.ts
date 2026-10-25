import "server-only"

import {
  asRecord,
  decodeBase64,
  encodeBase64,
  parseJson,
  ProviderError,
  providerFetch,
  text,
} from "./http"
import type {
  InputReader,
  Provider,
  ProviderCallOptions,
  ProviderOutput,
  ProviderResult,
  ProviderSubmission,
} from "./types"

/**
 * Google, through the Gemini API's Interactions API (decision 13.33;
 * docs/provider-model-schemas.json, retrieved 2026-10-25):
 *
 *   POST {GOOGLE_API_BASE_URL}/v1beta/interactions, header x-goog-api-key
 *
 * Nano Banana image models answer synchronously (no `background`): the
 * Interaction's `model_output` steps carry the images as base64 `data` with
 * their `mime_type`. We send `store: false`, so Google keeps no copy for
 * later retrieval. Our references travel as `{ type: "image", uri }` in the
 * stored body and are inlined here as `data` + `mime_type`, so Google never
 * fetches our storage.
 *
 * Refusals (https://ai.google.dev/gemini-api/docs/safety-settings): a
 * blocked prompt or output answers HTTP 400 `{ error: { code, message } }`
 * with code `safety`, `jailbreak`, `prohibited_content` or `blocklist`; a
 * background interaction reports `status: "failed"` with the same codes in
 * `errors[]`. Both become our `nsfw` (free, refunded, "Blocked by content
 * filter"). We never retry or rephrase a refused prompt.
 */

const PATH = /^google\/(gemini-[a-z0-9.-]+)\/interactions$/
const REFUSAL_CODES: ReadonlySet<string> = new Set([
  "safety",
  "jailbreak",
  "prohibited_content",
  "blocklist",
])
/** The documented ImageContent mime types. */
const IMAGE_TYPES: ReadonlySet<string> = new Set([
  "image/png",
  "image/jpeg",
  "image/webp",
  "image/heic",
  "image/heif",
  "image/gif",
  "image/bmp",
  "image/tiff",
])

export type GoogleOptions = {
  baseUrl: string
  apiKey: string
  fetch?: typeof fetch
  sleep?: (ms: number) => Promise<void>
}

export function createGoogleProvider(options: GoogleOptions): Provider {
  const base = options.baseUrl.replace(/\/+$/, "")
  return {
    id: "google",
    async submit(
      path: string,
      body: string,
      call: ProviderCallOptions
    ): Promise<ProviderSubmission> {
      const model = PATH.exec(path)?.[1]
      if (!model) throw new Error(`Not a Google interactions path: ${path}`)
      const request = asRecord(JSON.parse(body))
      if (request.model !== model)
        throw new Error("The body's model differs from its path.")
      const prepared = await inlineGoogleInputs(request, call.readInput)
      try {
        const response = await providerFetch({
          provider: "google",
          method: "POST",
          url: `${base}/v1beta/interactions`,
          headers: {
            "Content-Type": "application/json",
            "x-goog-api-key": options.apiKey,
          },
          body: JSON.stringify(prepared),
          timeoutMs: 150_000,
          ...(call.deadlineMs ? { deadlineMs: call.deadlineMs } : {}),
          errorOf: googleError,
          ...(options.fetch ? { fetch: options.fetch } : {}),
          ...(options.sleep ? { sleep: options.sleep } : {}),
        })
        return {
          kind: "done",
          result: parseInteraction(parseJson(response.bytes)),
        }
      } catch (caught) {
        if (
          caught instanceof ProviderError &&
          caught.kind === "http" &&
          caught.status === 400 &&
          caught.code &&
          REFUSAL_CODES.has(caught.code)
        )
          return { kind: "done", result: refused(caught.code) }
        throw caught
      }
    },
  }
}

/**
 * The stored body with every `{ type: "image", uri }` item replaced by the
 * documented inline form `{ type: "image", mime_type, data }` (base64).
 */
export async function inlineGoogleInputs(
  request: Record<string, unknown>,
  readInput: InputReader
): Promise<Record<string, unknown>> {
  if (!Array.isArray(request.input)) return request
  const input = await Promise.all(
    request.input.map(async (item: unknown) => {
      const content = asRecord(item)
      if (content.type !== "image" || typeof content.uri !== "string")
        return item
      const media = await readInput(content.uri)
      if (!IMAGE_TYPES.has(media.contentType))
        throw new ProviderError({
          provider: "google",
          kind: "input",
          detail:
            "This reference image type isn't supported. Use PNG, JPEG or WebP.",
        })
      return {
        type: "image",
        mime_type: media.contentType,
        data: encodeBase64(media.bytes),
      }
    })
  )
  return { ...request, input }
}

/** `{ error: { code, message } }`; a code given as a URI keeps its last segment. */
function googleError(payload: unknown): { code?: string; message?: string } {
  const error = asRecord(asRecord(payload).error)
  const raw = text(error.code)
  const code = raw?.split(/[/#]/).filter(Boolean).pop()?.toLowerCase()
  const message = text(error.message)
  return { ...(code ? { code } : {}), ...(message ? { message } : {}) }
}

function refused(code: string): ProviderResult {
  return { status: "nsfw", outputs: [], error: null, code }
}

/** An Interaction resource → our result. */
export function parseInteraction(payload: unknown): ProviderResult {
  const data = asRecord(payload)
  const status = text(data.status)
  if (status === "failed") {
    const codes = (Array.isArray(data.errors) ? data.errors : [])
      .map((entry) => googleError({ error: entry }).code)
      .filter((code): code is string => Boolean(code))
    const refusal = codes.find((code) => REFUSAL_CODES.has(code))
    if (refusal) return refused(refusal)
    return {
      status: "failed",
      outputs: [],
      error: null,
      ...(codes[0] ? { code: codes[0] } : {}),
    }
  }
  if (status === "cancelled")
    return { status: "canceled", outputs: [], error: null }
  if (status !== "completed" && status !== "incomplete")
    // A synchronous call that did not finish: nothing can be polled
    // (`store: false`), so the run fails and is refunded.
    return {
      status: "failed",
      outputs: [],
      error: null,
      ...(status ? { code: status.slice(0, 40) } : {}),
    }
  const outputs: ProviderOutput[] = []
  for (const step of Array.isArray(data.steps) ? data.steps : []) {
    const record = asRecord(step)
    if (record.type !== "model_output") continue
    for (const block of Array.isArray(record.content) ? record.content : []) {
      const content = asRecord(block)
      if (content.type !== "image") continue
      const bytes = decodeBase64(content.data)
      const type = text(content.mime_type)?.toLowerCase()
      if (!bytes || !type || !IMAGE_TYPES.has(type)) continue
      outputs.push({ kind: "image", contentType: type, bytes })
    }
  }
  return { status: "completed", outputs, error: null }
}
