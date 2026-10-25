import assert from "node:assert/strict"
import { test } from "node:test"

import {
  assertValidRequest,
  checkEntry,
  enumerateWorkflows,
  samplePlanes,
  uncoveredWorkflows,
} from "./catalog-harness.mjs"

const { default: models, seedance25, seedance25Edit } = await import(
  "../generation/catalog/models/seedance-2.5.ts"
)

test("the family file exports both picker entries", () => {
  assert.deepEqual(
    models.map((entry) => entry.id),
    ["seedance-2.5", "seedance-2.5-edit"]
  )
})

test("all 5 documented workflows are reachable", () => {
  const paths = models.flatMap((entry) =>
    enumerateWorkflows(entry).map((w) => w.path)
  )
  assert.deepEqual(paths.sort(), [
    "bytedance/seedance-2.5/image-to-video",
    "bytedance/seedance-2.5/reference-to-video",
    "bytedance/seedance-2.5/text-to-video",
    "bytedance/seedance-2.5/video-edit",
    "bytedance/seedance-2.5/video-extend",
  ])
})

for (const entry of models) {
  test(`${entry.id} matches its schemas`, () => checkEntry(entry))

  const samples = samplePlanes(entry)
  test(`${entry.id}: samples reach every workflow`, () =>
    assert.deepEqual(uncoveredWorkflows(entry, samples), []))
  for (const sample of samples)
    test(`${entry.id} ${sample.name}`, () => {
      assertValidRequest(entry, sample.plane, { workflow: sample.workflow })
    })
}

const url = (name) => `https://cdn.example.com/${name}`
const item = (role, n, kind) => ({
  id: `${role}-${n}`,
  role,
  kind,
  url: url(`${role}-${n}`),
})
const many = (role, count, kind) =>
  Array.from({ length: count }, (_, n) => item(role, n, kind))

test("defaults are the API's: 720p, high bitrate, 5 s, sound on (decision 13.12)", () => {
  const { path, body } = assertValidRequest(seedance25, {
    model: "seedance-2.5",
    prompt: { text: "A fox in snow" },
    media: {},
    settings: {},
  })
  assert.equal(path, "bytedance/seedance-2.5/text-to-video")
  assert.deepEqual(body, {
    prompt: "A fox in snow",
    duration: 5,
    resolution: "720p",
    bitrate_mode: "high",
    generate_audio: true,
    aspect_ratio: "16:9",
    output_format: "mp4",
  })
})

test("output_format and aspect_ratio are sent only where declared", () => {
  const settings = { outputFormat: "mov", aspectRatio: "9:16" }
  const i2v = assertValidRequest(seedance25, {
    model: "seedance-2.5",
    prompt: { text: "" },
    media: { start: [item("start", 0, "image")] },
    settings,
  })
  assert.ok(!("output_format" in i2v.body) && !("aspect_ratio" in i2v.body))
  const r2v = assertValidRequest(seedance25, {
    model: "seedance-2.5",
    prompt: { text: "" },
    media: { audio: [item("audio", 0, "audio")] },
    settings,
  })
  assert.equal(r2v.body.aspect_ratio, "9:16")
  assert.ok(!("output_format" in r2v.body))
})

test("1080p is offered, 4k is not", () => {
  assert.deepEqual(seedance25.settings.resolution.values, [
    "480p",
    "720p",
    "1080p",
  ])
  assert.throws(
    () =>
      assertValidRequest(seedance25, {
        model: "seedance-2.5",
        prompt: { text: "x" },
        media: {},
        settings: { resolution: "4k" },
      }),
    /resolution/i
  )
})

test("duration is a whole number from 4 to 30 and never sent to video-edit", () => {
  for (const duration of [3, 31, 4.5])
    assert.throws(
      () =>
        assertValidRequest(seedance25, {
          model: "seedance-2.5",
          prompt: { text: "x" },
          media: {},
          settings: { duration },
        }),
      /duration/i
    )
  const edit = assertValidRequest(seedance25Edit, {
    model: "seedance-2.5-edit",
    prompt: { text: "Make it snow" },
    media: { source: [item("source", 0, "video")] },
    settings: { duration: 12 },
  })
  assert.ok(!("duration" in edit.body))
})

test("edit and extend take 9 more videos and 50 items in total (usage notes)", () => {
  const extend = (media) => ({
    model: "seedance-2.5",
    inputMode: "extend",
    prompt: { text: "Keep going" },
    media: { source: [item("source", 0, "video")], ...media },
    settings: {},
  })
  assert.throws(
    () => assertValidRequest(seedance25, extend({ video: many("video", 10, "video") })),
    /maximum 9/
  )
  const full = assertValidRequest(
    seedance25,
    extend({
      video: many("video", 9, "video"),
      reference: many("reference", 30, "image"),
      audio: many("audio", 10, "audio"),
    })
  )
  assert.equal(full.path, "bytedance/seedance-2.5/video-extend")
  assert.equal(full.body.duration, 5)
})

test("Extend is a sub-mode of Create; Edit lives in the Edit tab", () => {
  assert.deepEqual(seedance25.tabs, ["create"])
  assert.deepEqual(
    seedance25.mediaModes.map((mode) => mode.id),
    ["frames", "references", "extend"]
  )
  assert.deepEqual(seedance25Edit.tabs, ["edit"])
  assert.deepEqual(seedance25Edit.requiredRoles, ["source"])
  assert.equal(seedance25Edit.requirePrompt, true)
  assert.equal(seedance25.requirePrompt, false)
  assert.deepEqual(seedance25.roles, {
    source: 1,
    start: 1,
    end: 1,
    reference: 30,
    video: 10,
    audio: 10,
  })
})
