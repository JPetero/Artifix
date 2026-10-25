import "server-only"

import { lookup } from "node:dns/promises"
import { isIP } from "node:net"

import type { Collections } from "@/lib/db/collections"
import { isProduction } from "@/lib/env"
import { isLoopbackHttpUrl, isMockPlatform } from "@/lib/higgsfield/config"
import { UserError } from "@/lib/studio/action-result"

import { COPY_SOURCE_HOSTS } from "./config"
import { GENERATION_MESSAGES } from "./messages"

/**
 * Which URLs may enter and leave the pipeline (decision 8.3).
 *
 * Inputs: https URLs, or loopback http in development (the local media
 * store); then they must be the user's own complete uploads or outputs of
 * the user's undeleted generations. Anything else, plain http included,
 * never reaches Higgsfield under our key.
 *
 * Copy sources (decision 13.26): the outputs Higgsfield reports, and every
 * redirect hop on the way to the bytes. https only, on a COPY_SOURCE_HOSTS
 * host when that list is set; in production the host must also resolve to
 * public addresses only (no loopback, private, link-local or metadata
 * ranges). Outside production, loopback http is allowed while
 * HF_API_BASE_URL is the local mock.
 */

export function isAllowedInputUrl(value: string): boolean {
  try {
    const url = new URL(value)
    if (url.username || url.password) return false
    if (url.protocol === "https:") return true
    return !isProduction() && isLoopbackHttpUrl(value)
  } catch {
    return false
  }
}

export type ResolveHost = (host: string) => Promise<string[]>

const resolveAll: ResolveHost = async (host) =>
  (await lookup(host, { all: true, verbatim: true })).map(
    (entry) => entry.address
  )

/** One hop of a copy: the output URL or a redirect target. */
export async function isAllowedCopySource(
  url: URL,
  options: { resolve?: ResolveHost; production?: boolean } = {}
): Promise<boolean> {
  if (url.username || url.password) return false
  const production = options.production ?? isProduction()
  if (url.protocol === "http:")
    return !production && isLoopbackHttpUrl(url.href) && isMockPlatform()
  if (url.protocol !== "https:") return false
  const host = url.hostname.replace(/^\[|\]$/g, "").toLowerCase()
  if (
    COPY_SOURCE_HOSTS.length > 0 &&
    !COPY_SOURCE_HOSTS.some(
      (allowed) => host === allowed || host.endsWith(`.${allowed}`)
    )
  )
    return false
  if (!production) return true
  if (isIP(host)) return !isPrivateAddress(host)
  if (host === "localhost" || /\.(localhost|local|internal)$/.test(host))
    return false
  try {
    const addresses = await (options.resolve ?? resolveAll)(host)
    return (
      addresses.length > 0 &&
      addresses.every((address) => !isPrivateAddress(address))
    )
  } catch {
    return false
  }
}

/**
 * True for addresses a copy must never reach: loopback, private, CGNAT,
 * link-local (cloud metadata), multicast, reserved and documentation
 * ranges, in IPv4 and IPv6 (IPv4-mapped included). Unparseable is private.
 */
export function isPrivateAddress(address: string): boolean {
  const value = address.replace(/^\[|\]$/g, "").toLowerCase()
  const version = isIP(value)
  if (version === 4) return isPrivateV4(value)
  if (version !== 6) return true
  const groups = expandV6(value)
  if (!groups) return true
  const [first] = groups
  const v4At = (at: number) =>
    `${groups[at]! >> 8}.${groups[at]! & 0xff}.${groups[at + 1]! >> 8}.${groups[at + 1]! & 0xff}`
  if (groups.slice(0, 5).every((group) => group === 0)) {
    if (groups[5] === 0xffff) return isPrivateV4(v4At(6)) // IPv4-mapped
    if (groups[5] === 0) return true // ::, ::1 and IPv4-compatible
  }
  if ((first! & 0xfe00) === 0xfc00) return true // fc00::/7 unique local
  if ((first! & 0xffc0) === 0xfe80) return true // fe80::/10 link-local
  if ((first! & 0xff00) === 0xff00) return true // ff00::/8 multicast
  if (first === 0x2001 && groups[1] === 0x0db8) return true // documentation
  if (first === 0x64 && groups[1] === 0xff9b) return isPrivateV4(v4At(6)) // NAT64
  if (first === 0x2002) return isPrivateV4(v4At(1)) // 6to4
  return false
}

function isPrivateV4(address: string): boolean {
  const parts = address.split(".").map(Number)
  if (parts.length !== 4 || parts.some((part) => !(part >= 0 && part <= 255)))
    return true
  const [a, b, c] = parts as [number, number, number, number]
  return (
    a === 0 ||
    a === 10 ||
    a === 127 ||
    (a === 100 && b >= 64 && b <= 127) ||
    (a === 169 && b === 254) ||
    (a === 172 && b >= 16 && b <= 31) ||
    (a === 192 && b === 0 && (c === 0 || c === 2)) ||
    (a === 192 && b === 168) ||
    (a === 198 && (b === 18 || b === 19)) ||
    (a === 198 && b === 51 && c === 100) ||
    (a === 203 && b === 0 && c === 113) ||
    a >= 224
  )
}

/** Eight 16-bit groups (a trailing dotted IPv4 becomes two), or null. */
function expandV6(value: string): number[] | null {
  const zone = value.indexOf("%")
  const text = zone >= 0 ? value.slice(0, zone) : value
  const halves = text.split("::")
  if (halves.length > 2) return null
  const parse = (part: string): number[] | null => {
    if (!part) return []
    const out: number[] = []
    for (const group of part.split(":")) {
      if (/^[0-9a-f]{1,4}$/.test(group)) out.push(parseInt(group, 16))
      else if (isIP(group) === 4) {
        const [a, b, c, d] = group.split(".").map(Number) as [
          number,
          number,
          number,
          number,
        ]
        out.push((a << 8) | b, (c << 8) | d)
      } else return null
    }
    return out
  }
  const head = parse(halves[0]!)
  const tail = halves.length === 2 ? parse(halves[1]!) : []
  if (!head || !tail) return null
  const missing = 8 - head.length - tail.length
  if (halves.length === 1 ? missing !== 0 : missing < 1) return null
  return [...head, ...Array<number>(missing).fill(0), ...tail]
}

export async function requireOwnedMedia(
  { generations, uploads }: Pick<Collections, "generations" | "uploads">,
  userId: string,
  urls: string[]
): Promise<void> {
  const wanted = [...new Set(urls)]
  if (wanted.length === 0) return
  if (!wanted.every(isAllowedInputUrl))
    throw new UserError(GENERATION_MESSAGES.notOwned)
  const [uploaded, generated] = await Promise.all([
    uploads
      .find(
        { userId, status: "complete", publicUrl: { $in: wanted } },
        { projection: { publicUrl: 1 } }
      )
      .toArray(),
    generations
      .find(
        {
          userId,
          deletedAt: { $exists: false },
          "outputs.url": { $in: wanted },
        },
        { projection: { outputs: 1 } }
      )
      .toArray(),
  ])
  const owned = new Set([
    ...uploaded.map((upload) => upload.publicUrl),
    ...generated.flatMap((doc) => doc.outputs.map((output) => output.url)),
  ])
  if (!wanted.every((url) => owned.has(url)))
    throw new UserError(GENERATION_MESSAGES.notOwned)
}
