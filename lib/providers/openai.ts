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
import type { TokenUsage } from "@/lib/db/schemas"

import type {
  InputReader,
  Provider,
  ProviderCallOptions,
  ProviderOutput,
  ProviderResult,
  ProviderSubmission,
} from "./types"

/**
 * OpenAI's Images API (decision 13.33; docs/provider-model-schemas.json,
 * retrieved 2026-10-25):
 *
 *   POST {OPENAI_API_BASE_URL}/images/generations   (JSON)
 *   POST {OPENAI_API_BASE_URL}/images/edits         (JSON, `images[].image_url`)
 *   Authorization: Bearer {OPENAI_API_KEY}
 *
 * Synchronous: GPT image models always answer `data[].b64_json`, in the
 * requested `output_format` (png by default). An edit's references are our
 * storage URLs in the stored body and go out as base64 data URLs, which
 * `image_url` documents ("a fully qualified URL or base64-encoded data
 * URL"), so OpenAI never fetches our storage.
 *
 * Refusals (image generation guide): `error.code` `moderation_blocked`,
 * `error.type` `image_generation_user_error`. That is our `nsfw` (free,
 * refunded, "Blocked by content filter"); the guide asks not to retry such
 * a request unchanged, and we never do.
 */

const GPT_IMAGE_2_5 = ["gpt-image-2.5-flare", "gpt-image-2.5-sunburst"]

const PATHS: Readonly<
  Record<string, { models: readonly string[]; endpoint: string }>
> = {
  "openai/gpt-image-2/images/generations": {
    models: ["gpt-image-2"],
    endpoint: "/images/generations",
  },
  "openai/gpt-image-2/images/edits": {
    models: ["gpt-image-2"],
    endpoint: "/images/edits",
  },
  "openai/gpt-image-2.5/images/generations": {
    models: GPT_IMAGE_2_5,
    endpoint: "/images/generations",
  },
  "openai/gpt-image-2.5/images/edits": {
    models: GPT_IMAGE_2_5,
    endpoint: "/images/edits",
  },
}

const OUTPUT_TYPES: Readonly<Record<string, string>> = {
  png: "image/png",
  jpeg: "image/jpeg",
  webp: "image/webp",
}

export type OpenAiOptions = {
  baseUrl: string
  apiKey: string
  fetch?: typeof fetch
  sleep?: (ms: number) => Promise<void>
}

export function createOpenAiProvider(options: OpenAiOptions): Provider {
  const base = options.baseUrl.replace(/\/+$/, "")
  return {
    id: "openai",
    async submit(
      path: string,
      body: string,
      call: ProviderCallOptions
    ): Promise<ProviderSubmission> {
      const target = PATHS[path]
      if (!target) throw new Error(`Not an OpenAI images path: ${path}`)
      const request = asRecord(JSON.parse(body))
      if (!target.models.includes(String(request.model)))
        throw new Error("The body's model differs from its path.")
      const prepared = await inlineOpenAiImages(request, call.readInput)
      try {
        const response = await providerFetch({
          provider: "openai",
          method: "POST",
          url: `${base}${target.endpoint}`,
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${options.apiKey}`,
          },
          body: JSON.stringify(prepared),
          // "Complex prompts may take up to 2 minutes to process."
          timeoutMs: 150_000,
          ...(call.deadlineMs ? { deadlineMs: call.deadlineMs } : {}),
          errorOf: openAiError,
          ...(options.fetch ? { fetch: options.fetch } : {}),
          ...(options.sleep ? { sleep: options.sleep } : {}),
        })
        return {
          kind: "done",
          result: parseImagesResponse(parseJson(response.bytes)),
        }
      } catch (caught) {
        if (
          caught instanceof ProviderError &&
          caught.code === "moderation_blocked"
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

/** `images[].image_url` of ours → base64 data URLs. */
export async function inlineOpenAiImages(
  request: Record<string, unknown>,
  readInput: InputReader
): Promise<Record<string, unknown>> {
  if (!Array.isArray(request.images)) return request
  const images = await Promise.all(
    request.images.map(async (item: unknown) => {
      const image = asRecord(item)
      const url = image.image_url
      if (typeof url !== "string" || url.startsWith("data:")) return item
      const media = await readInput(url)
      if (!media.contentType.startsWith("image/"))
        throw new ProviderError({
          provider: "openai",
          kind: "input",
          detail: "A reference is not an image. Remove it and try again.",
        })
      return {
        image_url: `data:${media.contentType};base64,${encodeBase64(media.bytes)}`,
      }
    })
  )
  return { ...request, images }
}

/** `{ error: { code, type, message, param } }`. */
function openAiError(payload: unknown): { code?: string; message?: string } {
  const error = asRecord(asRecord(payload).error)
  const code = text(error.code)
  const message = text(error.message)
  return { ...(code ? { code } : {}), ...(message ? { message } : {}) }
}

/** ImagesResponse → our result: one image per `data[].b64_json`. */
export function parseImagesResponse(payload: unknown): ProviderResult {
  const data = asRecord(payload)
  const format = text(data.output_format)?.toLowerCase()
  const contentType = (format && OUTPUT_TYPES[format]) || "image/png"
  const outputs: ProviderOutput[] = []
  for (const item of Array.isArray(data.data) ? data.data : []) {
    const bytes = decodeBase64(asRecord(item).b64_json)
    if (bytes) outputs.push({ kind: "image", contentType, bytes })
  }
  const usage = parseUsage(data.usage)
  return {
    status: "completed",
    outputs,
    error: null,
    ...(usage ? { usage } : {}),
  }
}

function tokenCount(value: unknown): number | null {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 0
    ? value
    : null
}

/**
 * ImagesResponse `usage` (openai-node `ImagesResponse.Usage`): input_tokens
 * with input_tokens_details { image_tokens, text_tokens }, output_tokens with
 * an optional output_tokens_details { image_tokens, text_tokens }. Without
 * output details every output token counts as an image token (the dearer
 * reading). Null when the usage is missing or malformed.
 */
export function parseUsage(value: unknown): TokenUsage | null {
  const usage = asRecord(value)
  const input = tokenCount(usage.input_tokens)
  const output = tokenCount(usage.output_tokens)
  if (input === null || output === null) return null
  const inDetails = asRecord(usage.input_tokens_details)
  const outDetails = asRecord(usage.output_tokens_details)
  const imageInput = tokenCount(inDetails.image_tokens) ?? 0
  const textInput =
    tokenCount(inDetails.text_tokens) ?? Math.max(0, input - imageInput)
  const textOutput = tokenCount(outDetails.text_tokens) ?? 0
  const imageOutput =
    tokenCount(outDetails.image_tokens) ?? Math.max(0, output - textOutput)
  return {
    textInput: Math.max(textInput, input - imageInput),
    imageInput,
    imageOutput: Math.max(imageOutput, output - textOutput),
    textOutput,
  }
}
