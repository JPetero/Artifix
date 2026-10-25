import "server-only"

import type { MediaKind } from "@/generation/catalog/types"

import { acceptsSourceType, normalizeContentType } from "./keys"

/**
 * Reading a remote output for a copy: GETs without credentials, a size cap,
 * a meter that counts bytes and keeps the first ones for probing, and three
 * bounds (decision 13.26): the caller's AbortSignal (its remaining
 * lifetime), an idle timeout (no bytes for `idleTimeoutMs`, before the
 * headers too) and a URL check on the first URL and on every redirect hop.
 * URLs are never logged (decision 8.4).
 */

/** Largest output we copy (a long 4K video stays far below it). */
export const MAX_OUTPUT_BYTES = 2 * 1024 * 1024 * 1024
/** Bytes kept for image-size; dimensions sit in the first few KB of every format we see. */
export const HEAD_BYTES = 1024 * 1024
/** The overall bound when the caller passes no signal. */
const SOURCE_TIMEOUT_MS = 5 * 60_000
const DEFAULT_IDLE_MS = 30_000
const MAX_REDIRECTS = 5

export class StorageCopyError extends Error {
  constructor(message: string) {
    super(message)
    this.name = "StorageCopyError"
  }
}

export type OpenedSource = {
  body: ReadableStream<Uint8Array>
  /** From Content-Length, when the source sent one. */
  length: number | null
  contentType?: string
}

export type SourceOptions = {
  fetch?: typeof fetch
  maxBytes?: number
  /** Aborts the download (the caller's remaining budget). */
  signal?: AbortSignal
  /** No bytes for this long aborts the download; 30 s by default. */
  idleTimeoutMs?: number
  /** Checked for the URL and for every redirect target; false refuses it. */
  allowUrl?: (url: URL) => boolean | Promise<boolean>
  /** The expected media kind: a source Content-Type of another kind is refused. */
  kind?: MediaKind
}

export async function openSource(
  url: string,
  options: SourceOptions = {}
): Promise<OpenedSource> {
  const maxBytes = options.maxBytes ?? MAX_OUTPUT_BYTES
  const idleMs = options.idleTimeoutMs ?? DEFAULT_IDLE_MS
  const stall = new AbortController()
  const signal = AbortSignal.any([
    options.signal ?? AbortSignal.timeout(SOURCE_TIMEOUT_MS),
    stall.signal,
  ])
  let timer: ReturnType<typeof setTimeout> | undefined
  const disarm = () => clearTimeout(timer)
  const arm = () => {
    disarm()
    timer = setTimeout(
      () => stall.abort(new StorageCopyError("source stalled")),
      idleMs
    )
    timer.unref?.()
  }

  arm()
  let response: Response
  try {
    response = await follow(url, options, signal)
  } catch (caught) {
    disarm()
    if (caught instanceof StorageCopyError) throw caught
    throw new StorageCopyError(
      stall.signal.aborted
        ? "source stalled"
        : caught instanceof Error &&
            (caught.name === "TimeoutError" || caught.name === "AbortError")
          ? "source timed out"
          : "source unreachable"
    )
  }
  const refuse = async (reason: string): Promise<never> => {
    disarm()
    await response.body?.cancel().catch(() => undefined)
    throw new StorageCopyError(reason)
  }
  if (!response.ok || !response.body)
    return refuse(`source answered ${response.status}`)
  const header = response.headers.get("content-length")
  const length = header && /^\d+$/.test(header) ? Number(header) : null
  if (length !== null && length > maxBytes) return refuse("source too large")
  const contentType = normalizeContentType(response.headers.get("content-type"))
  if (options.kind && !acceptsSourceType(contentType, options.kind))
    return refuse("source is not media")

  arm()
  const watched = response.body.pipeThrough(
    new TransformStream<Uint8Array, Uint8Array>({
      transform(chunk, controller) {
        arm()
        controller.enqueue(chunk)
      },
      flush() {
        disarm()
      },
    })
  )
  // A stream that errors (or is canceled) never flushes: disarm then too.
  signal.addEventListener("abort", disarm, { once: true })
  return {
    body: watched,
    length,
    ...(contentType ? { contentType } : {}),
  }
}

/** GET with redirects followed by hand, so every hop passes `allowUrl`. */
async function follow(
  url: string,
  options: SourceOptions,
  signal: AbortSignal
): Promise<Response> {
  let current: URL
  try {
    current = new URL(url)
  } catch {
    throw new StorageCopyError("source URL not allowed")
  }
  for (let hop = 0; ; hop++) {
    if (options.allowUrl && !(await options.allowUrl(current)))
      throw new StorageCopyError(
        hop === 0 ? "source URL not allowed" : "redirect not allowed"
      )
    const response = await (options.fetch ?? fetch)(current.href, {
      method: "GET",
      redirect: "manual",
      credentials: "omit",
      signal,
    })
    const location = response.headers.get("location")
    if (response.status < 300 || response.status >= 400 || !location)
      return response
    await response.body?.cancel().catch(() => undefined)
    if (hop >= MAX_REDIRECTS) throw new StorageCopyError("too many redirects")
    try {
      current = new URL(location, current)
    } catch {
      throw new StorageCopyError("redirect not allowed")
    }
  }
}

export type Metered = {
  stream: ReadableStream<Uint8Array>
  /** Settles once the stream was read to the end (or failed). */
  result: () => { bytes: number; head: Uint8Array }
}

/**
 * Passes the bytes through, counting them and keeping the first `headBytes`.
 * Errors the stream when it grows past `maxBytes` or past `expected`, and
 * when it ends short of `expected`.
 */
export function meter(
  source: ReadableStream<Uint8Array>,
  options: { maxBytes: number; expected?: number | null; headBytes?: number }
): Metered {
  const headLimit = options.headBytes ?? HEAD_BYTES
  const chunks: Uint8Array[] = []
  let kept = 0
  let bytes = 0
  const limit =
    options.expected !== undefined && options.expected !== null
      ? Math.min(options.expected, options.maxBytes)
      : options.maxBytes
  const transform = new TransformStream<Uint8Array, Uint8Array>({
    transform(chunk, controller) {
      bytes += chunk.byteLength
      if (bytes > limit) {
        controller.error(new StorageCopyError("source larger than expected"))
        return
      }
      if (kept < headLimit) {
        const slice = chunk.subarray(0, headLimit - kept)
        chunks.push(slice.slice())
        kept += slice.byteLength
      }
      controller.enqueue(chunk)
    },
    flush(controller) {
      if (
        options.expected !== undefined &&
        options.expected !== null &&
        bytes !== options.expected
      )
        controller.error(new StorageCopyError("source ended early"))
    },
  })
  return {
    stream: source.pipeThrough(transform),
    result: () => ({ bytes, head: concat(chunks, kept) }),
  }
}

function concat(chunks: Uint8Array[], total: number): Uint8Array {
  const out = new Uint8Array(total)
  let offset = 0
  for (const chunk of chunks) {
    out.set(chunk.subarray(0, total - offset), offset)
    offset += Math.min(chunk.byteLength, total - offset)
    if (offset >= total) break
  }
  return out
}
