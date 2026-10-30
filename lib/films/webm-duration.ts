/**
 * WebM duration (decision 13.105): MediaRecorder streams a WebM without a
 * Duration, so players cannot show its length or seek in it. This writes
 * one into the Segment's Info element after recording: it overwrites a
 * Duration if present, else inserts an 8-byte float and grows Info's size.
 * The Segment's own size is left alone (MediaRecorder writes it as
 * "unknown"); a file whose sizes are known and would overflow is returned
 * unchanged. Pure: bytes in, bytes out.
 */

const SEGMENT = 0x18538067
const INFO = 0x1549a966
const DURATION = 0x4489
const TIMECODE_SCALE = 0x2ad7b1

type Vint = { length: number; value: number; unknown: boolean }

function readId(bytes: Uint8Array, at: number): Vint | null {
  const first = bytes[at]
  if (first === undefined || first === 0) return null
  const length = Math.clz32(first) - 23
  if (length > 4 || at + length > bytes.length) return null
  let value = 0
  for (let i = 0; i < length; i++) value = value * 256 + bytes[at + i]!
  return { length, value, unknown: false }
}

function readSize(bytes: Uint8Array, at: number): Vint | null {
  const first = bytes[at]
  if (first === undefined || first === 0) return null
  const length = Math.clz32(first) - 23
  if (length > 8 || at + length > bytes.length) return null
  let value = first & (0xff >> length)
  let allOnes = value === 0xff >> length
  for (let i = 1; i < length; i++) {
    const byte = bytes[at + i]!
    value = value * 256 + byte
    if (byte !== 0xff) allOnes = false
  }
  return { length, value, unknown: allOnes }
}

/** A size written in exactly `length` bytes, or null when it does not fit. */
function writeSize(value: number, length: number): Uint8Array | null {
  if (value >= 2 ** (7 * length) - 1) return null
  const out = new Uint8Array(length)
  let rest = value
  for (let i = length - 1; i >= 0; i--) {
    out[i] = rest % 256
    rest = Math.floor(rest / 256)
  }
  out[0]! |= 0x80 >> (length - 1)
  return out
}

function readUint(bytes: Uint8Array, at: number, size: number): number {
  let value = 0
  for (let i = 0; i < size; i++) value = value * 256 + bytes[at + i]!
  return value
}

/** The bytes with a Duration of `ms` milliseconds, or unchanged. */
export function setWebmDuration(
  bytes: Uint8Array<ArrayBuffer>,
  ms: number
): Uint8Array<ArrayBuffer> {
  if (!(ms > 0)) return bytes
  // Top level: skip to the Segment.
  let at = 0
  let segmentData = -1
  let segmentEnd = bytes.length
  let segmentSized = false
  while (at < bytes.length) {
    const id = readId(bytes, at)
    const size = id && readSize(bytes, at + id.length)
    if (!id || !size) return bytes
    const data = at + id.length + size.length
    if (id.value === SEGMENT) {
      segmentData = data
      if (!size.unknown) {
        segmentEnd = data + size.value
        segmentSized = true
      }
      break
    }
    if (size.unknown) return bytes
    at = data + size.value
  }
  if (segmentData < 0) return bytes

  // Inside the Segment: find Info.
  at = segmentData
  while (at < segmentEnd) {
    const id = readId(bytes, at)
    const size = id && readSize(bytes, at + id.length)
    if (!id || !size || size.unknown) return bytes
    const data = at + id.length + size.length
    if (id.value !== INFO) {
      at = data + size.value
      continue
    }
    const infoEnd = data + size.value
    let scale = 1_000_000
    let duration: { at: number; size: number } | null = null
    for (let child = data; child < infoEnd;) {
      const cid = readId(bytes, child)
      const csize = cid && readSize(bytes, child + cid.length)
      if (!cid || !csize || csize.unknown) return bytes
      const cdata = child + cid.length + csize.length
      if (cid.value === TIMECODE_SCALE && csize.value <= 8)
        scale = readUint(bytes, cdata, csize.value) || scale
      if (cid.value === DURATION) duration = { at: cdata, size: csize.value }
      child = cdata + csize.value
    }
    const value = (ms * 1_000_000) / scale
    if (duration && (duration.size === 8 || duration.size === 4)) {
      const out = bytes.slice()
      const view = new DataView(out.buffer, out.byteOffset, out.byteLength)
      if (duration.size === 8) view.setFloat64(duration.at, value)
      else view.setFloat32(duration.at, value)
      return out
    }
    if (duration) return bytes
    // Insert Duration (id 0x4489, size 8) at the end of Info; a Segment of
    // known size would need its size grown too, so it is left as it is.
    if (segmentSized) return bytes
    const element = new Uint8Array(11)
    element.set([0x44, 0x89, 0x88])
    new DataView(element.buffer).setFloat64(3, value)
    const grown = writeSize(size.value + element.length, size.length)
    if (!grown) return bytes
    const sizeAt = at + id.length
    const out = new Uint8Array(bytes.length + element.length)
    out.set(bytes.subarray(0, sizeAt))
    out.set(grown, sizeAt)
    out.set(bytes.subarray(sizeAt + size.length, infoEnd), sizeAt + size.length)
    out.set(element, infoEnd)
    out.set(bytes.subarray(infoEnd), infoEnd + element.length)
    return out
  }
  return bytes
}
