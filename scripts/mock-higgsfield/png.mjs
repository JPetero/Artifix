/**
 * A tiny PNG encoder (8-bit RGB, Sub filter, zlib) and the placeholder art the
 * mock Higgsfield API serves as generated images: a diagonal gradient plus a
 * symmetric 5x5 block pattern, both derived from a seed (request id + index).
 */
import { createHash } from "node:crypto"
import { crc32, deflateSync } from "node:zlib"

const SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])

function chunk(type, data) {
  const head = Buffer.alloc(8)
  head.writeUInt32BE(data.length, 0)
  head.write(type, 4, "latin1")
  const crc = Buffer.alloc(4)
  crc.writeUInt32BE(crc32(Buffer.concat([head.subarray(4), data])) >>> 0, 0)
  return Buffer.concat([head, data, crc])
}

/**
 * Encodes `width`x`height` RGB pixels as PNG. `paintRow(y, row)` fills `row`
 * (width * 3 bytes, R G B per pixel) for one scanline at a time.
 */
export function encodePng(width, height, paintRow) {
  const stride = width * 3
  const raw = Buffer.alloc((stride + 1) * height)
  const row = Buffer.alloc(stride)
  for (let y = 0; y < height; y++) {
    paintRow(y, row)
    const base = y * (stride + 1)
    raw[base] = 1 // filter type Sub: each byte minus the byte one pixel left
    for (let i = 0; i < stride; i++)
      raw[base + 1 + i] = (row[i] - (i >= 3 ? row[i - 3] : 0)) & 0xff
  }
  const ihdr = Buffer.alloc(13)
  ihdr.writeUInt32BE(width, 0)
  ihdr.writeUInt32BE(height, 4)
  ihdr[8] = 8 // bit depth
  ihdr[9] = 2 // colour type RGB
  ihdr[10] = 0 // compression
  ihdr[11] = 0 // filter method
  ihdr[12] = 0 // no interlace
  return Buffer.concat([
    SIGNATURE,
    chunk("IHDR", ihdr),
    chunk("IDAT", deflateSync(raw, { level: 6 })),
    chunk("IEND", Buffer.alloc(0)),
  ])
}

function hsl(h, s, l) {
  const k = (n) => (n + h / 30) % 12
  const a = s * Math.min(l, 1 - l)
  const f = (n) => l - a * Math.max(-1, Math.min(k(n) - 3, 9 - k(n), 1))
  return [f(0), f(8), f(4)].map((v) => Math.round(v * 255))
}

/** Placeholder art for one output image, unique per seed. */
export function placeholderPng(width, height, seed) {
  const hash = createHash("sha256").update(String(seed)).digest()
  const hue = (hash[0] / 255) * 360
  const from = hsl(hue, 0.65, 0.42)
  const to = hsl((hue + 70 + (hash[1] % 90)) % 360, 0.6, 0.22)
  const mark = hsl((hue + 180) % 360, 0.7, 0.75)
  // 5x5 mirrored grid (15 bits) centred, cell = a tenth of the short side.
  const cell = Math.max(1, Math.floor(Math.min(width, height) / 10))
  const left = Math.floor((width - cell * 5) / 2)
  const top = Math.floor((height - cell * 5) / 2)
  const on = (gx, gy) => {
    const col = gx < 3 ? gx : 4 - gx
    const bit = gy * 3 + col
    return (hash[2 + (bit >> 3)] >> (bit & 7)) & 1
  }
  const span = Math.max(1, width + height - 2)
  return encodePng(width, height, (y, row) => {
    const gy = Math.floor((y - top) / cell)
    for (let x = 0; x < width; x++) {
      const gx = Math.floor((x - left) / cell)
      const inGrid = gx >= 0 && gx < 5 && gy >= 0 && gy < 5
      const t = (x + y) / span
      const o = x * 3
      if (inGrid && on(gx, gy)) {
        row[o] = mark[0]
        row[o + 1] = mark[1]
        row[o + 2] = mark[2]
      } else {
        row[o] = from[0] + (to[0] - from[0]) * t
        row[o + 1] = from[1] + (to[1] - from[1]) * t
        row[o + 2] = from[2] + (to[2] - from[2]) * t
      }
    }
  })
}

const SHORT_SIDE = {
  "360p": 360,
  "480p": 480,
  "540p": 540,
  "720p": 720,
  "768p": 768,
  "1080p": 1080,
  "1440p": 1440,
  "2160p": 2160,
}
const LONG_SIDE = { "1k": 1024, "2k": 2048, "4k": 4096 }

/** Parses "16:9" into [16, 9]; anything else (auto, adaptive) is undefined. */
export function parseAspect(value) {
  const match = /^(\d+(?:\.\d+)?):(\d+(?:\.\d+)?)$/.exec(String(value ?? ""))
  if (!match) return undefined
  const w = Number(match[1])
  const h = Number(match[2])
  return w > 0 && h > 0 ? [w, h] : undefined
}

const even = (n) => Math.max(2, Math.round(n / 2) * 2)

/**
 * Pixel size for an output: `resolution` is a "720p"-style short side or a
 * "1k"/"2k"/"4k" long-side tier (video "4k" means 2160p); the aspect ratio
 * defaults to 1:1 for images and 16:9 for video.
 */
export function outputSize({ aspectRatio, resolution, kind = "image" }) {
  const [aw, ah] =
    parseAspect(aspectRatio) ?? (kind === "video" ? [16, 9] : [1, 1])
  const key = String(resolution ?? "").toLowerCase()
  let short = SHORT_SIDE[key]
  if (!short && LONG_SIDE[key]) {
    if (kind === "video")
      short = key === "4k" ? 2160 : key === "2k" ? 1440 : 1080
    else {
      const long = LONG_SIDE[key]
      return aw >= ah
        ? { width: even(long), height: even((long * ah) / aw) }
        : { width: even((long * aw) / ah), height: even(long) }
    }
  }
  if (!short) short = kind === "video" ? 720 : 1024
  return aw >= ah
    ? { width: even((short * aw) / ah), height: even(short) }
    : { width: even(short), height: even((short * ah) / aw) }
}
