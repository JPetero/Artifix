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

const makeId = () => crypto.randomUUID()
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

test("script to film: scenes, reading lengths, narration (13.100)", () => {
  const script = "The city never sleeps.\n\nBut tonight, Maya does something new.\n\n\nShe leaves."
  assert.deepEqual(tp.scriptScenes(script), ["The city never sleeps.", "But tonight, Maya does something new.", "She leaves."])
  assert.deepEqual(tp.scriptScenes("One. Two. Three. Four. Five."), ["One. Two.", "Three. Four.", "Five."])
  assert.deepEqual(tp.scriptScenes("   "), [])
  assert.equal(tp.readingSeconds("a b"), 3, "never shorter than a clip")
  assert.equal(tp.readingSeconds("word ".repeat(20)), 8)
  assert.equal(tp.readingSeconds("word ".repeat(100)), 15, "never longer than a clip")
  const film = tp.filmFromScript(script, picks, makeId, 40)
  assert.equal(film.clips.length, 3)
  assert.equal(film.clips[1].narration, "But tonight, Maya does something new.")
  assert.match(film.clips[0].scene, /^Maya: /)
  assert.equal(film.clips[0].characterId, MAYA)
  assert.equal(film.clips[0].continueFromPrevious, false)
  assert.equal(tp.filmFromScript("A.\n\nB.\n\nC.", none, makeId, 2).clips.length, 2, "capped at the film's clip limit")
  const check = films.validateFilm({ title: "x", aspect: "9:16", ...film })
  assert.equal(check.ok, true, check.error)
})

test("your own film as a template: same structure, new ids, no made files", () => {
  const cast = makeId()
  const product = makeId()
  const source = {
    title: "Launch", aspect: "9:16", styleId: "cinematic", voiceId: "abcdefgh12", musicPrompt: "Warm beat",
    musicUrl: "https://m.example.com/m.mp3",
    texts: [{ id: makeId(), text: "Hi", start: 0, end: 2, position: "top", style: "title" }],
    audio: { musicVolume: 0.5, duck: false }, grade: { brightness: 1.1, contrast: 1, saturation: 1, warmth: 0.2 }, platform: "tiktok",
    clips: [
      { ...films.emptyClip(makeId()), scene: "She smiles", motion: "Push in", duration: 4, characterId: cast, productIds: [product],
        frameUrl: "https://m.example.com/f.png", videoUrl: "https://m.example.com/v.mp4", narration: "Hello.", narrationUrl: "https://m.example.com/n.mp3",
        trimStart: 1, trimEnd: 3, transition: "whip", still: "zoom-in" },
    ],
  }
  const copy = tp.filmAsTemplate(source, makeId)
  const [clip] = copy.clips
  assert.notEqual(clip.id, source.clips[0].id)
  assert.notEqual(copy.texts[0].id, source.texts[0].id)
  assert.equal(clip.scene, "She smiles")
  assert.equal(clip.characterId, cast)
  assert.deepEqual(clip.productIds, [product])
  assert.equal(clip.transition, "whip")
  assert.equal(clip.still, "zoom-in")
  assert.equal(clip.narration, "Hello.")
  for (const key of ["frameUrl", "videoUrl", "narrationUrl"]) assert.equal(clip[key], null, key)
  assert.equal(clip.trimStart, 0)
  assert.equal(clip.trimEnd, null)
  assert.equal(copy.musicUrl, null)
  assert.equal(copy.platform, "tiktok")
  assert.equal(copy.grade.warmth, 0.2)
  assert.ok(!("title" in copy))
  // The copy is a valid film, and the source is untouched.
  assert.ok(films.validateFilm({ title: "New", ...copy }).ok)
  copy.clips[0].productIds.push(makeId())
  assert.equal(source.clips[0].productIds.length, 1)
  assert.equal(source.clips[0].videoUrl, "https://m.example.com/v.mp4")
})
