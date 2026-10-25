// Kling O3, Kling Omni and Seedance 2.0 (plus the Template-only Seedance 2.0
// Fast / Mini entries) against docs/higgsfield-model-schemas.json.
import assert from "node:assert/strict"
import { test } from "node:test"

import {
  assertValidRequest,
  checkEntry,
  enumerateWorkflows,
  samplePlanes,
  uncoveredWorkflows,
  validatorFor,
} from "./catalog-harness.mjs"

const o3 = await import("../generation/catalog/models/kling-o3.ts")
const omni = await import("../generation/catalog/models/kling-omni.ts")
const sd2 = await import("../generation/catalog/models/seedance-2.ts")
const { MODELS, UNVERIFIED_MODEL_IDS, getModel, modelsForSurface } =
  await import("../generation/catalog/index.ts")
const { toPlatform, toPlatformFor } =
  await import("../generation/to-platform.ts")
const { resolveWorkflow, settingsFor } =
  await import("../generation/catalog/mappers.ts")
const { inferInputMode } = await import("../generation/catalog/media-inputs.ts")
const { NONE } = await import("../generation/catalog/types.ts")

const { klingO3, klingO3Edit } = o3
const { klingOmni, klingOmniEdit } = omni
const { seedance2, seedance2Fast, seedance2Mini } = sd2
const ALL = [...o3.default, ...omni.default, ...sd2.default]
const TEMPLATE_ONLY = [seedance2Fast, seedance2Mini]

// --- Files, paths, harness ----------------------------------------------------

test("each family file exports its picker entries", () => {
  assert.deepEqual(
    o3.default.map((entry) => entry.id),
    ["kling-o3", "kling-o3-edit"]
  )
  assert.deepEqual(
    omni.default.map((entry) => entry.id),
    ["kling-omni", "kling-omni-edit"]
  )
  assert.deepEqual(
    sd2.default.map((entry) => entry.id),
    ["seedance-2", "seedance-2-fast", "seedance-2-mini"]
  )
})

const paths = (entries) =>
  [
    ...new Set(
      entries.flatMap((e) => enumerateWorkflows(e).map((w) => w.path))
    ),
  ].sort()

test("all 11 documented workflows are reachable", () => {
  assert.deepEqual(paths(o3.default), [
    "kling-video/o3/first-last-frame",
    "kling-video/o3/image-reference",
    "kling-video/o3/video-edit",
    "kling-video/o3/video-reference",
  ])
  assert.deepEqual(paths(omni.default), [
    "kling-video/omni/first-last-frame",
    "kling-video/omni/image-reference",
    "kling-video/omni/video-edit",
    "kling-video/omni/video-reference",
  ])
  assert.deepEqual(paths([seedance2]), [
    "bytedance/seedance-2.0/image-to-video",
    "bytedance/seedance-2.0/reference-to-video",
    "bytedance/seedance-2.0/text-to-video",
  ])
})

test("the Template-only tiers keep the template's paths", () => {
  assert.deepEqual(paths(TEMPLATE_ONLY), [
    "bytedance/seedance-2.0/fast/image-to-video",
    "bytedance/seedance-2.0/fast/reference-to-video",
    "bytedance/seedance-2.0/fast/text-to-video",
    "bytedance/seedance-2.0/mini/image-to-video",
    "bytedance/seedance-2.0/mini/reference-to-video",
    "bytedance/seedance-2.0/mini/text-to-video",
  ])
})

for (const entry of ALL) {
  test(`${entry.id} matches its schemas`, () => checkEntry(entry))

  const samples = samplePlanes(entry)
  test(`${entry.id}: samples reach every workflow`, () =>
    assert.deepEqual(uncoveredWorkflows(entry, samples), []))
  for (const sample of samples)
    test(`${entry.id} ${sample.name}`, () => {
      const request = assertValidRequest(entry, sample.plane, {
        workflow: sample.workflow,
      })
      // Hidden in v1 or never documented for these endpoints.
      for (const key of ["elements", "bitrate_mode", "output_format"])
        assert.ok(!(key in request.body), `${key} must not be sent`)
      // Shots and the shot type go only with Multi-shot on (usage notes).
      for (const key of ["multi_prompt", "shot_type"])
        if (key in request.body)
          assert.equal(request.body.multi_shots, true, `${key} needs multi_shots`)
    })
}

// --- Snapshots: path + body for a minimal and a maximal plane per workflow ------

const EXT = { image: "png", video: "mp4", audio: "wav" }
const KIND = {
  start: "image",
  end: "image",
  reference: "image",
  source: "video",
  video: "video",
  audio: "audio",
}
const url = (role, n) =>
  `https://cdn.example.com/${role}-${n}.${EXT[KIND[role]]}`
const items = (role, count) =>
  Array.from({ length: count }, (_, n) => ({
    id: `${role}-${n}`,
    role,
    kind: KIND[role],
    url: url(role, n),
  }))
const urls = (role, count) => items(role, count).map((i) => i.url)
function plane(model, { mode, text = "", media = {}, settings = {} } = {}) {
  const grouped = Object.fromEntries(
    Object.entries(media).map(([role, count]) => [role, items(role, count)])
  )
  return {
    model,
    ...(mode ? { inputMode: mode } : {}),
    prompt: { text },
    media: grouped,
    settings,
  }
}

const PROMPT = "A paper boat drifts down a rain-soaked street at dusk"
const LONG = "a".repeat(2500)

const snapshots = [
  // Kling O3
  {
    name: "Kling O3 first-last-frame, minimal",
    plane: plane("kling-o3", {
      mode: "frames",
      text: PROMPT,
      media: { start: 1 },
    }),
    path: "kling-video/o3/first-last-frame",
    body: {
      multi_shots: false,
      prompt: PROMPT,
      mode: "pro",
      duration: 5,
      sound: "off",
      first_frame_url: url("start", 0),
    },
  },
  {
    name: "Kling O3 first-last-frame, maximal",
    plane: plane("kling-o3", {
      mode: "frames",
      text: LONG,
      media: { start: 1, end: 1 },
      settings: {
        quality: "4k",
        duration: 15,
        aspectRatio: "9:16",
        sound: true,
      },
    }),
    path: "kling-video/o3/first-last-frame",
    body: {
      multi_shots: false,
      prompt: LONG,
      mode: "4k",
      duration: 15,
      aspect_ratio: "9:16",
      sound: "on",
      first_frame_url: url("start", 0),
      last_frame_url: url("end", 0),
    },
  },
  {
    name: "Kling O3 prompt only, minimal (image-reference, std default)",
    plane: plane("kling-o3", { mode: "frames", text: PROMPT }),
    path: "kling-video/o3/image-reference",
    body: {
      multi_shots: false,
      prompt: PROMPT,
      mode: "std",
      duration: 5,
      sound: "off",
    },
  },
  {
    name: "Kling O3 prompt only, maximal",
    plane: plane("kling-o3", {
      mode: "frames",
      text: LONG,
      settings: { quality: "4k", duration: 3, aspectRatio: "1:1", sound: true },
    }),
    path: "kling-video/o3/image-reference",
    body: {
      multi_shots: false,
      prompt: LONG,
      mode: "4k",
      duration: 3,
      aspect_ratio: "1:1",
      sound: "on",
    },
  },
  {
    name: "Kling O3 video-reference, minimal",
    plane: plane("kling-o3", {
      mode: "references",
      text: PROMPT,
      media: { video: 1 },
    }),
    path: "kling-video/o3/video-reference",
    body: {
      prompt: PROMPT,
      mode: "pro",
      duration: 5,
      video_urls: urls("video", 1),
    },
  },
  {
    name: "Kling O3 video-reference, maximal",
    plane: plane("kling-o3", {
      mode: "references",
      text: LONG,
      media: { video: 1, reference: 4 },
      settings: {
        quality: "std",
        duration: 10,
        aspectRatio: "16:9",
        sound: true,
      },
    }),
    path: "kling-video/o3/video-reference",
    body: {
      prompt: LONG,
      mode: "std",
      duration: 10,
      aspect_ratio: "16:9",
      video_urls: urls("video", 1),
      image_urls: urls("reference", 4),
    },
  },
  {
    name: "Kling O3 image-reference, minimal",
    plane: plane("kling-o3", {
      mode: "references",
      text: PROMPT,
      media: { reference: 1 },
    }),
    path: "kling-video/o3/image-reference",
    body: {
      multi_shots: false,
      prompt: PROMPT,
      mode: "std",
      duration: 5,
      sound: "off",
      image_urls: urls("reference", 1),
    },
  },
  {
    name: "Kling O3 image-reference, maximal",
    plane: plane("kling-o3", {
      mode: "references",
      text: LONG,
      media: { reference: 4 },
      settings: {
        quality: "pro",
        duration: 15,
        aspectRatio: "9:16",
        sound: true,
      },
    }),
    path: "kling-video/o3/image-reference",
    body: {
      multi_shots: false,
      prompt: LONG,
      mode: "pro",
      duration: 15,
      aspect_ratio: "9:16",
      sound: "on",
      image_urls: urls("reference", 4),
    },
  },
  {
    name: "Kling O3 Edit video-edit, minimal",
    plane: plane("kling-o3-edit", { text: PROMPT, media: { source: 1 } }),
    path: "kling-video/o3/video-edit",
    body: { prompt: PROMPT, mode: "pro", video_urls: urls("source", 1) },
  },
  {
    name: "Kling O3 Edit video-edit, maximal",
    plane: plane("kling-o3-edit", {
      text: LONG,
      media: { source: 1, reference: 4 },
      settings: { quality: "4k", duration: 9, aspectRatio: "1:1", sound: true },
    }),
    path: "kling-video/o3/video-edit",
    body: {
      prompt: LONG,
      mode: "4k",
      video_urls: urls("source", 1),
      image_urls: urls("reference", 4),
    },
  },
  // Kling Omni
  {
    name: "Kling Omni first-last-frame, minimal",
    plane: plane("kling-omni", {
      mode: "frames",
      text: PROMPT,
      media: { start: 1 },
    }),
    path: "kling-video/omni/first-last-frame",
    body: {
      prompt: PROMPT,
      mode: "pro",
      duration: 5,
      aspect_ratio: "16:9",
      first_frame_url: url("start", 0),
    },
  },
  {
    name: "Kling Omni first-last-frame, maximal (duration 10 as a number)",
    plane: plane("kling-omni", {
      mode: "frames",
      text: LONG,
      media: { start: 1, end: 1 },
      settings: { quality: "std", duration: "10", aspectRatio: "1:1" },
    }),
    path: "kling-video/omni/first-last-frame",
    body: {
      prompt: LONG,
      mode: "std",
      duration: 10,
      aspect_ratio: "1:1",
      first_frame_url: url("start", 0),
      last_frame_url: url("end", 0),
    },
  },
  {
    name: "Kling Omni prompt only, minimal",
    plane: plane("kling-omni", { mode: "frames", text: PROMPT }),
    path: "kling-video/omni/image-reference",
    body: { prompt: PROMPT, mode: "pro", duration: 5, aspect_ratio: "16:9" },
  },
  {
    name: "Kling Omni prompt only, maximal",
    plane: plane("kling-omni", {
      mode: "frames",
      text: LONG,
      settings: { quality: "std", duration: 10, aspectRatio: "9:16" },
    }),
    path: "kling-video/omni/image-reference",
    body: { prompt: LONG, mode: "std", duration: 10, aspect_ratio: "9:16" },
  },
  {
    name: "Kling Omni video-reference, minimal",
    plane: plane("kling-omni", {
      mode: "references",
      text: PROMPT,
      media: { video: 1 },
    }),
    path: "kling-video/omni/video-reference",
    body: {
      prompt: PROMPT,
      mode: "pro",
      duration: 5,
      aspect_ratio: "16:9",
      video_urls: urls("video", 1),
    },
  },
  {
    name: "Kling Omni video-reference, maximal",
    plane: plane("kling-omni", {
      mode: "references",
      text: LONG,
      media: { video: 1, reference: 4 },
      settings: { quality: "std", duration: 3, aspectRatio: "1:1" },
    }),
    path: "kling-video/omni/video-reference",
    body: {
      prompt: LONG,
      mode: "std",
      duration: 3,
      aspect_ratio: "1:1",
      video_urls: urls("video", 1),
      image_urls: urls("reference", 4),
    },
  },
  {
    name: "Kling Omni image-reference, minimal",
    plane: plane("kling-omni", {
      mode: "references",
      text: PROMPT,
      media: { reference: 1 },
    }),
    path: "kling-video/omni/image-reference",
    body: {
      prompt: PROMPT,
      mode: "pro",
      duration: 5,
      aspect_ratio: "16:9",
      image_urls: urls("reference", 1),
    },
  },
  {
    name: "Kling Omni image-reference, maximal",
    plane: plane("kling-omni", {
      mode: "references",
      text: LONG,
      media: { reference: 4 },
      settings: { quality: "std", duration: 7, aspectRatio: "9:16" },
    }),
    path: "kling-video/omni/image-reference",
    body: {
      prompt: LONG,
      mode: "std",
      duration: 7,
      aspect_ratio: "9:16",
      image_urls: urls("reference", 4),
    },
  },
  {
    name: "Kling Omni Edit video-edit, minimal",
    plane: plane("kling-omni-edit", { text: PROMPT, media: { source: 1 } }),
    path: "kling-video/omni/video-edit",
    body: { prompt: PROMPT, mode: "pro", video_urls: urls("source", 1) },
  },
  {
    name: "Kling Omni Edit video-edit, maximal",
    plane: plane("kling-omni-edit", {
      text: LONG,
      media: { source: 1, reference: 4 },
      settings: { quality: "std", duration: 5, aspectRatio: "9:16" },
    }),
    path: "kling-video/omni/video-edit",
    body: {
      prompt: LONG,
      mode: "std",
      video_urls: urls("source", 1),
      image_urls: urls("reference", 4),
    },
  },
]

/** Seedance 2.0 snapshots under a path prefix, at the entry's top resolution. */
function seedanceSnapshots(model, prefix, topResolution) {
  const defaults = { duration: 5, resolution: "720p", generate_audio: true }
  const max = { duration: 15, resolution: topResolution, generateAudio: false }
  const maxBody = {
    duration: 15,
    resolution: topResolution,
    generate_audio: false,
  }
  return [
    {
      name: `${model} image-to-video, minimal (no prompt)`,
      plane: plane(model, { mode: "frames", media: { start: 1 } }),
      path: `${prefix}/image-to-video`,
      body: { ...defaults, image_url: url("start", 0) },
    },
    {
      name: `${model} image-to-video, maximal`,
      plane: plane(model, {
        mode: "frames",
        text: PROMPT,
        media: { start: 1, end: 1 },
        settings: { ...max, aspectRatio: "9:16" },
      }),
      path: `${prefix}/image-to-video`,
      body: {
        prompt: PROMPT,
        ...maxBody,
        image_url: url("start", 0),
        end_image_url: url("end", 0),
      },
    },
    {
      name: `${model} text-to-video, minimal`,
      plane: plane(model, { mode: "frames", text: PROMPT }),
      path: `${prefix}/text-to-video`,
      body: { prompt: PROMPT, ...defaults, aspect_ratio: "16:9" },
    },
    {
      name: `${model} text-to-video, maximal`,
      plane: plane(model, {
        mode: "frames",
        text: PROMPT,
        settings: { ...max, aspectRatio: "21:9" },
      }),
      path: `${prefix}/text-to-video`,
      body: { prompt: PROMPT, ...maxBody, aspect_ratio: "21:9" },
    },
    {
      name: `${model} reference-to-video, minimal (one image, no prompt)`,
      plane: plane(model, { mode: "references", media: { reference: 1 } }),
      path: `${prefix}/reference-to-video`,
      body: {
        ...defaults,
        aspect_ratio: "16:9",
        image_urls: urls("reference", 1),
      },
    },
    {
      name: `${model} reference-to-video, maximal (9 + 3 + 3)`,
      plane: plane(model, {
        mode: "references",
        text: PROMPT,
        media: { reference: 9, video: 3, audio: 3 },
        settings: { ...max, aspectRatio: "3:4" },
      }),
      path: `${prefix}/reference-to-video`,
      body: {
        prompt: PROMPT,
        ...maxBody,
        aspect_ratio: "3:4",
        image_urls: urls("reference", 9),
        video_urls: urls("video", 3),
        audio_urls: urls("audio", 3),
      },
    },
  ]
}

for (const snap of [
  ...snapshots,
  ...seedanceSnapshots("seedance-2", "bytedance/seedance-2.0", "4k"),
])
  test(`toPlatform snapshot: ${snap.name}`, () => {
    assert.deepEqual(toPlatform(snap.plane), {
      path: snap.path,
      body: snap.body,
    })
    const entry = ALL.find((e) => e.id === snap.plane.model)
    assertValidRequest(entry, snap.plane)
  })

for (const [entry, prefix] of [
  [seedance2Fast, "bytedance/seedance-2.0/fast"],
  [seedance2Mini, "bytedance/seedance-2.0/mini"],
])
  for (const snap of seedanceSnapshots(entry.id, prefix, "480p"))
    test(`Template-only snapshot: ${snap.name}`, () => {
      // The entry maps, but the server never submits it (getModel refuses).
      assert.deepEqual(toPlatformFor(entry, snap.plane), {
        path: snap.path,
        body: snap.body,
      })
      assert.throws(() => toPlatform(snap.plane), /Unknown model/)
    })

test("every snapshot workflow has a minimal and a maximal case", () => {
  const covered = new Map()
  for (const snap of [
    ...snapshots,
    ...seedanceSnapshots("seedance-2", "bytedance/seedance-2.0", "4k"),
  ]) {
    const entry = ALL.find((e) => e.id === snap.plane.model)
    const workflow = resolveWorkflow(entry, snap.plane).id
    const key = `${entry.id}/${workflow}`
    covered.set(key, (covered.get(key) ?? 0) + 1)
  }
  for (const entry of [
    klingO3,
    klingO3Edit,
    klingOmni,
    klingOmniEdit,
    seedance2,
  ])
    for (const workflow of entry.workflows)
      assert.ok(
        (covered.get(`${entry.id}/${workflow.id}`) ?? 0) >= 2,
        `${entry.id}/${workflow.id}`
      )
})

// --- Kling O3 rules -------------------------------------------------------------

const o3Plane = (opts) => plane("kling-o3", { text: PROMPT, ...opts })

test("Kling O3: an end frame alone is blocked, and frames never mix with references", () => {
  assert.throws(
    () => toPlatform(o3Plane({ mode: "frames", media: { end: 1 } })),
    /start frame before using an end frame/
  )
  assert.throws(
    () => toPlatform(o3Plane({ media: { start: 1, reference: 1 } })),
    /frames or references/
  )
  assert.throws(
    () => toPlatform(o3Plane({ mode: "frames", media: { reference: 1 } })),
    /not supported/
  )
  assert.throws(
    () => toPlatform(o3Plane({ mode: "references", media: { start: 1 } })),
    /not supported/
  )
})

test("Kling O3: the prompt is required on every workflow and capped at 2,500", () => {
  const cases = [
    ["kling-o3", "frames", { start: 1 }],
    ["kling-o3", "frames", {}],
    ["kling-o3", "references", { video: 1 }],
    ["kling-o3", "references", { reference: 1 }],
    ["kling-o3-edit", undefined, { source: 1 }],
  ]
  for (const [model, mode, media] of cases) {
    assert.throws(
      () => toPlatform(plane(model, { mode, text: "  ", media })),
      /prompt is required/
    )
    assert.throws(
      () => toPlatform(plane(model, { mode, text: "a".repeat(2501), media })),
      /at most 2,500/
    )
  }
  assert.equal(klingO3.requirePrompt, true)
  assert.equal(klingO3Edit.requirePrompt, true)
})

test("Kling O3: quality defaults to pro, std on image-reference, and 4k is not on video-reference", () => {
  const quality = (workflow) =>
    Object.fromEntries(settingsFor(klingO3, { workflow }))["quality"]
  assert.equal(quality("first-last-frame").default, "pro")
  assert.equal(quality("image-reference").default, "std")
  assert.equal(quality("prompt-only").default, "std")
  assert.deepEqual(quality("video-reference").values, ["std", "pro"])
  assert.throws(
    () =>
      toPlatform(
        o3Plane({
          mode: "references",
          media: { video: 1 },
          settings: { quality: "4k" },
        })
      ),
    /quality/i
  )
  assert.equal(
    toPlatform(
      o3Plane({
        mode: "references",
        media: { reference: 1 },
        settings: { quality: "4k" },
      })
    ).body.mode,
    "4k"
  )
})

test("Kling O3: duration is 3–15, 3–10 with a reference clip, never on video-edit", () => {
  for (const duration of [2, 16, 4.5])
    assert.throws(
      () =>
        toPlatform(
          o3Plane({
            mode: "frames",
            media: { start: 1 },
            settings: { duration },
          })
        ),
      /duration/i
    )
  assert.throws(
    () =>
      toPlatform(
        o3Plane({
          mode: "references",
          media: { video: 1 },
          settings: { duration: 11 },
        })
      ),
    /between 3 and 10/
  )
  const keys = (entry, workflow) =>
    settingsFor(entry, { workflow }).map(([k]) => k)
  assert.deepEqual(keys(klingO3Edit, "video-edit"), ["quality"])
  assert.deepEqual(keys(klingO3, "video-reference"), [
    "aspectRatio",
    "duration",
    "quality",
  ])
  assert.deepEqual(keys(klingO3, "first-last-frame"), [
    "aspectRatio",
    "duration",
    "quality",
    "sound",
    "multiShots",
    "multiPrompt",
  ])
  assert.deepEqual(keys(klingO3, "image-reference"), [
    "aspectRatio",
    "duration",
    "quality",
    "sound",
    "multiShots",
    "multiPrompt",
    "shotType",
  ])
})

test("Kling O3: Multi-shot needs shots; shot_type only on image-reference", () => {
  const shots = JSON.stringify([
    { prompt: "Wide establishing shot", duration: 3 },
    { prompt: "Close-up", duration: 2 },
  ])
  const frames = toPlatform(
    o3Plane({
      mode: "frames",
      media: { start: 1 },
      settings: { multiShots: true, multiPrompt: shots, shotType: "intelligent" },
    })
  )
  assert.equal(frames.path, "kling-video/o3/first-last-frame")
  assert.equal(frames.body.multi_shots, true)
  assert.deepEqual(frames.body.multi_prompt, [
    { prompt: "Wide establishing shot", duration: 3 },
    { prompt: "Close-up", duration: 2 },
  ])
  assert.ok(!("shot_type" in frames.body))
  assert.equal(validatorFor(frames.path)(frames.body), true)
  const refs = toPlatform(
    o3Plane({
      mode: "references",
      media: { reference: 1 },
      settings: { multiShots: true, multiPrompt: shots, shotType: "intelligent" },
    })
  )
  assert.equal(refs.body.shot_type, "intelligent")
  assert.equal(validatorFor(refs.path)(refs.body), true)
  // The schema's `then` requires multi_prompt, so Multi-shot without shots is refused.
  assert.throws(
    () =>
      toPlatform(
        o3Plane({
          mode: "frames",
          media: { start: 1 },
          settings: { multiShots: true },
        })
      ),
    /Shots: add at least 1 shot/
  )
  // Off: neither the shots nor the shot type exist.
  const single = toPlatform(
    o3Plane({
      mode: "references",
      media: { reference: 1 },
      settings: { multiPrompt: shots, shotType: "intelligent" },
    })
  ).body
  assert.equal(single.multi_shots, false)
  assert.ok(!("multi_prompt" in single) && !("shot_type" in single))
})

test("Kling O3: aspect ratio has no default (Auto omits it); sound is a string switch", () => {
  const field = klingO3.settings.aspectRatio
  assert.equal(field.noDefault, true)
  assert.equal(field.default, NONE)
  const auto = toPlatform(
    o3Plane({
      mode: "frames",
      media: { start: 1 },
      settings: { aspectRatio: NONE },
    })
  )
  assert.ok(!("aspect_ratio" in auto.body))
  assert.throws(
    () =>
      toPlatform(
        o3Plane({
          mode: "frames",
          media: { start: 1 },
          settings: { aspectRatio: "4:3" },
        })
      ),
    /aspect ratio/i
  )
  assert.equal(auto.body.sound, "off")
  assert.throws(
    () =>
      toPlatform(
        o3Plane({
          mode: "frames",
          media: { start: 1 },
          settings: { sound: "on" },
        })
      ),
    /sound/i
  )
})

test("Kling O3: one reference clip, up to 4 images, one edit source", () => {
  assert.throws(
    () => toPlatform(o3Plane({ mode: "references", media: { video: 2 } })),
    /maximum 1/
  )
  assert.throws(
    () => toPlatform(o3Plane({ mode: "references", media: { reference: 5 } })),
    /maximum 4/
  )
  assert.throws(
    () =>
      toPlatform(
        plane("kling-o3-edit", { text: PROMPT, media: { reference: 1 } })
      ),
    /source video/i
  )
  assert.deepEqual(klingO3.roles, { start: 1, end: 1, reference: 4, video: 1 })
  assert.deepEqual(klingO3Edit.roles, { source: 1, reference: 4 })
  assert.deepEqual(klingO3Edit.requiredRoles, ["source"])
})

test("Kling O3: single-shot bodies send multi_shots: false, which the schema's if/then needs", () => {
  const request = toPlatform(o3Plane({ mode: "frames", media: { start: 1 } }))
  assert.equal(request.body.multi_shots, false)
  const validate = validatorFor(request.path)
  const without = { ...request.body }
  delete without.multi_shots
  assert.equal(
    validate(without),
    false,
    "a body without multi_shots matches `then`"
  )
  assert.equal(validate(request.body), true)
  for (const p of [
    o3Plane({ mode: "references", media: { video: 1 } }),
    plane("kling-o3-edit", { text: PROMPT, media: { source: 1 } }),
  ])
    assert.ok(!("multi_shots" in toPlatform(p).body))
})

test("Kling O3: the template's inferred input mode routes as the docs say", () => {
  const route = (media) => {
    const list = Object.entries(media).flatMap(([role, count]) =>
      items(role, count)
    )
    const p = o3Plane({ mode: inferInputMode(klingO3, list), media })
    return resolveWorkflow(klingO3, p).id
  }
  assert.equal(route({}), "prompt-only")
  assert.equal(route({ start: 1 }), "first-last-frame")
  assert.equal(route({ start: 1, end: 1 }), "first-last-frame")
  assert.equal(route({ video: 1 }), "video-reference")
  assert.equal(route({ video: 1, reference: 2 }), "video-reference")
  assert.equal(route({ reference: 3 }), "image-reference")
})

// --- Kling Omni rules -----------------------------------------------------------

const omniPlane = (opts) => plane("kling-omni", { text: PROMPT, ...opts })

test("Kling Omni: first-last-frame duration is 5 | 10, sent as a number; 3–10 elsewhere", () => {
  const frames = { mode: "frames", media: { start: 1 } }
  assert.throws(
    () => toPlatform(omniPlane({ ...frames, settings: { duration: 7 } })),
    /choose one of 5, 10/
  )
  assert.equal(
    toPlatform(omniPlane({ ...frames, settings: { duration: 10 } })).body
      .duration,
    10
  )
  const refs = { mode: "references", media: { reference: 1 } }
  assert.equal(
    toPlatform(omniPlane({ ...refs, settings: { duration: 7 } })).body.duration,
    7
  )
  assert.throws(
    () => toPlatform(omniPlane({ ...refs, settings: { duration: 11 } })),
    /between 3 and 10/
  )
  const field = Object.fromEntries(
    settingsFor(klingOmni, { workflow: "first-last-frame" })
  ).duration
  assert.equal(field.type, "enum")
  assert.equal(field.integer, true)
})

test("Kling Omni: std | pro only, 16:9 by default, no sound", () => {
  assert.throws(
    () =>
      toPlatform(
        omniPlane({
          mode: "frames",
          media: { start: 1 },
          settings: { quality: "4k" },
        })
      ),
    /quality/i
  )
  for (const workflow of [
    "first-last-frame",
    "prompt-only",
    "image-reference",
    "video-reference",
  ]) {
    const keys = settingsFor(klingOmni, { workflow }).map(([k]) => k)
    assert.deepEqual(keys, ["aspectRatio", "duration", "quality"], workflow)
  }
  assert.deepEqual(
    settingsFor(klingOmniEdit, { workflow: "video-edit" }).map(([k]) => k),
    ["quality"]
  )
  assert.ok(
    !("sound" in toPlatform(omniPlane({ settings: { sound: true } })).body)
  )
  assert.deepEqual(klingOmni.badges ?? [], [])
})

test("Kling Omni replaces the template's kling-o1 id", () => {
  assert.throws(() => getModel("kling-o1"), /Unknown model/)
  assert.equal(getModel("kling-omni").label, "Kling Omni")
  assert.ok(klingOmni.aliases.includes("Kling O1"))
  assert.throws(
    () => toPlatform(omniPlane({ mode: "frames", media: { end: 1 } })),
    /start frame before using an end frame/
  )
})

// --- Seedance 2.0 rules -----------------------------------------------------------

const sdPlane = (opts) => plane("seedance-2", opts)

test("Seedance 2.0: audio alone is not a reference; with an image or video it is", () => {
  assert.throws(
    () => toPlatform(sdPlane({ mode: "references", media: { audio: 1 } })),
    /at least one image or video reference/
  )
  const withVideo = toPlatform(
    sdPlane({ mode: "references", media: { video: 1, audio: 2 } })
  )
  assert.equal(withVideo.path, "bytedance/seedance-2.0/reference-to-video")
  assert.deepEqual(withVideo.body.audio_urls, urls("audio", 2))
  assert.ok(!("image_urls" in withVideo.body))
  assert.deepEqual(
    seedance2.mediaModes.find((m) => m.id === "references").roles,
    { reference: 9, video: 3, audio: 3 }
  )
})

test("Seedance 2.0: 4K is offered; bitrate and output format are never sent", () => {
  assert.deepEqual(seedance2.settings.resolution.values, [
    "480p",
    "720p",
    "1080p",
    "4k",
  ])
  const body = toPlatform(
    sdPlane({
      mode: "frames",
      text: PROMPT,
      settings: { resolution: "4k", bitrateMode: "high", outputFormat: "mov" },
    })
  ).body
  assert.equal(body.resolution, "4k")
  assert.ok(!("bitrate_mode" in body) && !("output_format" in body))
})

test("Seedance 2.0: aspect ratio only on text- and reference-to-video; prompt only required on text", () => {
  const i2v = toPlatform(
    sdPlane({
      mode: "frames",
      media: { start: 1 },
      settings: { aspectRatio: "9:16" },
    })
  )
  assert.ok(!("aspect_ratio" in i2v.body) && !("prompt" in i2v.body))
  assert.throws(
    () => toPlatform(sdPlane({ mode: "frames" })),
    /prompt is required/
  )
  assert.throws(
    () => toPlatform(sdPlane({ mode: "frames", media: { end: 1 } })),
    /start frame before using an end frame/
  )
  assert.throws(
    () => toPlatform(sdPlane({ media: { start: 1, video: 1 } })),
    /frames or references/
  )
  assert.equal(seedance2.requirePrompt, false)
  assert.deepEqual(seedance2.roles, {
    start: 1,
    end: 1,
    reference: 9,
    video: 3,
    audio: 3,
  })
})

test("Seedance 2.0: duration is a whole number from 4 to 15", () => {
  for (const duration of [3, 16, 4.5])
    assert.throws(
      () =>
        toPlatform(
          sdPlane({ mode: "frames", text: PROMPT, settings: { duration } })
        ),
      /duration/i
    )
})

// --- Template-only and picker placement -------------------------------------------

test("Seedance 2.0 Fast and Mini stay Template-only and off the server", () => {
  for (const entry of TEMPLATE_ONLY) {
    assert.equal(entry.status, "template-only")
    assert.ok(UNVERIFIED_MODEL_IDS.has(entry.id))
    assert.ok(!MODELS.some((m) => m.id === entry.id))
    assert.throws(() => getModel(entry.id), /Unknown model/)
    assert.ok(entry.sources.every((s) => s.kind === "template"))
    assert.deepEqual(entry.settings.resolution.values, ["480p", "720p"])
  }
})

test("Create and Edit tabs hold the right entries, in catalog order", () => {
  const create = modelsForSurface("video", "create").map((m) => m.id)
  const edit = modelsForSurface("video", "edit").map((m) => m.id)
  for (const id of ["kling-o3", "kling-omni", "seedance-2"]) {
    assert.ok(create.includes(id), id)
    assert.ok(!edit.includes(id), id)
  }
  for (const id of ["kling-o3-edit", "kling-omni-edit"]) {
    assert.ok(edit.includes(id), id)
    assert.ok(!create.includes(id), id)
  }
  const at = (id) => edit.indexOf(id)
  assert.ok(at("seedance-2.5-edit") < at("kling-o3-edit"))
  assert.ok(at("kling-o3-edit") < at("kling-omni-edit"))
  assert.ok(create.indexOf("seedance-2") < create.indexOf("kling-o3"))
  assert.ok(create.indexOf("kling-o3") < create.indexOf("kling-omni"))
})

test("metadata: badges, categories and icons follow model-catalog §4.1", () => {
  const meta = (e) => [e.badges ?? [], e.category, e.icon]
  assert.deepEqual(meta(klingO3), [["4K", "AUDIO"], "CINEMATIC", "kling"])
  assert.deepEqual(meta(klingOmni), [[], "EDIT", "kling"])
  assert.deepEqual(meta(seedance2), [["4K", "AUDIO"], "CINEMATIC", "seedance"])
  assert.deepEqual(meta(klingO3Edit), [["4K"], "EDIT", "kling"])
  assert.deepEqual(meta(klingOmniEdit), [[], "EDIT", "kling"])
})
