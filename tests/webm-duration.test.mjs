import assert from "node:assert/strict"
import { test } from "node:test"

import { registerTsResolver } from "./catalog-harness.mjs"

// Decision 13.105: the WebM export gets a duration.

registerTsResolver()
const { setWebmDuration } = await import("../lib/films/webm-duration.ts")

const vint = (n, len) => { const b = []; for (let i = len - 1; i >= 0; i--) b[i] = (n >> (8 * (len - 1 - i))) & 0xff; b[0] |= 0x80 >> (len - 1); return b }
const el = (id, body, len = 1) => [...id, ...vint(body.length, len), ...body]
const header = el([0x1a, 0x45, 0xdf, 0xa3], el([0x42, 0x82], [0x77, 0x65, 0x62, 0x6d]))
const scale = el([0x2a, 0xd7, 0xb1], [0x0f, 0x42, 0x40]) // 1 000 000
const unknown = [0x01, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff]
const cluster = el([0x1f, 0x43, 0xb6, 0x75], [0xe7, 0x81, 0x00])

const findDuration = (bytes) => {
  for (let i = 0; i < bytes.length - 10; i++)
    if (bytes[i] === 0x44 && bytes[i + 1] === 0x89 && bytes[i + 2] === 0x88)
      return new DataView(bytes.buffer, bytes.byteOffset + i + 3, 8).getFloat64(0)
  return null
}

test("inserts a Duration into Info, growing its size, the rest intact", () => {
  const info = el([0x15, 0x49, 0xa9, 0x66], scale, 2)
  const file = new Uint8Array([...header, 0x18, 0x53, 0x80, 0x67, ...unknown, ...info, ...cluster])
  const out = setWebmDuration(file, 12_345)
  assert.equal(out.length, file.length + 11)
  assert.equal(findDuration(out), 12_345)
  assert.deepEqual([...out.slice(-cluster.length)], cluster)
  // Info's size grew by 11 (2-byte size kept).
  const at = header.length + 12 + 4
  assert.equal(((out[at] & 0x3f) << 8) | out[at + 1], scale.length + 11)
})

test("overwrites an existing Duration; leaves odd files alone", () => {
  const info = el([0x15, 0x49, 0xa9, 0x66], [...scale, 0x44, 0x89, 0x88, 0, 0, 0, 0, 0, 0, 0, 0])
  const file = new Uint8Array([...header, 0x18, 0x53, 0x80, 0x67, ...unknown, ...info])
  const out = setWebmDuration(file, 2000)
  assert.equal(out.length, file.length)
  assert.equal(findDuration(out), 2000)
  assert.equal(setWebmDuration(new Uint8Array([1, 2, 3]), 1000).length, 3)
  assert.equal(setWebmDuration(file, 0), file)
  // A Segment of known size is not grown.
  const sized = new Uint8Array([...header, ...el([0x18, 0x53, 0x80, 0x67], el([0x15, 0x49, 0xa9, 0x66], scale))])
  assert.equal(setWebmDuration(sized, 1000), sized)
})
