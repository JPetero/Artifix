import assert from "node:assert/strict"
import { existsSync, readFileSync } from "node:fs"
import { test } from "node:test"
import { fileURLToPath } from "node:url"

import { assertValidRequest, resolveWorkflow } from "./catalog-harness.mjs"

// Studios (decision 13.32): every studio form builds planes the catalog
// accepts (schema-valid bodies through the same mappers the server uses),
// every choice it offers is a documented value, and its copy is our own.

const root = new URL("../", import.meta.url)
const path = (relative) => fileURLToPath(new URL(relative, root))

const { MODELS, getModel } = await import("../generation/catalog/index.ts")
const { STUDIOS, getStudio, studioHref } = await import("../lib/studios/registry.ts")
const plane = await import("../lib/studios/plane.ts")
const shot = await import("../lib/studios/shot-director.ts")
const ads = await import("../lib/studios/ad-lab.ts")
const persona = await import("../lib/studios/persona.ts")
const roll = await import("../lib/studios/photo-roll.ts")
const recast = await import("../lib/studios/recast.ts")
const nav = await import("../lib/site/nav.ts")

const image = (n) => ({ id: `img-${n}`, url: `https://cdn.example.com/s/img-${n}.png`, kind: "image" })
const video = (n) => ({ id: `vid-${n}`, url: `https://cdn.example.com/s/vid-${n}.mp4`, kind: "video" })
const UUID = "0b9a3f8e-4c2d-4e5f-9a1b-2c3d4e5f6a7b"

/** Asserts a build is runnable and every plane is a valid request. Returns the workflow ids. */
function valid(build, label) {
  assert.equal(build.error, null, `${label}: ${build.error}`)
  assert.ok(build.runs.length > 0, label)
  return build.runs.map((run) => {
    const entry = getModel(run.plane.model)
    const request = assertValidRequest(entry, run.plane)
    assert.ok(request.path, label)
    return resolveWorkflow(entry, run.plane).id
  })
}

// Studio copy may name catalog models it runs on, but never another
// product's studios (brief §1d).
const FOREIGN = /higgsfield|katana|content factory|ai influencer|cinema studio|marketing studio|photodump|fashion factory|genjutsu|ads studio|faceless|shorts studio|lipsync studio|jutsu/i

test("the registry lists five studios with our own names over public catalog models", () => {
  assert.deepEqual(
    STUDIOS.map((studio) => studio.slug),
    ["shot-director", "ad-lab", "persona-builder", "photo-roll", "recast"]
  )
  const ids = new Set(MODELS.map((model) => model.id))
  for (const studio of STUDIOS) {
    for (const model of studio.models) assert.ok(ids.has(model), `${studio.slug}: ${model} is public`)
    const copy = [studio.name, studio.tagline, studio.explainer, ...studio.steps.flatMap((s) => [s.title, s.body])]
    for (const text of copy) assert.doesNotMatch(text, FOREIGN, `${studio.slug}: ${text}`)
    assert.equal(getStudio(studio.slug), studio)
    assert.ok(existsSync(path("app/(app)/studios/[slug]/page.tsx")))
    assert.equal(studioHref(studio.slug), `/studios/${studio.slug}`)
  }
  assert.equal(getStudio("katana"), undefined)
  assert.ok(existsSync(path("app/(app)/studios/page.tsx")))
})

test("Studios is a top-level nav item and its pages match it", () => {
  const item = nav.NAV_ITEMS.find((entry) => entry.id === "studios")
  assert.ok(item)
  assert.equal(item.href, "/studios")
  assert.equal(nav.activeNavItem("/studios"), "studios")
  assert.equal(nav.activeNavItem("/studios/recast"), "studios")
})

test("studio sources name no endpoint path and no foreign studio in UI strings", () => {
  for (const file of ["shot-director", "ad-lab", "persona", "photo-roll", "recast"]) {
    const source = readFileSync(path(`lib/studios/${file}.ts`), "utf8")
    // Paths come from the catalog only.
    assert.doesNotMatch(source, /path:\s*"/, file)
    assert.doesNotMatch(source, /higgsfield\/|kling-video\/|marketing-studio\//, file)
  }
})

test("Shot Director: one directed shot on Cinema Studio 4.0, text and references", () => {
  assert.match(shot.buildShot(shot.initialShotForm()).error, /scene/)
  const text = { ...shot.initialShotForm(), scene: "A detective lights a cigarette in the rain" }
  assert.deepEqual(valid(shot.buildShot(text), "text"), ["text-to-video"])
  for (const recipe of shot.SHOT_RECIPES) {
    const form = { ...text, direction: recipe.direction, references: [image(1), image(2)] }
    assert.deepEqual(valid(shot.buildShot(form), recipe.id), ["reference-to-video"])
    const body = assertValidRequest(getModel("cinema-studio-4"), shot.buildShot(form).runs[0].plane).body
    for (const [key, value] of Object.entries(recipe.direction)) {
      const field = key.replace(/[A-Z]/g, (c) => `_${c.toLowerCase()}`)
      assert.equal(body[field], value, `${recipe.id}.${key}`)
    }
  }
  // Auto leaves the creative fields out.
  const body = assertValidRequest(getModel("cinema-studio-4"), shot.buildShot(text).runs[0].plane).body
  assert.equal(body.camera_model, undefined)
})

test("Shot Director: a Kling 3.0 multi-shot sequence, with or without a start frame", () => {
  const empty = shot.initialSequenceForm()
  assert.match(shot.buildSequence(empty).error, /Shot 1/)
  const form = {
    ...empty,
    shots: [
      { prompt: "Wide: a lighthouse in a storm", duration: 4 },
      { prompt: "Close: the keeper's hands on the lamp", duration: 3 },
      { prompt: "Aerial: the beam sweeps the sea", duration: 5 },
    ],
  }
  assert.deepEqual(valid(shot.buildSequence(form), "t2v"), ["std-text-to-video"])
  const request = assertValidRequest(getModel("kling-3"), shot.buildSequence(form).runs[0].plane)
  assert.equal(request.body.multi_shots, true)
  assert.equal(request.body.multi_prompt.length, 3)
  assert.equal(request.body.duration, 12)
  assert.match(request.body.prompt, /lighthouse.*Then/)
  const framed = { ...form, tier: "pro", startFrame: image(1), summary: "A storm at a lighthouse" }
  assert.deepEqual(valid(shot.buildSequence(framed), "i2v"), ["pro-image-to-video"])
})

test("Ad Lab: Ads Studio concepts and Marketing Studio Image shoots", () => {
  assert.match(ads.buildConcepts(ads.initialConceptsForm()).error, /product/)
  const concepts = {
    ...ads.initialConceptsForm(),
    brief: "Cold brew coffee in a can, bold and fun",
    niche: "Beverages",
    audience: "Commuters 20-35",
    language: "English",
    count: 8,
    products: [image(1), image(2)],
  }
  assert.deepEqual(valid(ads.buildConcepts(concepts), "concepts"), ["generate"])
  const body = assertValidRequest(getModel("ads-studio"), ads.buildConcepts(concepts).runs[0].plane).body
  assert.equal(body.batch_size, 8)
  assert.equal(body.target_audience, "Commuters 20-35")

  assert.match(ads.buildShoot(ads.initialShootForm()).error, /photo/)
  for (const style of ads.SHOOT_STYLES) {
    const form = { ...ads.initialShootForm(), style: style.id, product: "a ceramic mug", products: [image(1)], person: image(2) }
    assert.deepEqual(valid(ads.buildShoot(form), style.id), ["flare"])
    assert.match(ads.shootPrompt(form), /ceramic mug/)
  }
  for (const version of ["flare", "sunburst", "alpha"]) {
    const preset = { ...ads.initialShootForm(), version, presetId: UUID, products: [image(1), image(3)], person: image(2) }
    assert.deepEqual(valid(ads.buildShoot(preset), version), [`${version}-preset`])
    const sent = assertValidRequest(getModel("marketing-studio-image"), ads.buildShoot(preset).runs[0].plane).body
    assert.equal(sent.image_urls.length, 2, "preset mode: product first, person second")
  }
})

test("Persona Builder: sheet, scene shots and motion", () => {
  assert.deepEqual(valid(persona.buildSheet(persona.initialSheetForm()), "blank sheet"), ["character-sheet"])
  const sheet = { characterType: "cats", brief: "A sleepy orange cat who loves jazz", photo: image(1) }
  assert.deepEqual(valid(persona.buildSheet(sheet), "sheet"), ["character-sheet"])

  assert.match(persona.buildPersonaShots(persona.initialPersonaShotsForm()).error, /character/)
  const shots = {
    ...persona.initialPersonaShotsForm(),
    character: image(1),
    scenes: [persona.PERSONA_SCENE_IDEAS[0], "", persona.PERSONA_SCENE_IDEAS[1]],
    batchSize: "4",
    styleId: UUID,
  }
  assert.deepEqual(valid(persona.buildPersonaShots(shots), "shots"), ["image-to-image", "image-to-image"])
  const tooMany = { ...shots, scenes: persona.PERSONA_SCENE_IDEAS.slice(0, persona.MAX_PERSONA_SCENES + 1) }
  assert.match(persona.buildPersonaShots(tooMany).error, /at most/)

  const motion = persona.initialPersonaMotionForm()
  assert.match(persona.buildPersonaMotion({ ...motion, character: image(1) }).error, /motion/)
  assert.deepEqual(valid(persona.buildPersonaMotion({ ...motion, character: image(1), motion: video(1) }), "motion"), ["std"])
})

test("Photo Roll: every engine, one seed for the whole roll", () => {
  const base = { ...roll.initialRollForm(424242), subject: "A young chef with a red bandana", scenes: roll.SCENE_PACKS[0].scenes }
  const describe = valid(roll.buildRoll(base), "describe")
  assert.equal(describe.length, 4)
  const seeds = roll.buildRoll(base).runs.map((run) => assertValidRequest(getModel(run.plane.model), run.plane).body.seed)
  assert.deepEqual(new Set(seeds), new Set([424242]))

  const photo = roll.withEngine({ ...base, photo: image(1), perScene: "4", styleId: UUID }, "photo")
  assert.deepEqual(new Set(valid(roll.buildRoll(photo), "photo")), new Set(["image-to-image"]))
  assert.match(roll.buildRoll({ ...photo, photo: null }).error, /photo/)

  const draft = roll.withEngine({ ...base, aspectRatio: "2:3" }, "draft")
  assert.deepEqual(new Set(valid(roll.buildRoll(draft), "draft")), new Set(["text-to-image"]))
  assert.equal(roll.withEngine({ ...base, aspectRatio: "21:9" }, "describe").aspectRatio, "1:1")
  for (const pack of roll.SCENE_PACKS) assert.ok(pack.scenes.length <= roll.MAX_ROLL_SCENES)
  assert.match(roll.buildRoll({ ...base, subject: " " }).error, /Describe/)
})

test("Recast: Genjutsu motion transfer, object swap, restyle, and Kling Motion Control", () => {
  const base = recast.initialRecastForm()
  assert.match(recast.buildRecast(base).error, /reference video/)
  const withSource = { ...base, source: video(1) }
  assert.match(recast.buildRecast(withSource).error, /cast/)
  const cast = [image(1), image(2), image(3)]
  assert.deepEqual(valid(recast.buildRecast({ ...withSource, cast }), "mt"), ["motion-transfer"])
  assert.deepEqual(valid(recast.buildRecast({ ...withSource, mode: "object-swap", cast, instructions: "swap the can" }), "os"), ["object-swap"])
  assert.match(recast.buildRecast({ ...withSource, mode: "restyle" }).error, /preset/)
  assert.deepEqual(valid(recast.buildRecast({ ...withSource, mode: "restyle", presetId: UUID }), "restyle"), ["restyle"])
  assert.deepEqual(valid(recast.buildRecast({ ...withSource, mode: "move", cast: [image(1)], tier: "pro" }), "move"), ["pro"])
  assert.equal(recast.castLimit("motion-transfer"), 8)
  assert.equal(recast.castLimit("restyle"), 5)
  assert.equal(recast.castLimit("move"), 1)
  // Extra images past a mode's cap are dropped, not sent.
  const many = Array.from({ length: 10 }, (_, n) => image(n))
  const sent = assertValidRequest(getModel("genjutsu"), recast.buildRecast({ ...withSource, cast: many }).runs[0].plane).body
  assert.equal(sent.image_urls.length, 8)
})

test("checkPlane fills defaults and reports catalog errors", () => {
  const ok = plane.checkPlane(plane.makePlane({ model: "z-image-turbo", prompt: " a cat ", settings: {} }))
  assert.equal(ok.error, null)
  assert.equal(ok.plane.prompt.text, "a cat")
  assert.equal(ok.plane.settings.aspectRatio, "1:1")
  const bad = plane.checkPlane(plane.makePlane({ model: "z-image-turbo", prompt: "x".repeat(900), settings: {} }))
  assert.ok(bad.error)
  assert.equal(plane.finish([]).error, "Nothing to generate yet.")
  const seed = plane.randomSeed(() => 0.999999)
  assert.ok(seed >= 1 && seed <= 1_000_000)
})
