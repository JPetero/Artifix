import "server-only"

import { createWriteStream } from "node:fs"
import { lookup } from "node:dns/promises"
import { isIP } from "node:net"
import { Readable, Transform } from "node:stream"
import { pipeline } from "node:stream/promises"

import { isPrivateAddress } from "@/lib/generations/media"

import {
  isBlockedHost,
  isVideoContentType,
  type NormalizedSource,
} from "./source"

/**
 * Downloads a normalized source link to local disk (decision 13.42):
 * https only on every redirect hop, no blocked host, no private or
 * loopback address (the SSRF guard), a video Content-Type, at most 4 GB.
 */

export const MAX_SOURCE_BYTES = 4 * 1024 ** 3

async function hopAllowed(url: URL): Promise<boolean> {
  if (url.protocol !== "https:" || url.username || url.password) return false
  const host = url.hostname.replace(/^\[|\]$/g, "").toLowerCase()
  if (isBlockedHost(host)) return false
  if (host === "localhost" || /\.(localhost|local|internal)$/.test(host))
    return false
  if (isIP(host)) return !isPrivateAddress(host)
  try {
    const addresses = await lookup(host, { all: true, verbatim: true })
    return (
      addresses.length > 0 &&
      addresses.every((entry) => !isPrivateAddress(entry.address))
    )
  } catch {
    return false
  }
}

export async function downloadSource(
  source: Extract<NormalizedSource, { ok: true }>,
  target: string,
  signal?: AbortSignal
): Promise<void> {
  let url = new URL(source.url)
  let response: Response | undefined
  for (let hop = 0; hop < 8; hop++) {
    if (!(await hopAllowed(url)))
      throw new Error("That link (or a redirect) points somewhere refused.")
    response = await fetch(url, {
      redirect: "manual",
      ...(signal ? { signal } : {}),
    })
    const location = response.headers.get("location")
    if (response.status >= 300 && response.status < 400 && location) {
      await response.body?.cancel()
      url = new URL(location, url)
      continue
    }
    break
  }
  if (!response || !response.ok || !response.body)
    throw new Error(`The link answered ${response?.status ?? "nothing"}.`)
  const type = response.headers.get("content-type") ?? ""
  if (!isVideoContentType(type, source.kind)) {
    await response.body.cancel()
    throw new Error(
      type.includes("html")
        ? "The link returned a web page, not a video. Share it as 'anyone with the link', or upload the file."
        : `The link is not a video (${type || "no type"}).`
    )
  }
  const length = Number(response.headers.get("content-length") ?? 0)
  if (length > MAX_SOURCE_BYTES)
    throw new Error("Videos up to 4 GB. Upload a shorter file.")
  let seen = 0
  const counter = new Transform({
    transform(chunk: Buffer, _encoding, done) {
      seen += chunk.length
      if (seen > MAX_SOURCE_BYTES)
        done(new Error("Videos up to 4 GB. Upload a shorter file."))
      else done(null, chunk)
    },
  })
  await pipeline(
    Readable.fromWeb(response.body as import("node:stream/web").ReadableStream),
    counter,
    createWriteStream(target)
  )
}
