// Console-documented models (decisions 13.10): Kling 4.0 ×4. Genjutsu Light
// motion-transfer and object-swap are not imported (docs_enabled false on
// 2026-10-25), so nothing ships for them.
import assert from "node:assert/strict"
import { test } from "node:test"

import {
  CONSOLE_SCHEMAS,
  assertValidRequest,
  checkEntry,
  enumerateWorkflows,
  samplePlanes,
  schemaRecord,
  uncoveredWorkflows,
} from "./catalog-harness.mjs"

const { default: models, kling4 } =
  await import("../generation/catalog/models/kling-4.ts")
const { MODELS, modelsForSurface } =
  await import("../generation/catalog/index.ts")
const { normalizeSettings, settingsFor } =
  await import("../generation/catalog/mappers.ts")

const KLING_PATHS = [
  "kling-video/v4.0/image-to-video",
  "kling-video/v4.0/reference-to-video",
  "kling-video/v4.0/text-to-video",
  "kling-video/v4.0/video-edit",
]

test("the family file exports one Kling 4.0 entry", () => {
  assert.deepEqual(
    models.map((entry) => entry.id),
    ["kling-4"]
  )
  assert.equal(kling4.status, "console")
})

test("all 4 console workflows are reachable and cite their console pages", () => {
  const paths = enumerateWorkflows(kling4).map((w) => w.path)
  assert.deepEqual([...paths].sort(), KLING_PATHS)
  for (const path of paths) {
    const record = schemaRecord(path)
    assert.equal(record.origin, "console", path)
    assert.ok(
      kling4.sources.some(
        (s) => s.kind === "console" && s.url === record.docsUrl
      ),
      `${path}: source ${record.docsUrl}`
    )
  }
  assert.ok(kling4.sources.every((s) => s.kind === "console"))
  assert.equal(kling4.sources.length, 4)
})

test("Genjutsu Light is not imported, so no entry sends its paths", () => {
  const unavailable = CONSOLE_SCHEMAS.unavailable.map((u) => u.endpointId)
  assert.ok(
    unavailable.includes("higgsfield/genjutsu-light/motion-transfer/v1.0")
  )
  assert.ok(unavailable.includes("higgsfield/genjutsu-light/object-swap/v1.0"))
  for (const id of unavailable) assert.equal(schemaRecord(id), undefined, id)
  for (const entry of MODELS)
    for (const w of enumerateWorkflows(entry))
      assert.ok(!unavailable.includes(w.path), `${entry.id} → ${w.path}`)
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

const url = (name, ext) => `https://cdn.example.com/${name}.${ext}`
const EXT = { image: "png", video: "mp4" }
const item = (role, n, kind) => ({
  id: `${role}-${n}`,
  role,
  kind,
  url: url(`${role}-${n}`, EXT[kind]),
})
const many = (role, count, kind) =>
  Array.from({ length: count }, (_, n) => item(role, n, kind))
const plane = ({ inputMode, prompt = "", media = {}, settings = {} }) => ({
  model: "kling-4",
  ...(inputMode ? { inputMode } : {}),
  prompt: { text: prompt },
  media,
  settings,
})
const run = (p) => assertValidRequest(kling4, p)

// --- toPlatform snapshots: a minimal and a maximal plane per workflow ---------

test("text-to-video: minimal plane sends the console defaults", () => {
  const request = run(
    plane({ inputMode: "frames", prompt: "  A fox in snow  " })
  )
  assert.deepEqual(request, {
    path: "kling-video/v4.0/text-to-video",
    body: {
      prompt: "A fox in snow",
      duration: 10,
      resolution: "1080p",
      aspect_ratio: "16:9",
    },
  })
})

test("text-to-video: maximal plane", () => {
  const request = run(
    plane({
      inputMode: "frames",
      prompt: "Tracking shot along a neon street at night",
      settings: { duration: 30, resolution: "720p", aspectRatio: "21:9" },
    })
  )
  assert.deepEqual(request, {
    path: "kling-video/v4.0/text-to-video",
    body: {
      prompt: "Tracking shot along a neon street at night",
      duration: 30,
      resolution: "720p",
      aspect_ratio: "21:9",
    },
  })
})

test("image-to-video: minimal plane is a first frame with no prompt", () => {
  const request = run(
    plane({
      inputMode: "frames",
      media: { start: [item("start", 0, "image")] },
    })
  )
  assert.deepEqual(request, {
    path: "kling-video/v4.0/image-to-video",
    body: {
      duration: 10,
      resolution: "1080p",
      image_url: url("start-0", "png"),
    },
  })
})

test("image-to-video: maximal plane sends the end frame as end_image_url", () => {
  const request = run(
    plane({
      inputMode: "frames",
      prompt: "The camera pushes in as the petals open",
      media: {
        start: [item("start", 0, "image")],
        end: [item("end", 0, "image")],
      },
      // aspect_ratio does not exist on image-to-video and is dropped.
      settings: { duration: 3, resolution: "720p", aspectRatio: "9:16" },
    })
  )
  assert.deepEqual(request, {
    path: "kling-video/v4.0/image-to-video",
    body: {
      prompt: "The camera pushes in as the petals open",
      duration: 3,
      resolution: "720p",
      image_url: url("start-0", "png"),
      end_image_url: url("end-0", "png"),
    },
  })
})

test("reference-to-video: minimal planes take one image or one video", () => {
  const image = run(
    plane({
      inputMode: "references",
      prompt: "@image_1 walks through a rainy market",
      media: { reference: [item("reference", 0, "image")] },
    })
  )
  assert.deepEqual(image, {
    path: "kling-video/v4.0/reference-to-video",
    body: {
      prompt: "@image_1 walks through a rainy market",
      duration: 10,
      resolution: "1080p",
      aspect_ratio: "adaptive",
      image_urls: [url("reference-0", "png")],
    },
  })
  const video = run(
    plane({
      inputMode: "references",
      prompt: "Match the motion of @video_1",
      media: { video: [item("video", 0, "video")] },
    })
  )
  assert.deepEqual(video, {
    path: "kling-video/v4.0/reference-to-video",
    body: {
      prompt: "Match the motion of @video_1",
      duration: 10,
      resolution: "1080p",
      aspect_ratio: "adaptive",
      video_urls: [url("video-0", "mp4")],
    },
  })
})

test("reference-to-video: maximal plane, 10 images and 5 videos", () => {
  const images = many("reference", 10, "image")
  const videos = many("video", 5, "video")
  const request = run(
    plane({
      inputMode: "references",
      prompt: "Combine @image_1 with the motion of @video_1",
      media: { reference: images, video: videos },
      settings: { duration: 30, resolution: "720p", aspectRatio: "1:1" },
    })
  )
  assert.deepEqual(request, {
    path: "kling-video/v4.0/reference-to-video",
    body: {
      prompt: "Combine @image_1 with the motion of @video_1",
      duration: 30,
      resolution: "720p",
      aspect_ratio: "1:1",
      image_urls: images.map((i) => i.url),
      video_urls: videos.map((i) => i.url),
    },
  })
})

test("video-edit: minimal plane is a source video plus a prompt", () => {
  const request = run(
    plane({
      inputMode: "edit",
      prompt: "Make it snow",
      media: { source: [item("source", 0, "video")] },
    })
  )
  assert.deepEqual(request, {
    path: "kling-video/v4.0/video-edit",
    body: {
      prompt: "Make it snow",
      duration: 10,
      resolution: "1080p",
      aspect_ratio: "adaptive",
      video_url: url("source-0", "mp4"),
    },
  })
})

test("video-edit: maximal plane keeps the source and references apart", () => {
  const images = many("reference", 10, "image")
  const videos = many("video", 5, "video")
  const request = run(
    plane({
      inputMode: "edit",
      prompt: "Dress @video_1's subject like @image_1, moving like @video_2",
      media: {
        source: [item("source", 0, "video")],
        reference: images,
        video: videos,
      },
      settings: { duration: 3, resolution: "720p", aspectRatio: "9:16" },
    })
  )
  assert.deepEqual(request, {
    path: "kling-video/v4.0/video-edit",
    body: {
      prompt: "Dress @video_1's subject like @image_1, moving like @video_2",
      duration: 3,
      resolution: "720p",
      aspect_ratio: "9:16",
      video_url: url("source-0", "mp4"),
      image_urls: images.map((i) => i.url),
      video_urls: videos.map((i) => i.url),
    },
  })
})

// --- Rules ----------------------------------------------------------------------

test("adaptive is offered on references and edit only, never on text-to-video", () => {
  const values = (workflow) =>
    Object.fromEntries(settingsFor(kling4, { workflow })).aspectRatio?.values
  assert.deepEqual(values("text-to-video"), ["21:9", "16:9", "9:16", "1:1"])
  assert.equal(values("image-to-video"), undefined)
  for (const workflow of ["reference-to-video", "video-edit"])
    assert.deepEqual(values(workflow), [
      "21:9",
      "16:9",
      "9:16",
      "1:1",
      "adaptive",
    ])
  assert.throws(
    () => run(plane({ prompt: "x", settings: { aspectRatio: "adaptive" } })),
    /aspect ratio/i
  )
  // A mode change clamps to text-to-video's own default.
  const t2v = kling4.workflows.find((w) => w.id === "text-to-video")
  assert.deepEqual(
    normalizeSettings(kling4, { aspectRatio: "adaptive", duration: 99 }, t2v),
    { aspectRatio: "16:9", duration: 30, resolution: "1080p" }
  )
})

test("duration is a whole number from 3 to 30; resolution is 720p or 1080p", () => {
  for (const duration of [2, 31, 4.5])
    assert.throws(
      () => run(plane({ prompt: "x", settings: { duration } })),
      /duration/i
    )
  assert.throws(
    () => run(plane({ prompt: "x", settings: { resolution: "4k" } })),
    /resolution/i
  )
})

test("prompts: required except on image-to-video", () => {
  assert.throws(() => run(plane({ inputMode: "frames" })), /prompt is required/)
  assert.throws(
    () =>
      run(
        plane({
          inputMode: "references",
          media: { reference: [item("reference", 0, "image")] },
        })
      ),
    /prompt is required/
  )
  assert.throws(
    () =>
      run(
        plane({
          inputMode: "edit",
          media: { source: [item("source", 0, "video")] },
        })
      ),
    /prompt is required/
  )
})

test("references need at least one image or video; a prompt alone is refused", () => {
  assert.throws(
    () => run(plane({ inputMode: "references", prompt: "A dancer" })),
    /at least one image or video reference/
  )
  assert.throws(
    () =>
      run(
        plane({
          inputMode: "references",
          prompt: "x",
          media: { reference: many("reference", 11, "image") },
        })
      ),
    /maximum 10/
  )
  assert.throws(
    () =>
      run(
        plane({
          inputMode: "references",
          prompt: "x",
          media: { video: many("video", 6, "video") },
        })
      ),
    /maximum 5/
  )
})

test("frames: an end frame needs a first frame, and frames take no references", () => {
  assert.throws(
    () =>
      run(
        plane({
          inputMode: "frames",
          media: { end: [item("end", 0, "image")] },
        })
      ),
    /start frame before using an end frame/
  )
  // Middle frames are not offered: image references never ride along with frames.
  assert.throws(
    () =>
      run(
        plane({
          inputMode: "frames",
          media: {
            start: [item("start", 0, "image")],
            reference: [item("reference", 0, "image")],
          },
        })
      ),
    /not supported/
  )
})

test("edit: a reference video does not stand in for the source", () => {
  assert.throws(
    () =>
      run(
        plane({
          inputMode: "edit",
          prompt: "Make it snow",
          media: { video: [item("video", 0, "video")] },
        })
      ),
    /Add a source video/
  )
})

test("elements and the hidden frame fields are never sent", () => {
  for (const sample of samplePlanes(kling4)) {
    const { body } = assertValidRequest(kling4, sample.plane, {
      workflow: sample.workflow,
    })
    assert.ok(!("elements" in body), sample.name)
    if (sample.workflow !== "image-to-video") {
      assert.ok(!("image_url" in body), sample.name)
      assert.ok(!("end_image_url" in body), sample.name)
    }
    if (sample.workflow === "image-to-video")
      assert.ok(!("image_urls" in body), `${sample.name}: no middle frames`)
  }
})

test("one entry in Create Video and Edit Video, with tab-scoped modes", () => {
  assert.deepEqual(kling4.tabs, ["create", "edit"])
  assert.deepEqual(
    kling4.mediaModes.map((mode) => [mode.id, mode.tab, mode.roles]),
    [
      ["frames", "create", { start: 1, end: 1 }],
      ["references", "create", { reference: 10, video: 5 }],
      ["edit", "edit", { source: 1, reference: 10, video: 5 }],
    ]
  )
  assert.equal(
    kling4.mediaModes.find((mode) => mode.id === "references").requireAny,
    true
  )
  assert.deepEqual(kling4.roles, {
    source: 1,
    start: 1,
    end: 1,
    reference: 10,
    video: 5,
  })
  assert.equal(kling4.requirePrompt, false)
  assert.equal(kling4.requiredRoles, undefined)
  assert.deepEqual(kling4.badges, ["NEW"])
  assert.equal(kling4.icon, "kling")
  for (const tab of ["create", "edit"])
    assert.ok(
      modelsForSurface("video", tab).some((m) => m.id === "kling-4"),
      `Kling 4.0 is in the ${tab} picker`
    )
  assert.ok(
    !modelsForSurface("video", "motion").some((m) => m.id === "kling-4")
  )
})
