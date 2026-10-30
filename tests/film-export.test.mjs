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

test("clip fades: a quarter second in and out at the joins (13.85)", async () => {
  const ex = await import("../lib/films/export.ts")
  assert.equal(ex.clipFade(0, 5), 0)
  assert.equal(ex.clipFade(0.125, 5), 0.5)
  assert.equal(ex.clipFade(2.5, 5), 1)
  assert.equal(ex.clipFade(5, 5), 0)
  assert.equal(ex.clipFade(0.25, 0.8), 1, "short clips fade over a quarter of their length")
  assert.equal(ex.clipFade(1, Number.NaN), 1, "unknown duration: no fade")
})

test("export sizes: 720p, 1080p and 4K per shape; the browser stops at 1080p (13.128)", () => {

  assert.deepEqual(ex.exportSize("16:9", "720p"), ex.EXPORT_SIZES["16:9"])
  assert.deepEqual(ex.exportSize("9:16", "720p"), ex.EXPORT_SIZES["9:16"])
  assert.deepEqual(ex.exportSize("1:1", "720p"), ex.EXPORT_SIZES["1:1"])
  assert.deepEqual(ex.exportSize("16:9", "1080p"), { width: 1920, height: 1080 })
  assert.deepEqual(ex.exportSize("9:16", "4k"), { width: 2160, height: 3840 })
  assert.deepEqual(ex.exportSize("1:1", "4k"), { width: 2880, height: 2880 })
  for (const q of ex.EXPORT_QUALITIES)
    for (const a of ["16:9", "9:16", "1:1"]) {
      const { width, height } = ex.exportSize(a, q)
      assert.ok(width % 2 === 0 && height % 2 === 0 && Math.max(width, height) <= 3840, `${a} ${q}`)
    }
  assert.equal(ex.browserCanExport("1080p"), true)
  assert.equal(ex.browserCanExport("4k"), false)
  assert.ok(ex.exportBitrate("1080p") > ex.exportBitrate("720p"))
})
