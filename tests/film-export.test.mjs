import assert from "node:assert/strict"
import { test } from "node:test"

import { registerTsResolver } from "./catalog-harness.mjs"

// Decision 13.82: the browser film export's pure helpers.

registerTsResolver()
const ex = await import("../lib/films/export.ts")

test("MP4 first, then WebM; none when nothing records", () => {
  assert.equal(ex.pickExportType(() => true), ex.EXPORT_TYPES[0])
  assert.equal(ex.pickExportType((t) => t.startsWith("video/webm")), "video/webm;codecs=vp9,opus")
  assert.equal(ex.pickExportType(() => false), null)
})

test("only MP4 can be saved to the library", () => {
  assert.equal(ex.canSaveExport("video/mp4"), true)
  assert.equal(ex.canSaveExport("video/webm"), false)
  assert.equal(ex.exportFileName("Maya's Rainy Night!", "video/mp4;codecs=avc1"), "mayas-rainy-night.mp4")
  assert.equal(ex.exportFileName("  ", "video/webm"), "film.webm")
})

test("frames are letterboxed, never stretched or cropped", () => {
  assert.deepEqual(ex.containRect({ width: 1280, height: 704 }, { width: 720, height: 1280 }), { x: 0, y: 442, width: 720, height: 396 })
  assert.deepEqual(ex.containRect({ width: 704, height: 1280 }, { width: 720, height: 1280 }), { x: 8, y: 0, width: 704, height: 1280 })
  assert.deepEqual(ex.containRect({ width: 0, height: 0 }, { width: 720, height: 1280 }), { x: 0, y: 0, width: 720, height: 1280 })
})
