import { crc32 } from "node:zlib"

/**
 * "AI-generated" labeling (decision 13.41): every output carries it in its
 * metadata (PNG tEXt chunk, MP4 comment tag via ffmpeg), plus an optional
 * visible corner label (on by default, drawn by ffmpeg when available).
 */

export const AI_LABEL = "AI-generated"
export const AI_LABEL_DETAIL =
  "AI-generated with Artifix Local GPU mode (ComfyUI). Not a photo of a real person."

const PNG_SIGNATURE = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])

function chunk(type: string, data: Buffer): Buffer {
  const head = Buffer.alloc(8)
  head.writeUInt32BE(data.length, 0)
  head.write(type, 4, "latin1")
  const crc = Buffer.alloc(4)
  crc.writeUInt32BE(crc32(Buffer.concat([head.subarray(4), data])) >>> 0, 0)
  return Buffer.concat([head, data, crc])
}

/** Inserts tEXt chunks right after IHDR. Throws on a non-PNG. */
export function addPngText(
  png: Buffer,
  entries: Record<string, string>
): Buffer {
  if (!png.subarray(0, 8).equals(PNG_SIGNATURE)) throw new Error("Not a PNG")
  const ihdrLength = png.readUInt32BE(8)
  const ihdrEnd = 8 + 12 + ihdrLength
  const texts = Object.entries(entries).map(([key, value]) =>
    chunk(
      "tEXt",
      Buffer.concat([
        Buffer.from(key.slice(0, 79), "latin1"),
        Buffer.from([0]),
        Buffer.from(value.replace(/[^\x20-\x7e]/g, "?"), "latin1"),
      ])
    )
  )
  return Buffer.concat([
    png.subarray(0, ihdrEnd),
    ...texts,
    png.subarray(ihdrEnd),
  ])
}

/** Every tEXt entry of a PNG (for tests and the gallery). */
export function readPngText(png: Buffer): Record<string, string> {
  const out: Record<string, string> = {}
  let offset = 8
  while (offset + 8 <= png.length) {
    const length = png.readUInt32BE(offset)
    const type = png.toString("latin1", offset + 4, offset + 8)
    if (type === "tEXt") {
      const data = png.subarray(offset + 8, offset + 8 + length)
      const zero = data.indexOf(0)
      out[data.toString("latin1", 0, zero)] = data.toString("latin1", zero + 1)
    }
    if (type === "IEND") break
    offset += 12 + length
  }
  return out
}

export const PNG_LABEL_ENTRIES = {
  Comment: AI_LABEL_DETAIL,
  Disclaimer: AI_LABEL,
  Software: "Artifix Local GPU mode (ComfyUI)",
}
