import assert from "node:assert/strict"
import { test } from "node:test"

import { registerTsResolver } from "./catalog-harness.mjs"

// Decision 13.96: film templates fill an empty film with valid clips,
// captions, style and music brief, with the user's Cast picks written in.

registerTsResolver()
const tp = await import("../lib/films/templates.ts")
const films = await import("../lib/films/model.ts")
const tl = await import("../lib/films/timeline.ts")
const styles = await import("../lib/cast/styles.ts")
const { resolvePlane } = await import("../generation/to-platform.ts")

let n = 10
const makeId = () => `1f0c7a52-2b1d-4c1e-9d55-3f1b5f0a2c${String(n++).padStart(2, "0")}`
const MAYA = "2a0c7a52-2b1d-4c1e-9d55-3f1b5f0a2c01"
const SERUM = "2a0c7a52-2b1d-4c1e-9d55-3f1b5f0a2c02"
const ROOF = "2a0c7a52-2b1d-4c1e-9d55-3f1b5f0a2c03"
const picks = { character: { id: MAYA, name: "Maya" }, product: { id: SERUM, name: "Glow Serum" }, place: { id: ROOF, name: "Lisbon" } }
const none = { character: null, product: null, place: null }

test("every template makes a valid film with or without picks", () => {
  assert.ok(tp.FILM_TEMPLATES.length >= 5)
  const ids = new Set()
  for (const template of tp.FILM_TEMPLATES) {
    assert.ok(!ids.has(template.id)); ids.add(template.id)
    assert.ok(template.styleId === null || styles.getStyle(template.styleId), template.id)
    for (const choice of [picks, none]) {
      const filled = tp.applyTemplate(template, choice, makeId)
      const check = films.validateFilm({ title: template.name, ...filled, voiceId: null, musicUrl: null, audio: tl.DEFAULT_AUDIO_MIX })
      assert.equal(check.ok, true, `${template.id}: ${check.error}`)
      for (const clip of filled.clips) assert.doesNotMatch(clip.scene + clip.narration, /\{\w+\}/, "every slot filled")
      for (const text of filled.texts) assert.doesNotMatch(text.text, /\{\w+\}/)
    }
  }
})

test("captions sit inside the template's film length", () => {
  for (const template of tp.FILM_TEMPLATES) {
    const filled = tp.applyTemplate(template, picks, makeId)
    const { total } = tl.layoutTimeline(filled.clips.map((c) => ({ ...c, videoUrl: "v" })))
    for (const text of filled.texts) assert.ok(text.end <= total + 0.6, `${template.id}: "${text.text}" ends at ${text.end} of ${total}`)
  }
})

test("picks go into the Cast slots and the words", () => {
  const filled = tp.applyTemplate(tp.getTemplate("product-ad"), picks, makeId)
  assert.match(filled.clips[0].scene, /Maya .* Glow Serum/)
  assert.deepEqual(filled.clips[1].productIds, [SERUM])
  assert.equal(filled.clips[0].characterId, MAYA)
  assert.equal(filled.clips[0].continueFromPrevious, false)
  assert.equal(filled.clips[1].continueFromPrevious, true)
  assert.equal(filled.clips[3].still, "zoom-in")
  const travel = tp.applyTemplate(tp.getTemplate("travel-reel"), picks, makeId)
  assert.equal(travel.clips[0].locationId, ROOF)
  assert.equal(travel.texts[0].text, "Lisbon")
  assert.equal(tp.fillSlots("{place} at night", none), "The place at night")
})

test("template clips build valid frame requests", () => {
  const cast = [
    { id: MAYA, updatedAt: 0, kind: "character", name: "Maya", description: "", traits: {}, images: [{ url: "https://m.example.com/f.png", label: "" }], looks: [] },
    { id: SERUM, updatedAt: 0, kind: "product", name: "Glow Serum", description: "", traits: {}, images: [{ url: "https://m.example.com/p.png", label: "" }], looks: [] },
    { id: ROOF, updatedAt: 0, kind: "location", name: "Lisbon", description: "", traits: {}, images: [{ url: "https://m.example.com/l.png", label: "" }], looks: [] },
  ]
  for (const template of tp.FILM_TEMPLATES) {
    const filled = tp.applyTemplate(template, picks, makeId)
    const plane = films.framePlane(filled.clips[0], cast, null, { aspectRatio: template.aspect, imageSize: "1K" }, styles.getStyle(template.styleId))
    assert.ok(!("error" in plane), `${template.id}: ${plane.error}`)
    assert.doesNotThrow(() => resolvePlane(plane), template.id)
  }
})
