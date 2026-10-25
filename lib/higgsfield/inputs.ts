import "server-only"

import { requireUploadContentType } from "@/generation/upload-contract"
import { isProduction } from "@/lib/env"

import { higgsfield, type HiggsfieldClient } from "./client"
import { isLoopbackHttpUrl, isMockPlatform } from "./config"

/**
 * The server-side Higgsfield-presign fallback (decisions 3.10, 13.19).
 * Model inputs are normally our own storage URLs, which the docs' "public
 * HTTPS URL" rule covers. This re-hosts one input on Higgsfield's upload
 * storage instead: the server reads the file, asks for an upload URL with the
 * platform key, PUTs the bytes with every returned header (no credentials on
 * the storage request), and answers with the `public_url` to put in the body.
 * That file is deleted by Higgsfield within 7 days, so it never becomes a
 * library item; only the request body uses it.
 *
 * When it runs: only for inputs Higgsfield certainly cannot fetch, which is
 * our development media store (`http://localhost/...`, lib/storage/local.ts)
 * while talking to the real API. For R2 URLs it stays unused until a real key
 * shows a model rejecting one: the docs do not say how such a rejection
 * surfaces (a submit-time 400/422 or a later `failed`), the only signal would
 * be parsing a human-readable message, which the docs forbid for business
 * decisions, and R2 public URLs are exactly what the docs ask for.
 */

/** Largest input re-hosted (the biggest documented model input is a 200 MB video). */
const MAX_INPUT_BYTES = 200 * 1024 * 1024
const FETCH_TIMEOUT_MS = 2 * 60_000

export class InputHostingError extends Error {
  constructor(message: string) {
    super(message)
    this.name = "InputHostingError"
  }
}

/** True for inputs the real API cannot reach: our local dev store, unless the API is the local mock. */
export function needsPlatformHosting(url: string): boolean {
  return !isProduction() && isLoopbackHttpUrl(url) && !isMockPlatform()
}

/**
 * Re-hosts `url` through POST /files/generate-upload-url and returns the
 * platform's `public_url`. Throws InputHostingError; never logs URLs.
 */
export async function ensureFetchableInput(
  url: string,
  options: { client?: HiggsfieldClient; fetch?: typeof fetch } = {}
): Promise<string> {
  const fetchImpl = options.fetch ?? fetch
  let source: Response
  try {
    source = await fetchImpl(url, {
      method: "GET",
      redirect: "follow",
      credentials: "omit",
      signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
    })
  } catch {
    throw new InputHostingError("input unreachable")
  }
  if (!source.ok) {
    await source.body?.cancel().catch(() => undefined)
    throw new InputHostingError(`input answered ${source.status}`)
  }
  let contentType: string
  try {
    contentType = requireUploadContentType(
      source.headers.get("content-type")?.split(";")[0]?.trim().toLowerCase()
    )
  } catch {
    await source.body?.cancel().catch(() => undefined)
    throw new InputHostingError("input type not accepted by the upload API")
  }
  const length = Number(source.headers.get("content-length") ?? "NaN")
  if (Number.isFinite(length) && length > MAX_INPUT_BYTES) {
    await source.body?.cancel().catch(() => undefined)
    throw new InputHostingError("input too large")
  }
  const bytes = new Uint8Array(await source.arrayBuffer())
  if (bytes.byteLength === 0 || bytes.byteLength > MAX_INPUT_BYTES)
    throw new InputHostingError("input empty or too large")

  const client = options.client ?? higgsfield()
  const ticket = await client.createUpload(contentType)
  let put: Response
  try {
    put = await fetchImpl(ticket.upload_url, {
      method: "PUT",
      headers: ticket.upload_headers,
      body: bytes,
      credentials: "omit",
      signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
    })
  } catch {
    throw new InputHostingError("upload storage unreachable")
  }
  if (!put.ok)
    throw new InputHostingError(`upload storage answered ${put.status}`)
  return ticket.public_url
}
