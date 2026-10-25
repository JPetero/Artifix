import "server-only"

import type { ProviderId } from "@/generation/catalog/platforms"
import type { MediaKind } from "@/generation/catalog/types"
import type { TokenUsage } from "@/lib/db/schemas"

/**
 * The direct-provider contract (decision 13.33). Each adapter turns one
 * catalog request (a workflow path from docs/provider-model-schemas.json
 * and the JSON body the catalog built) into the provider's documented call
 * and answers with one normalized result, the shape the lifecycle already
 * knows from Higgsfield (lib/higgsfield/parse.ts `HfResult`): a status,
 * media outputs and a plain error. Nothing here is trusted for billing; the
 * price was fixed at submit.
 */

export type ProviderStatus =
  "queued" | "in_progress" | "completed" | "failed" | "nsfw" | "canceled"

/**
 * One output: the bytes a synchronous API answered with (base64 images,
 * audio bodies), or a URL the lifecycle copies at once. Either way it is
 * written to our storage before the run completes; a provider URL is never
 * stored on the run.
 */
export type ProviderOutput = { kind: MediaKind; contentType: string } & (
  { bytes: Uint8Array } | { url: string }
)

export type ProviderResult = {
  status: ProviderStatus
  outputs: ProviderOutput[]
  /** The tile's text for `failed` (plain language, never a key or a body). */
  error: string | null
  /** The provider's refusal or error code, for logs only. */
  code?: string
  /**
   * Token usage as the provider reported it (OpenAI ImagesResponse
   * `usage`): settles a token reserve (decision 13.36). Absent when the
   * answer carried none; the reserve then stands.
   */
  usage?: TokenUsage
}

/**
 * What a submit learned: finished now (synchronous APIs, or a definite
 * refusal), or accepted as a long-running operation to poll by `requestId`.
 */
export type ProviderSubmission =
  | { kind: "done"; result: ProviderResult }
  | { kind: "accepted"; requestId: string }

/** One of our stored inputs, read for an inline upload. */
export type InputMedia = { bytes: Uint8Array; contentType: string }
export type InputReader = (url: string) => Promise<InputMedia>

export type ProviderCallOptions = {
  /**
   * The generation id: sent as the provider's idempotency key where its
   * docs define one. None of the shipped providers does, so the lifecycle
   * dedupes itself (one claimed call per generation).
   */
  idempotencyKey: string
  /** Reads a reference from our storage; adapters inline it. */
  readInput: InputReader
  /** Total budget for the call, retries included. */
  deadlineMs?: number
}

export interface Provider {
  readonly id: ProviderId
  /** `path` is the catalog workflow path; `body` its stored JSON. */
  submit(
    path: string,
    body: string,
    options: ProviderCallOptions
  ): Promise<ProviderSubmission>
  /** Long-running operations only. */
  status?(
    requestId: string,
    options?: { timeoutMs?: number }
  ): Promise<ProviderResult>
  /** Only where the provider documents a cancel. */
  cancel?(requestId: string): Promise<"canceled" | "already_started">
}
