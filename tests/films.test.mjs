import assert from "node:assert/strict"
import { test } from "node:test"

import { registerTsResolver } from "./catalog-harness.mjs"

// Decision 13.79: Video Studio films' pure rules (validation, durations,
// playback order) and the frame and clip planes, checked against the
// real catalog.

registerTsResolver()
const films = await import("../lib/films/model.ts")
const { filmSchema } = await import("../lib/db/schemas.ts")
const { resolvePlane } = await import("../generation/to-platform.ts")

const IMG = (n) => `https://media.example.com/u/user/outputs/${n}.png`
const VID = (n) => `https://media.example.com/u/user/outputs/${n}.mp4`
const ids = Array.from({ length: 6 }, (_, i) => `1f0c7a52-2b1d-4c1e-9d55-3f1b5f0a2c1${i}`)
const [C1, C2, MAYA, ROOF, SERUM, LOOK] = ids

const maya = {
  id: MAYA, updatedAt: 0, kind: "character", name: "Maya", description: "", traits: { hair: "red" },
  images: [{ url: IMG("face"), label: "" }],
  looks: [{ id: LOOK, name: "Gala", outfit: "red dress", outfitId: null, images: [{ url: IMG("gala"), label: "" }] }],
}
const roof = { id: ROOF, updatedAt: 0, kind: "location", name: "Rooftop", description: "", traits: {}, images: [{ url: IMG("roof"), label: "" }], looks: [] }
const serum = { id: SERUM, updatedAt: 0, kind: "product", name: "Serum", description: "", traits: {}, images: [{ url: IMG("serum"), label: "" }], looks: [] }
const CAST = [maya, roof, serum]
const SETTINGS = { aspectRatio: "9:16", imageSize: "1K" }

function clip(id, overrides = {}) {
  return { ...films.emptyClip(id), scene: "She looks up at the hotel", ...overrides }
}

test("titles and aspects are checked; durations are clamped", () => {
  assert.equal(films.validateFilm({ title: "", aspect: "9:16", clips: [] }).ok, false)
  assert.equal(films.validateFilm({ title: "Night", aspect: "4:3", clips: [] }).ok, false)
  const check = films.validateFilm({ title: " Night ", aspect: "16:9", clips: [clip(C1, { duration: 99 }), clip(C2, { duration: 1, continueFromPrevious: true })] })
  assert.equal(check.ok, true)
  assert.equal(check.value.title, "Night")
  assert.deepEqual(check.value.clips.map((c) => c.duration), [films.MAX_DURATION, films.MIN_DURATION])
  const now = new Date()
  assert.equal(filmSchema.safeParse({ ...check.value, _id: C1, userId: "u", createdAt: now, updatedAt: now }).success, true)
})

test("the first clip never continues; bad ids become null; duplicates are refused", () => {
  const check = films.validateFilm({ title: "x", aspect: "9:16", clips: [clip(C1, { continueFromPrevious: true, characterId: "nope", lookId: LOOK })] })
  assert.equal(check.value.clips[0].continueFromPrevious, false)
  assert.equal(check.value.clips[0].characterId, null)
  assert.equal(check.value.clips[0].lookId, null, "a look needs its character")
  assert.equal(films.validateFilm({ title: "x", aspect: "9:16", clips: [clip(C1), clip(C1)] }).ok, false)
  const tooMany = Array.from({ length: films.MAX_CLIPS + 1 }, () => clip(crypto.randomUUID()))
  assert.equal(films.validateFilm({ title: "x", aspect: "9:16", clips: tooMany }).ok, false)
})

test("a new clip follows the previous one's cast and continues from it", () => {
  const first = clip(C1, { characterId: MAYA, lookId: LOOK, locationId: ROOF })
  const next = films.emptyClip(C2, first)
  assert.equal(next.characterId, MAYA)
  assert.equal(next.lookId, LOOK)
  assert.equal(next.continueFromPrevious, true)
  assert.equal(films.emptyClip(C1).continueFromPrevious, false)
})

test("a frame with a character is a Cast shot", () => {
  const plane = films.framePlane(clip(C1, { characterId: MAYA, lookId: LOOK, locationId: ROOF, productIds: [SERUM] }), CAST, null, SETTINGS)
  assert.deepEqual(plane.media.reference.map((m) => m.url), [IMG("gala"), IMG("face"), IMG("roof"), IMG("serum")])
  assert.equal(plane.settings.aspectRatio, "9:16")
  assert.doesNotThrow(() => resolvePlane(plane))
})

test("continuing puts the previous frame first", () => {
  const previous = clip(C1, { frameUrl: IMG("prev") })
  const plane = films.framePlane(clip(C2, { characterId: MAYA, continueFromPrevious: true }), CAST, previous, SETTINGS)
  assert.equal(plane.media.reference[0].url, IMG("prev"))
  assert.match(plane.prompt.text, /Continue directly/)
  assert.doesNotThrow(() => resolvePlane(plane))
  const fresh = films.framePlane(clip(C2, { characterId: MAYA, continueFromPrevious: false }), CAST, previous, SETTINGS)
  assert.notEqual(fresh.media.reference[0].url, IMG("prev"))
})

test("a frame without a character, and the errors", () => {
  const plane = films.framePlane(clip(C1, { locationId: ROOF }), CAST, null, SETTINGS)
  assert.deepEqual(plane.media.reference.map((m) => m.url), [IMG("roof")])
  assert.doesNotThrow(() => resolvePlane(plane))
  assert.match(films.framePlane(clip(C1, { scene: "" }), CAST, null, SETTINGS).error, /Describe/)
  const faceless = { ...maya, images: [], looks: [] }
  assert.match(films.framePlane(clip(C1, { characterId: MAYA }), [faceless], null, SETTINGS).error, /no images/)
})

test("a clip animates its frame for its duration", () => {
  assert.match(films.clipPlane(clip(C1)).error, /frame first/)
  const plane = films.clipPlane(clip(C1, { frameUrl: IMG("f"), duration: 8, motion: "slow push-in" }))
  assert.equal(plane.media.start[0].url, IMG("f"))
  assert.equal(plane.settings.duration, 8)
  assert.match(plane.prompt.text, /slow push-in/)
  assert.doesNotThrow(() => resolvePlane(plane))
})

test("the player plays finished clips in order; lengths add up", () => {
  const film = { title: "x", aspect: "9:16", clips: [clip(C1, { videoUrl: VID(1), duration: 5 }), clip(C2, { duration: 7 })] }
  assert.deepEqual(films.playableClips(film).map((c) => c.id), [C1])
  assert.equal(films.filmSeconds(film), 12)
  assert.equal(films.filmSeconds(film, true), 5)
})

test("narration and music: voice ids checked, music fits the film", () => {
  const check = films.validateFilm({ title: "x", aspect: "9:16", voiceId: "21m00Tcm4TlvDq8ikWAM", musicPrompt: " lo-fi ", clips: [clip(C1, { narration: " Once. " })] })
  assert.equal(check.value.voiceId, "21m00Tcm4TlvDq8ikWAM")
  assert.equal(check.value.musicPrompt, "lo-fi")
  assert.equal(check.value.clips[0].narration, "Once.")
  assert.equal(films.validateFilm({ title: "x", aspect: "9:16", voiceId: "bad id!", clips: [] }).value.voiceId, null)
  assert.equal(films.validateFilm({ title: "x", aspect: "9:16", clips: [clip(C1, { narration: "x".repeat(films.NARRATION_MAX + 1) })] }).ok, false)

  assert.match(films.narrationPlane(clip(C1, { narration: "Hi" }), null).error, /voice/)
  assert.match(films.narrationPlane(clip(C1), "21m00Tcm4TlvDq8ikWAM").error, /line/)
  const voice = films.narrationPlane(clip(C1, { narration: "Hi there." }), "21m00Tcm4TlvDq8ikWAM")
  assert.equal(voice.model, "elevenlabs-tts")
  assert.doesNotThrow(() => resolvePlane(voice))

  const film = { ...check.value, clips: [clip(C1, { duration: 15 }), clip(C2, { duration: 10 })] }
  const music = films.musicPlane(film)
  assert.equal(music.settings.duration, 25)
  assert.equal(music.settings.instrumental, true)
  assert.doesNotThrow(() => resolvePlane(music))
  assert.match(films.musicPlane({ ...film, musicPrompt: "" }).error, /Describe/)
})

test("fill a gap: a short linking shot that keeps the Cast and continues", () => {
  const uuid = () => crypto.randomUUID()
  const product = uuid()
  const a = { ...films.emptyClip(uuid()), scene: "Maya steps out of a taxi.", characterId: uuid(), lookId: uuid(), productIds: [product] }
  const b = { ...films.emptyClip(uuid(), a), scene: "She walks into the hotel lobby!", productIds: [product, uuid()] }
  const bridge = films.bridgeClip(uuid(), a, b)
  assert.match(bridge.scene, /Just before: Maya steps out of a taxi\. Just after: She walks into the hotel lobby\. Show what happens in between\./)
  assert.equal(bridge.characterId, a.characterId)
  assert.equal(bridge.lookId, a.lookId)
  assert.equal(bridge.productIds.length, 2)
  assert.equal(bridge.continueFromPrevious, true)
  assert.equal(bridge.frameUrl, null)
  assert.equal(bridge.videoUrl, null)

  const clips = films.insertBridge([a, b], 0, bridge.id)
  assert.deepEqual(clips.map((c) => c.id), [a.id, clips[1].id, b.id])
  assert.equal(films.insertBridge([a, b], 1, uuid()).length, 2, "no clip after the last")
  const full = Array.from({ length: 40 }, () => films.emptyClip(uuid()))
  assert.equal(films.insertBridge(full, 0, uuid()).length, 40, "the clip limit holds")
  const film = { title: "T", aspect: "16:9", styleId: null, voiceId: null, musicPrompt: "", musicUrl: null, clips }
  const checked = films.validateFilm({ ...film })
  assert.ok(checked.ok || !/clip/i.test(checked.error), checked.error)
})

test("film cards: first frame, clips made of all, planned length (13.136)", () => {
  const uuid = () => crypto.randomUUID()
  const a = { ...films.emptyClip(uuid()), duration: 4, frameUrl: null }
  const b = { ...films.emptyClip(uuid()), duration: 5.4, frameUrl: "https://m.example.com/f.png", videoUrl: "https://m.example.com/v.mp4" }
  const c = { ...films.emptyClip(uuid()), duration: 3, frameUrl: "https://m.example.com/g.png", still: "zoom-in" }
  assert.deepEqual(films.filmSummary({ title: "T", aspect: "9:16", clips: [a, b, c] }), { thumb: "https://m.example.com/f.png", made: 2, total: 3, seconds: 12 })
  assert.deepEqual(films.filmSummary({ title: "T", aspect: "9:16", clips: [] }), { thumb: null, made: 0, total: 0, seconds: 0 })
})
