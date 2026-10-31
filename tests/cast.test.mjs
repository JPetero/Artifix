import assert from "node:assert/strict"
import { test } from "node:test"

import { registerTsResolver } from "./catalog-harness.mjs"

// Decision 13.78: the Cast library's pure rules (validation, prompts) and the
// planes it builds, checked against the real catalog.

registerTsResolver()
const cast = await import("../lib/cast/model.ts")
const { castMemberSchema } = await import("../lib/db/schemas.ts")
const { resolvePlane } = await import("../generation/to-platform.ts")

const IMG = (n) => `https://media.example.com/u/user/outputs/${n}.png`
const LOOK_ID = "1f0c7a52-2b1d-4c1e-9d55-3f1b5f0a2c11"
const OUTFIT_ID = "2a0c7a52-2b1d-4c1e-9d55-3f1b5f0a2c12"

function character(overrides = {}) {
  return {
    id: "3b0c7a52-2b1d-4c1e-9d55-3f1b5f0a2c13",
    updatedAt: 0,
    kind: "character",
    name: "Maya",
    description: "Freckles across the nose.",
    traits: { age: "twenties", presentation: "woman", hair: "red", hairStyle: "long wavy", eyes: "green" },
    images: [{ url: IMG(1), label: "front" }],
    looks: [],
    ...overrides,
  }
}

function member(kind, overrides = {}) {
  return {
    id: OUTFIT_ID,
    updatedAt: 0,
    kind,
    name: kind,
    description: "",
    traits: {},
    images: [],
    looks: [],
    ...overrides,
  }
}

test("names are required, one line, at most 60 characters", () => {
  assert.equal(cast.validateName("  Maya \n Rose ").ok, true)
  assert.equal(cast.validateName("  Maya \n Rose ").value, "Maya Rose")
  assert.equal(cast.validateName("").ok, false)
  assert.equal(cast.validateName("x".repeat(61)).ok, false)
  assert.equal(cast.validateName(42).ok, false)
})

test("a character keeps known traits and valid looks", () => {
  const check = cast.validateCastMember({
    ...character(),
    traits: { age: "twenties", eyes: "" },
    looks: [{ id: LOOK_ID, name: "Café", outfit: "Cream sweater", outfitId: OUTFIT_ID, images: [{ url: IMG(2), label: "" }] }],
  })
  assert.equal(check.ok, true)
  assert.deepEqual(check.value.traits, { age: "twenties" })
  assert.equal(check.value.looks[0].outfitId, OUTFIT_ID)
  assert.equal(castMemberSchema.safeParse({ ...check.value, _id: LOOK_ID, userId: "u1", createdAt: new Date(), updatedAt: new Date() }).success, true)
})

test("unknown traits, bad looks and too many images are refused", () => {
  assert.equal(cast.validateCastMember({ ...character(), traits: { mood: "happy" } }).ok, false)
  assert.equal(cast.validateCastMember({ ...character(), traits: { age: "ninety" } }).ok, false)
  assert.equal(cast.validateCastMember({ ...character(), looks: [{ id: "nope", name: "x" }] }).ok, false)
  assert.equal(cast.validateCastMember({ ...character(), looks: [{ id: LOOK_ID, name: "a" }, { id: LOOK_ID, name: "b" }] }).ok, false)
  const many = Array.from({ length: cast.MAX_IMAGES + 1 }, (_, i) => ({ url: IMG(i), label: "" }))
  assert.equal(cast.validateCastMember({ ...character(), images: many }).ok, false)
  assert.equal(cast.validateCastMember({ ...character(), kind: "robot" }).ok, false)
})

test("other kinds drop traits and looks; duplicate images collapse", () => {
  const check = cast.validateCastMember({
    ...member("location"),
    traits: { age: "twenties" },
    looks: [{ id: LOOK_ID, name: "x" }],
    images: [{ url: IMG(1), label: "a" }, { url: IMG(1), label: "b" }],
  })
  assert.equal(check.ok, true)
  assert.deepEqual(check.value.traits, {})
  assert.deepEqual(check.value.looks, [])
  assert.equal(check.value.images.length, 1)
})

test("the character description reads the traits in order", () => {
  assert.equal(
    cast.describeCharacter(character()),
    "Maya, a young woman, 25 years old, youthful face, long wavy red hair, green eyes. Freckles across the nose."
  )
  assert.match(cast.describeCharacter(character({ traits: { age: "teen (18–19)" } })), /, 19 years old/)
  assert.match(cast.describeCharacter(character({ traits: { hair: "shaved" } })), /shaved head/)
})

test("a portrait runs on the image model with the identity images", () => {
  const plane = cast.basePlane(character(), { aspectRatio: "3:4", imageSize: "1K" })
  assert.equal(plane.model, cast.CAST_IMAGE_MODEL)
  assert.equal(plane.media.reference.length, 1)
  assert.match(plane.prompt.text, /Keep the exact same face/)
  assert.doesNotThrow(() => resolvePlane(plane))
  const fresh = cast.basePlane(character({ images: [] }), { aspectRatio: "3:4", imageSize: "1K" })
  assert.equal(fresh.media.reference, undefined)
  assert.doesNotMatch(fresh.prompt.text, /Keep the exact same face/)
  assert.doesNotThrow(() => resolvePlane(fresh))
})

test("a look adds the outfit's images after the character's", () => {
  const outfit = member("outfit", { name: "Red dress", images: [{ url: IMG(9), label: "" }] })
  const look = { id: LOOK_ID, name: "Gala", outfit: "with gold heels", outfitId: OUTFIT_ID, images: [] }
  const plane = cast.lookPlane(character(), look, outfit, { aspectRatio: "3:4", imageSize: "1K" })
  assert.deepEqual(plane.media.reference.map((m) => m.url), [IMG(1), IMG(9)])
  assert.match(plane.prompt.text, /Wearing: with gold heels; Red dress/)
  assert.match(plane.prompt.text, /exact outfit/)
  assert.doesNotThrow(() => resolvePlane(plane))
})

test("a shot caps references at ten: look first, then location and products", () => {
  const imgs = (p, n) => Array.from({ length: n }, (_, i) => ({ url: IMG(`${p}${i}`), label: "" }))
  const look = { id: LOOK_ID, name: "Gala", outfit: "red dress", outfitId: null, images: imgs("look", 3) }
  const shot = {
    character: character({ images: imgs("face", 5) }),
    look,
    location: member("location", { id: "4c0c7a52-2b1d-4c1e-9d55-3f1b5f0a2c14", name: "Rooftop", images: imgs("loc", 4) }),
    products: [1, 2, 3, 4].map((n) => member("product", { id: `5d0c7a52-2b1d-4c1e-9d55-3f1b5f0a2c1${n}`, name: `P${n}`, images: imgs(`p${n}`, 2) })),
    scene: "Toasting at sunset",
  }
  const plane = cast.shotPlane(shot, { aspectRatio: "9:16", imageSize: "1K" })
  const urls = plane.media.reference.map((m) => m.url)
  assert.equal(urls.length, 9)
  assert.deepEqual(urls.slice(0, 4), [IMG("look0"), IMG("look1"), IMG("look2"), IMG("face0")])
  assert.deepEqual(urls.slice(4, 6), [IMG("loc0"), IMG("loc1")])
  assert.deepEqual(urls.slice(6), [IMG("p10"), IMG("p20"), IMG("p30")])
  assert.match(plane.prompt.text, /^Toasting at sunset\./)
  assert.match(plane.prompt.text, /Setting: Rooftop/)
  assert.doesNotMatch(plane.prompt.text, /P4/)
  assert.doesNotThrow(() => resolvePlane(plane))
})

test("make it move uses the image as the start frame", () => {
  const plane = cast.movePlane({ id: "a", url: IMG(1), kind: "image" }, "", { duration: 5 })
  assert.equal(plane.model, cast.CAST_VIDEO_MODEL)
  assert.equal(plane.media.start[0].url, IMG(1))
  assert.ok(plane.prompt.text.length > 0)
  assert.doesNotThrow(() => resolvePlane(plane))
})

test("character sheet (13.142): six views of the kept face, each resolvable", () => {
  const planes = cast.sheetPlanes(character(), { aspectRatio: "3:4", imageSize: "1K" })
  assert.equal(planes.length, 6)
  assert.deepEqual(planes.map((p) => p.label).slice(0, 3), ["Sheet: Front", "Sheet: Three-quarter", "Sheet: Profile"])
  for (const { plane } of planes) {
    assert.equal(plane.media.reference[0].url, IMG(1), "the kept face is the first reference")
    assert.match(plane.prompt.text, /plain light grey studio background/)
    assert.ok(resolvePlane(plane).ok !== false)
  }
  assert.equal(cast.PORTRAIT_OPTIONS, 4)
})

test("ages hold (13.146): a number, and young faces without the pores line", async () => {
  const t = await import("../lib/engines/prompt-tune.ts")
  const young = cast.describeCharacter(character({ traits: { age: "twenties", presentation: "woman" } }))
  assert.match(young, /a young woman, 25 years old, youthful face/)
  assert.doesNotMatch(t.enhancePhotoPrompt(`Portrait photo of ${young}.`), /pores/)
  const older = cast.describeCharacter(character({ traits: { age: "forties", presentation: "man" } }))
  assert.match(older, /a man, 45 years old/)
  assert.match(t.enhancePhotoPrompt(`Portrait photo of ${older}.`), /pores/)
})

test("outfit pictures on a shot (13.149): right after the face, with a wear line", () => {
  const dress = { id: "up-dress", url: IMG("dress"), kind: "image" }
  const plane = cast.shotPlane({ character: character(), look: null, location: null, products: [], scene: "In a garden", outfitImages: [dress] }, { aspectRatio: "3:4", imageSize: "1K" })
  assert.deepEqual(plane.media.reference.map((r) => r.url), [IMG(1), IMG("dress")])
  assert.match(plane.prompt.text, /outfit shown in the outfit pictures/)
  assert.ok(resolvePlane(plane).ok !== false)
  const plain = cast.shotPlane({ character: character(), look: null, location: null, products: [], scene: "In a garden" }, { aspectRatio: "3:4", imageSize: "1K" })
  assert.doesNotMatch(plain.prompt.text, /outfit pictures/)
})

test("candid-photo brief on reference pictures of people (13.150)", async () => {
  const t = await import("../lib/engines/prompt-tune.ts")
  assert.match(t.enhanceEditPrompt("The woman walks in a garden."), /Shot on an iPhone by a friend/)
  assert.doesNotMatch(t.enhanceEditPrompt("A red handbag on a marble table."), /iPhone/)
})

test("heritage trait (13.151): named in every character description", () => {
  const nik = character({ name: "Nikkita", traits: { age: "twenties", presentation: "woman", build: "slim", heritage: "Filipino", hair: "black", hairStyle: "long straight", eyes: "brown" } })
  assert.match(cast.describeCharacter(nik), /^Nikkita, a young slim Filipino woman, 25 years old, youthful face/)
  assert.ok(cast.CHARACTER_TRAITS.some((t) => t.key === "heritage"))
})
