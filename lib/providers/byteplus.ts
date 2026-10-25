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
 * BytePlus ModelArk, ByteDance's international API (decision 13.33;
 * docs/provider-model-schemas.json, retrieved 2026-10-25):
 *
 *   POST {BYTEPLUS_API_BASE_URL}/images/generations
 *   Authorization: Bearer {BYTEPLUS_API_KEY}
 *
 * Seedream answers synchronously; we ask for `response_format: "b64_json"`,
 * so the images come back as base64 in `data[].b64_json` with their
 * `output_format` (jpeg by default), and no 24-hour download URL is ever
 * kept. References are our storage URLs in the stored `image` list and go
 * out as the documented `data:image/<format>;base64,…` strings.
 *
 * Refusals (error codes page): HTTP 400 with `error.code`
 * InputTextSensitiveContentDetected, InputImageSensitiveContentDetected,
 * OutputImageSensitiveContentDetected (and their `.PolicyViolation`,
 * `.PrivacyInformation`, `.DeepFake` variants) or SensitiveContentDetected.
 * Every one becomes our `nsfw`; the pricing page says moderated images are
 * not billed.
 */

const PATH = /^byteplus\/((?:dola-)?seedream-[a-z0-9-]+)\/images\/generations$/
const REFUSAL = /SensitiveContentDetected(\.|$)/
const OUTPUT_TYPES: Readonly<Record<string, string>> = {
  png: "image/png",
  jpeg: "image/jpeg",
}
/** The documented reference formats, as data URL subtypes (lowercase). */
const INPUT_TYPES: ReadonlySet<string> = new Set([
  "image/jpeg",
  "image/png",
  "image/webp",
  "image/bmp",
  "image/tiff",
  "image/gif",
  "image/heic",
  "image/heif",
])

export type BytePlusOptions = {
  baseUrl: string
  apiKey: string
  fetch?: typeof fetch
  sleep?: (ms: number) => Promise<void>
}

export function createBytePlusProvider(options: BytePlusOptions): Provider {
  const base = options.baseUrl.replace(/\/+$/, "")
  return {
    id: "byteplus",
    async submit(
      path: string,
      body: string,
      call: ProviderCallOptions
    ): Promise<ProviderSubmission> {
      const model = PATH.exec(path)?.[1]
      if (!model) throw new Error(`Not a BytePlus images path: ${path}`)
      const request = asRecord(JSON.parse(body))
      if (request.model !== model)
        throw new Error("The body's model differs from its path.")
      const prepared = await inlineBytePlusImages(request, call.readInput)
      try {
        const response = await providerFetch({
          provider: "byteplus",
          method: "POST",
          url: `${base}/images/generations`,
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${options.apiKey}`,
          },
          body: JSON.stringify(prepared),
          timeoutMs: 150_000,
          ...(call.deadlineMs ? { deadlineMs: call.deadlineMs } : {}),
          errorOf: bytePlusError,
          ...(options.fetch ? { fetch: options.fetch } : {}),
          ...(options.sleep ? { sleep: options.sleep } : {}),
        })
        return {
          kind: "done",
          result: parseSeedreamResponse(parseJson(response.bytes)),
        }
      } catch (caught) {
        if (
          caught instanceof ProviderError &&
          caught.code &&
          REFUSAL.test(caught.code)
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

/** The stored `image` list (our URLs) → documented base64 data URLs. */
export async function inlineBytePlusImages(
  request: Record<string, unknown>,
  readInput: InputReader
): Promise<Record<string, unknown>> {
  const images = Array.isArray(request.image)
    ? request.image
    : typeof request.image === "string"
      ? [request.image]
      : null
  if (!images) return request
  const inlined = await Promise.all(
    images.map(async (url: unknown) => {
      if (typeof url !== "string" || url.startsWith("data:")) return url
      const media = await readInput(url)
      const type = media.contentType.toLowerCase()
      if (!INPUT_TYPES.has(type))
        throw new ProviderError({
          provider: "byteplus",
          kind: "input",
          detail:
            "This reference image type isn't supported. Use PNG, JPEG or WebP.",
        })
      return `data:${type};base64,${encodeBase64(media.bytes)}`
    })
  )
  return { ...request, image: inlined }
}

/** `{ error: { code, message } }`. */
function bytePlusError(payload: unknown): { code?: string; message?: string } {
  const error = asRecord(asRecord(payload).error)
  const code = text(error.code)
  const message = text(error.message)
  return { ...(code ? { code } : {}), ...(message ? { message } : {}) }
}

/**
 * The images response → our result: one image per `data[].b64_json`. A
 * top-level `error` with no image is a refusal when its code is a
 * moderation code, else a failure.
 */
export function parseSeedreamResponse(payload: unknown): ProviderResult {
  const data = asRecord(payload)
  const outputs: ProviderOutput[] = []
  const codes: string[] = []
  for (const item of Array.isArray(data.data) ? data.data : []) {
    const record = asRecord(item)
    const error = text(asRecord(record.error).code)
    if (error) codes.push(error)
    const bytes = decodeBase64(record.b64_json)
    if (!bytes) continue
    const format = text(record.output_format)?.toLowerCase()
    outputs.push({
      kind: "image",
      contentType: (format && OUTPUT_TYPES[format]) || "image/jpeg",
      bytes,
    })
  }
  const top = text(asRecord(data.error).code)
  if (top) codes.push(top)
  if (outputs.length === 0 && codes.some((code) => REFUSAL.test(code)))
    return {
      status: "nsfw",
      outputs: [],
      error: null,
      code: codes.find((code) => REFUSAL.test(code))!,
    }
  if (outputs.length === 0 && codes.length)
    return { status: "failed", outputs: [], error: null, code: codes[0]! }
  return { status: "completed", outputs, error: null }
}
