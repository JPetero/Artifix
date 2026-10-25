/**
 * A small, pure MP4 / QuickTime duration reader (decision 13.28): the
 * movie header box (`moov` → `mvhd`) holds `timescale` and `duration`, so
 * seconds = duration / timescale. Prices that bill per source second
 * (Genjutsu, motion control, video edits) need it, and uploads only allow
 * video/mp4.
 *
 * `moov` sits either at the start (fast-start files) or after `mdat` at the
 * end. `scanTopLevelBoxes` reads the box headers in the first bytes and says
 * where `moov` starts, so a caller can fetch just that range.
 */

export type BoxHeader = {
  type: string
  /** Offset of the box in the file. */
  start: number
  /** Total size in bytes (header included); Infinity for "to end of file". */
  size: number
  headerSize: number
}

function readUint32(bytes: Uint8Array, offset: number): number {
  return (
    ((bytes[offset]! << 24) >>> 0) +
    (bytes[offset + 1]! << 16) +
    (bytes[offset + 2]! << 8) +
    bytes[offset + 3]!
  )
}

function readUint64(bytes: Uint8Array, offset: number): number {
  const high = readUint32(bytes, offset)
  const low = readUint32(bytes, offset + 4)
  return high * 2 ** 32 + low
}

function readType(bytes: Uint8Array, offset: number): string {
  return String.fromCharCode(
    bytes[offset]!,
    bytes[offset + 1]!,
    bytes[offset + 2]!,
    bytes[offset + 3]!
  )
}

/**
 * The box header at `offset` within `bytes` (whose first byte sits at
 * `base` in the file), or null when the header does not fit.
 */
export function readBoxHeader(
  bytes: Uint8Array,
  offset: number,
  base = 0
): BoxHeader | null {
  if (offset + 8 > bytes.length) return null
  let size = readUint32(bytes, offset)
  const type = readType(bytes, offset + 4)
  let headerSize = 8
  if (size === 1) {
    if (offset + 16 > bytes.length) return null
    size = readUint64(bytes, offset + 8)
    headerSize = 16
  } else if (size === 0) {
    size = Infinity
  }
  if (size < headerSize) return null
  return { type, start: base + offset, size, headerSize }
}

const TOP_LEVEL = new Set([
  "ftyp",
  "moov",
  "mdat",
  "free",
  "skip",
  "wide",
  "uuid",
  "pdin",
  "meta",
  "styp",
  "sidx",
  "moof",
  "mfra",
  "prft",
])

/**
 * Walks the top-level boxes visible in the file's first bytes. Returns the
 * `moov` box when its header is reachable, `next` (the offset of the first
 * box past the bytes given) when the walk ran out of bytes, or neither for
 * something that is not an MP4.
 */
export function scanTopLevelBoxes(head: Uint8Array): {
  moov?: BoxHeader
  next?: number
} {
  let offset = 0
  let first = true
  while (offset < head.length) {
    const box = readBoxHeader(head, offset)
    if (!box) return { next: offset }
    if (first && box.type !== "ftyp" && !TOP_LEVEL.has(box.type)) return {}
    first = false
    if (!TOP_LEVEL.has(box.type)) return {}
    if (box.type === "moov") return { moov: box }
    if (!Number.isFinite(box.size)) return {}
    offset += box.size
  }
  return { next: offset }
}

/**
 * Seconds from the `mvhd` box inside `bytes`, which must start at a `moov`
 * box header (or contain `mvhd` directly). Null when absent or malformed.
 */
export function mvhdDurationSeconds(bytes: Uint8Array): number | null {
  let offset = 0
  const top = readBoxHeader(bytes, 0)
  if (top?.type === "moov") offset = top.headerSize
  while (offset + 8 <= bytes.length) {
    const box = readBoxHeader(bytes, offset)
    if (!box) return null
    if (box.type === "mvhd") {
      const body = offset + box.headerSize
      if (body + 4 > bytes.length) return null
      const version = bytes[body]
      let timescale: number
      let duration: number
      if (version === 1) {
        if (body + 32 > bytes.length) return null
        timescale = readUint32(bytes, body + 20)
        duration = readUint64(bytes, body + 24)
      } else {
        if (body + 20 > bytes.length) return null
        timescale = readUint32(bytes, body + 12)
        duration = readUint32(bytes, body + 16)
      }
      // All ones means "unknown" (fragmented files).
      if (!timescale || !duration || duration === 0xffffffff) return null
      const seconds = duration / timescale
      return Number.isFinite(seconds) && seconds > 0 ? seconds : null
    }
    if (!Number.isFinite(box.size)) return null
    offset += box.size
  }
  return null
}

/** The duration of a whole MP4 held in memory (tests, small files). */
export function mp4DurationSeconds(file: Uint8Array): number | null {
  const scan = scanTopLevelBoxes(file)
  if (!scan.moov) return null
  const end = Number.isFinite(scan.moov.size)
    ? scan.moov.start + scan.moov.size
    : file.length
  return mvhdDurationSeconds(file.subarray(scan.moov.start, end))
}
