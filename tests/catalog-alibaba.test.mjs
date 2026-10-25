// Alibaba video families: Wan 3.0, Wan 3.0 Prime, Wan 2.7, Wan 2.6,
// HappyHorse 1.1 and Happy Horse 1.0 (18 docs workflows behind 6 entries).
import assert from "node:assert/strict"
import { test } from "node:test"

import {
  assertValidRequest,
  checkEntry,
  enumerateWorkflows,
  samplePlanes,
  uncoveredWorkflows,
} from "./catalog-harness.mjs"

const { toPlatform } = await import("../generation/to-platform.ts")
const { MODELS, modelsForSurface } =
  await import("../generation/catalog/index.ts")
const { wan3 } = await import("../generation/catalog/models/wan-3.ts")
const { wan3Prime } =
  await import("../generation/catalog/models/wan-3-prime.ts")
const { wan27 } = await import("../generation/catalog/models/wan-2.7.ts")
const { wan26 } = await import("../generation/catalog/models/wan-2.6.ts")
const { happyHorse11 } =
  await import("../generation/catalog/models/happy-horse-1.1.ts")
const { happyHorse1 } =
  await import("../generation/catalog/models/happy-horse-1.ts")

const models = [wan3, wan3Prime, wan27, wan26, happyHorse11, happyHorse1]

test("each family file default-exports its entry", async () => {
  const files = [
    "wan-3",
    "wan-3-prime",
    "wan-2.7",
    "wan-2.6",
    "happy-horse-1.1",
    "happy-horse-1",
  ]
  for (const [i, file] of files.entries()) {
    const { default: entry } = await import(
      `../generation/catalog/models/${file}.ts`
    )
    assert.equal(entry, models[i], file)
  }
  assert.deepEqual(
    models.map((entry) => entry.id),
    [
      "wan-3",
      "wan-3-prime",
      "wan-2.7",
      "wan-2.6",
      "happy-horse-1.1",
      "happy-horse-1",
    ]
  )
})

test("all 18 documented workflows are reachable", () => {
  const paths = models.flatMap((entry) =>
    enumerateWorkflows(entry).map((w) => w.path)
  )
  const kinds = ["image-to-video", "reference-to-video", "text-to-video"]
  const expected = [
    "alibaba/happy-horse",
    "alibaba/happy-horse/v1.1",
    "alibaba/wan-3.0",
    "alibaba/wan-3.0-prime",
    "wan/v2.6",
    "wan/v2.7",
  ].flatMap((prefix) => kinds.map((kind) => `${prefix}/${kind}`))
  assert.deepEqual(paths.sort(), expected.sort())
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

// --- Helpers -----------------------------------------------------------------

const KIND = {
  start: "image",
  end: "image",
  reference: "image",
  video: "video",
  audio: "audio",
}
const EXT = {
  start: "png",
  end: "png",
  reference: "png",
  video: "mp4",
  audio: "wav",
}
const url = (role, n, ext = EXT[role]) =>
  `https://cdn.example.com/${role}-${n}.${ext}`
const items = (role, count, ext) =>
  Array.from({ length: count }, (_, n) => ({
    id: `${role}-${n}`,
    role,
    kind: KIND[role],
    url: url(role, n, ext),
  }))
const urls = (role, count, ext) => items(role, count, ext).map((i) => i.url)
const plane = (
  entry,
  { mode, prompt = "", media = {}, settings = {} } = {}
) => ({
  model: entry.id,
  ...(mode ? { inputMode: mode } : {}),
  prompt: { text: prompt },
  media,
  settings,
})
const PROMPT = "A paper boat drifting down a rain gutter, low angle"

/** Runs the plane through the harness and toPlatform, and compares the request. */
function snapshot(entry, name, input, expected) {
  test(`${entry.id} snapshot: ${name}`, () => {
    const p = plane(entry, input)
    const request = assertValidRequest(entry, p)
    assert.deepEqual(request, expected)
    assert.deepEqual(toPlatform(p), expected)
  })
}

// --- Snapshots: Wan 3.0 and Wan 3.0 Prime (identical schemas) ------------------

const WAN3_DEFAULTS = {
  aspect_ratio: "adaptive",
  duration: 5,
  resolution: "1080p",
  generate_audio: true,
  enable_thinking: false,
}
const WAN3_MAX_SETTINGS = {
  aspectRatio: "9:16",
  duration: 30,
  resolution: "480p",
  generateAudio: false,
  enableThinking: true,
  seed: 2147483647,
}
const WAN3_MAX = {
  aspect_ratio: "9:16",
  duration: 30,
  resolution: "480p",
  generate_audio: false,
  enable_thinking: true,
  seed: 2147483647,
}

for (const [entry, prefix] of [
  [wan3, "alibaba/wan-3.0"],
  [wan3Prime, "alibaba/wan-3.0-prime"],
]) {
  snapshot(
    entry,
    "text-to-video minimal",
    { prompt: PROMPT },
    {
      path: `${prefix}/text-to-video`,
      body: { prompt: PROMPT, ...WAN3_DEFAULTS },
    }
  )
  snapshot(
    entry,
    "text-to-video maximal",
    { mode: "frames", prompt: PROMPT, settings: WAN3_MAX_SETTINGS },
    { path: `${prefix}/text-to-video`, body: { prompt: PROMPT, ...WAN3_MAX } }
  )
  snapshot(
    entry,
    "image-to-video minimal",
    { prompt: PROMPT, media: { start: items("start", 1) } },
    {
      path: `${prefix}/image-to-video`,
      body: { prompt: PROMPT, ...WAN3_DEFAULTS, image_url: url("start", 0) },
    }
  )
  snapshot(
    entry,
    "image-to-video maximal (start + end frame)",
    {
      mode: "frames",
      prompt: PROMPT,
      media: { start: items("start", 1), end: items("end", 1) },
      settings: WAN3_MAX_SETTINGS,
    },
    {
      path: `${prefix}/image-to-video`,
      body: {
        prompt: PROMPT,
        ...WAN3_MAX,
        image_url: url("start", 0),
        end_image_url: url("end", 0),
      },
    }
  )
  snapshot(
    entry,
    "reference-to-video minimal",
    { prompt: PROMPT, media: { reference: items("reference", 1) } },
    {
      path: `${prefix}/reference-to-video`,
      body: {
        prompt: PROMPT,
        ...WAN3_DEFAULTS,
        image_urls: urls("reference", 1),
      },
    }
  )
  snapshot(
    entry,
    "reference-to-video maximal (10 images, 5 clips, 5 MP3s)",
    {
      mode: "references",
      prompt: PROMPT,
      media: {
        reference: items("reference", 10),
        video: items("video", 5),
        audio: items("audio", 5, "mp3"),
      },
      settings: WAN3_MAX_SETTINGS,
    },
    {
      path: `${prefix}/reference-to-video`,
      body: {
        prompt: PROMPT,
        ...WAN3_MAX,
        image_urls: urls("reference", 10),
        video_urls: urls("video", 5),
        audio_urls: urls("audio", 5, "mp3"),
      },
    }
  )
}

// --- Snapshots: Wan 2.7 ----------------------------------------------------------

const WAN27_DEFAULTS = { duration: 5, resolution: "720p", prompt_extend: false }

snapshot(
  wan27,
  "text-to-video minimal",
  { prompt: PROMPT },
  {
    path: "wan/v2.7/text-to-video",
    body: { prompt: PROMPT, ...WAN27_DEFAULTS, aspect_ratio: "16:9" },
  }
)
snapshot(
  wan27,
  "text-to-video maximal (driving audio)",
  {
    mode: "frames",
    prompt: PROMPT,
    media: { audio: items("audio", 1) },
    settings: {
      aspectRatio: "3:4",
      duration: 15,
      resolution: "1080p",
      promptExtend: true,
      negativePrompt: "blur, captions",
      seed: 2147483646,
    },
  },
  {
    path: "wan/v2.7/text-to-video",
    body: {
      prompt: PROMPT,
      aspect_ratio: "3:4",
      duration: 15,
      resolution: "1080p",
      prompt_extend: true,
      negative_prompt: "blur, captions",
      seed: 2147483646,
      audio_url: url("audio", 0),
    },
  }
)
snapshot(
  wan27,
  "image-to-video minimal (no prompt)",
  { media: { start: items("start", 1) } },
  {
    path: "wan/v2.7/image-to-video",
    body: { ...WAN27_DEFAULTS, image_url: url("start", 0) },
  }
)
snapshot(
  wan27,
  "image-to-video maximal (start, end, audio)",
  {
    mode: "frames",
    prompt: PROMPT,
    media: {
      start: items("start", 1),
      end: items("end", 1),
      audio: items("audio", 1),
    },
    settings: {
      aspectRatio: "9:16",
      duration: 2,
      resolution: "1080p",
      promptExtend: true,
      negativePrompt: "warping",
      seed: 1,
    },
  },
  {
    path: "wan/v2.7/image-to-video",
    body: {
      prompt: PROMPT,
      duration: 2,
      resolution: "1080p",
      prompt_extend: true,
      negative_prompt: "warping",
      seed: 1,
      image_url: url("start", 0),
      end_image_url: url("end", 0),
      audio_url: url("audio", 0),
    },
  }
)
snapshot(
  wan27,
  "reference-to-video minimal (one clip)",
  { prompt: PROMPT, media: { video: items("video", 1) } },
  {
    path: "wan/v2.7/reference-to-video",
    body: {
      prompt: PROMPT,
      ...WAN27_DEFAULTS,
      aspect_ratio: "16:9",
      video_urls: urls("video", 1),
    },
  }
)
snapshot(
  wan27,
  "reference-to-video maximal (5 combined)",
  {
    mode: "references",
    prompt: PROMPT,
    media: { reference: items("reference", 3), video: items("video", 2) },
    settings: {
      aspectRatio: "9:16",
      duration: 10,
      resolution: "1080p",
      promptExtend: true,
      negativePrompt: "logo",
      seed: 77,
    },
  },
  {
    path: "wan/v2.7/reference-to-video",
    body: {
      prompt: PROMPT,
      aspect_ratio: "9:16",
      duration: 10,
      resolution: "1080p",
      prompt_extend: true,
      negative_prompt: "logo",
      seed: 77,
      image_urls: urls("reference", 3),
      video_urls: urls("video", 2),
    },
  }
)

// --- Snapshots: Wan 2.6 ----------------------------------------------------------

const WAN26_DEFAULTS = {
  duration: 5,
  resolution: "720p",
  multi_shots: false,
  prompt_extend: false,
}

snapshot(
  wan26,
  "text-to-video minimal",
  { prompt: PROMPT },
  {
    path: "wan/v2.6/text-to-video",
    body: { prompt: PROMPT, ...WAN26_DEFAULTS },
  }
)
snapshot(
  wan26,
  "text-to-video maximal (audio, multi-shot)",
  {
    mode: "frames",
    prompt: PROMPT,
    media: { audio: items("audio", 1) },
    settings: {
      duration: "15",
      resolution: "1080p",
      multiShots: true,
      promptExtend: false,
      seed: 10000000,
    },
  },
  {
    path: "wan/v2.6/text-to-video",
    body: {
      prompt: PROMPT,
      duration: 15,
      resolution: "1080p",
      multi_shots: true,
      // Multi-shot turns prompt extend on (usage notes).
      prompt_extend: true,
      seed: 10000000,
      audio_url: url("audio", 0),
    },
  }
)
snapshot(
  wan26,
  "image-to-video minimal",
  { prompt: PROMPT, media: { start: items("start", 1) } },
  {
    path: "wan/v2.6/image-to-video",
    body: { prompt: PROMPT, ...WAN26_DEFAULTS, image_url: url("start", 0) },
  }
)
snapshot(
  wan26,
  "image-to-video maximal (480p, audio, negative prompt)",
  {
    mode: "frames",
    prompt: PROMPT,
    media: { start: items("start", 1), audio: items("audio", 1) },
    settings: {
      duration: 10,
      resolution: "480p",
      multiShots: false,
      promptExtend: true,
      negativePrompt: "flicker",
      seed: 0,
    },
  },
  {
    path: "wan/v2.6/image-to-video",
    body: {
      prompt: PROMPT,
      duration: 10,
      resolution: "480p",
      multi_shots: false,
      prompt_extend: true,
      negative_prompt: "flicker",
      seed: 0,
      image_url: url("start", 0),
      audio_url: url("audio", 0),
    },
  }
)
snapshot(
  wan26,
  "reference-to-video minimal",
  { prompt: PROMPT, media: { video: items("video", 1) } },
  {
    path: "wan/v2.6/reference-to-video",
    body: {
      prompt: PROMPT,
      duration: 5,
      resolution: "720p",
      aspect_ratio: "16:9",
      video_urls: urls("video", 1),
    },
  }
)
snapshot(
  wan26,
  "reference-to-video maximal (3 clips)",
  {
    mode: "references",
    prompt: PROMPT,
    media: { video: items("video", 3) },
    settings: { duration: 10, resolution: "1080p", aspectRatio: "4:3" },
  },
  {
    path: "wan/v2.6/reference-to-video",
    body: {
      prompt: PROMPT,
      duration: 10,
      resolution: "1080p",
      aspect_ratio: "4:3",
      video_urls: urls("video", 3),
    },
  }
)

// --- Snapshots: HappyHorse 1.1 and Happy Horse 1.0 -----------------------------

for (const [entry, prefix, resolution, other] of [
  [happyHorse11, "alibaba/happy-horse/v1.1", "1080p", "720p"],
  [happyHorse1, "alibaba/happy-horse", "720p", "1080p"],
]) {
  snapshot(
    entry,
    "text-to-video minimal",
    { prompt: PROMPT },
    {
      path: `${prefix}/text-to-video`,
      body: { prompt: PROMPT, duration: 5, resolution, aspect_ratio: "16:9" },
    }
  )
  snapshot(
    entry,
    "text-to-video maximal",
    {
      mode: "frames",
      prompt: PROMPT,
      settings: {
        aspectRatio: "1:1",
        duration: 15,
        resolution: other,
        seed: 1,
      },
    },
    {
      path: `${prefix}/text-to-video`,
      body: {
        prompt: PROMPT,
        aspect_ratio: "1:1",
        duration: 15,
        resolution: other,
        seed: 1,
      },
    }
  )
  snapshot(
    entry,
    "image-to-video minimal (no prompt)",
    { media: { start: items("start", 1) } },
    {
      path: `${prefix}/image-to-video`,
      body: { duration: 5, resolution, image_url: url("start", 0) },
    }
  )
  snapshot(
    entry,
    "image-to-video maximal",
    {
      mode: "frames",
      prompt: PROMPT,
      media: { start: items("start", 1) },
      settings: {
        aspectRatio: "9:16",
        duration: 2,
        resolution: other,
        seed: 2147483646,
      },
    },
    {
      path: `${prefix}/image-to-video`,
      body: {
        prompt: PROMPT,
        duration: 2,
        resolution: other,
        seed: 2147483646,
        image_url: url("start", 0),
      },
    }
  )
  snapshot(
    entry,
    "reference-to-video minimal",
    { prompt: PROMPT, media: { reference: items("reference", 1) } },
    {
      path: `${prefix}/reference-to-video`,
      body: {
        prompt: PROMPT,
        duration: 5,
        resolution,
        image_urls: urls("reference", 1),
      },
    }
  )
  snapshot(
    entry,
    "reference-to-video maximal (9 images)",
    {
      mode: "references",
      prompt: PROMPT,
      media: { reference: items("reference", 9) },
      settings: { duration: 15, resolution: other, seed: 4242 },
    },
    {
      path: `${prefix}/reference-to-video`,
      body: {
        prompt: PROMPT,
        duration: 15,
        resolution: other,
        seed: 4242,
        image_urls: urls("reference", 9),
      },
    }
  )
}

// --- Rules -------------------------------------------------------------------

const run = (entry, input) => toPlatform(plane(entry, input))

test("picker: six Create Video entries in catalog order, 1.1 before 1.0", () => {
  const ids = MODELS.map((entry) => entry.id).filter((id) =>
    models.some((m) => m.id === id)
  )
  assert.deepEqual(ids, [
    "wan-3",
    "wan-3-prime",
    "wan-2.7",
    "wan-2.6",
    "happy-horse-1.1",
    "happy-horse-1",
  ])
  const create = modelsForSurface("video", "create").map((entry) => entry.id)
  for (const entry of models) {
    assert.ok(create.includes(entry.id), entry.id)
    assert.deepEqual(entry.tabs, ["create"])
    assert.equal(entry.provider, "Alibaba")
    assert.equal(entry.category, "GENERAL")
  }
  assert.deepEqual(wan3.badges, ["AUDIO"])
  assert.deepEqual(wan3Prime.badges, ["AUDIO"])
  for (const entry of [wan27, wan26, happyHorse11, happyHorse1])
    assert.equal(entry.badges, undefined, entry.id)
  assert.equal(happyHorse11.label, "HappyHorse 1.1")
  assert.equal(happyHorse1.label, "Happy Horse 1.0")
})

test("derived roles, modes and prompt requirements", () => {
  assert.deepEqual(wan3.roles, {
    start: 1,
    end: 1,
    reference: 10,
    video: 5,
    audio: 5,
  })
  assert.deepEqual(wan27.mediaModes, [
    {
      id: "frames",
      label: "Text / Frames",
      roles: { start: 1, end: 1, audio: 1 },
    },
    {
      id: "references",
      label: "References",
      roles: { reference: 5, video: 5 },
      requireAny: true,
    },
  ])
  assert.deepEqual(wan26.roles, { start: 1, video: 3, audio: 1 })
  assert.deepEqual(happyHorse1.roles, { start: 1, reference: 9 })
  assert.equal(wan3.requirePrompt, true)
  assert.equal(wan26.requirePrompt, true)
  assert.equal(wan27.requirePrompt, false)
  assert.equal(happyHorse11.requirePrompt, false)
})

test("Wan 3.0 Prime mirrors Wan 3.0 apart from its paths", () => {
  assert.deepEqual(wan3Prime.settings, wan3.settings)
  const shape = (entry) =>
    entry.workflows.map(({ path, ...rest }) => ({
      ...rest,
      path: path.split("/").pop(),
    }))
  assert.deepEqual(shape(wan3Prime), shape(wan3))
})

test("Wan 3.0: seed 0 means random and is omitted; other seeds are sent", () => {
  const zero = run(wan3, { prompt: PROMPT, settings: { seed: 0 } })
  assert.ok(!("seed" in zero.body))
  const seeded = run(wan3, { prompt: PROMPT, settings: { seed: 1 } })
  assert.equal(seeded.body.seed, 1)
  assert.throws(
    () => run(wan3, { prompt: PROMPT, settings: { seed: 2147483648 } }),
    /seed: must be between 0 and 2147483647/i
  )
})

test("Wan 3.0: sound can be turned off and deep thinking on", () => {
  const { body } = run(wan3Prime, {
    prompt: PROMPT,
    settings: { generateAudio: false, enableThinking: true },
  })
  assert.equal(body.generate_audio, false)
  assert.equal(body.enable_thinking, true)
})

test("Wan 3.0: document and web-link references are never sent", () => {
  for (const entry of [wan3, wan3Prime])
    for (const workflow of entry.workflows) {
      const fields = [
        ...Object.values(workflow.params),
        ...Object.values(workflow.media).map((spec) => spec.field),
        ...Object.keys(workflow.fixed ?? {}),
      ]
      assert.ok(!fields.includes("file_url"), workflow.id)
      assert.ok(!fields.includes("link_url"), workflow.id)
    }
})

test("Wan 3.0: the References mode needs at least one reference", () => {
  assert.throws(
    () => run(wan3, { mode: "references", prompt: PROMPT }),
    /at least one image, video, or audio reference/
  )
  // Without a mode, a prompt alone is text-to-video.
  assert.equal(
    run(wan3, { prompt: PROMPT }).path,
    "alibaba/wan-3.0/text-to-video"
  )
  // Audio alone goes to reference-to-video.
  assert.equal(
    run(wan3, { prompt: PROMPT, media: { audio: items("audio", 1) } }).path,
    "alibaba/wan-3.0/reference-to-video"
  )
})

test("Wan 3.0: reference audio is WAV or MP3", () => {
  assert.throws(
    () =>
      run(wan3, {
        prompt: PROMPT,
        media: { audio: items("audio", 1, "ogg") },
      }),
    /OGG files are not supported/
  )
  assert.throws(
    () => run(wan3, { prompt: PROMPT, media: { audio: items("audio", 6) } }),
    /maximum 5/
  )
})

test("Wan 3.0 and 2.7: the end frame is end_image_url and needs a start frame", () => {
  for (const entry of [wan3, wan27]) {
    const { body } = run(entry, {
      prompt: PROMPT,
      media: { start: items("start", 1), end: items("end", 1) },
    })
    assert.equal(body.end_image_url, url("end", 0))
    assert.ok(!("last_image_url" in body) && !("last_frame_url" in body))
    assert.throws(
      () => run(entry, { prompt: PROMPT, media: { end: items("end", 1) } }),
      /Add a start frame before using an end frame/
    )
  }
})

test("frames and references never share a request", () => {
  for (const entry of [wan3, wan27, happyHorse1])
    assert.throws(
      () =>
        run(entry, {
          prompt: PROMPT,
          media: {
            start: items("start", 1),
            reference: items("reference", 1),
          },
        }),
      /either frames or references/
    )
})

test("Wan 2.7: aspect ratio per workflow (5 values, none, 16:9 | 9:16)", () => {
  const i2v = run(wan27, {
    media: { start: items("start", 1) },
    settings: { aspectRatio: "4:3" },
  })
  assert.ok(!("aspect_ratio" in i2v.body))
  assert.equal(
    run(wan27, { prompt: PROMPT, settings: { aspectRatio: "4:3" } }).body
      .aspect_ratio,
    "4:3"
  )
  assert.throws(
    () =>
      run(wan27, {
        prompt: PROMPT,
        media: { reference: items("reference", 1) },
        settings: { aspectRatio: "4:3" },
      }),
    /aspect ratio: choose one of 16:9, 9:16/i
  )
})

test("Wan 2.7: duration 2–15, but 2–10 on reference-to-video", () => {
  assert.equal(
    run(wan27, { prompt: PROMPT, settings: { duration: 15 } }).body.duration,
    15
  )
  assert.throws(
    () =>
      run(wan27, {
        prompt: PROMPT,
        media: { video: items("video", 1) },
        settings: { duration: 11 },
      }),
    /duration: must be between 2 and 10/i
  )
  assert.throws(
    () => run(wan27, { prompt: PROMPT, settings: { duration: 1 } }),
    /between 2 and 15/
  )
})

test("Wan 2.7: references are 5 at most in total, at least one", () => {
  assert.throws(
    () =>
      run(wan27, {
        prompt: PROMPT,
        media: { reference: items("reference", 3), video: items("video", 3) },
      }),
    /at most 5 attachments in total/
  )
  assert.throws(
    () => run(wan27, { mode: "references", prompt: PROMPT }),
    /at least one image or video reference/
  )
  assert.throws(
    () =>
      run(wan27, {
        prompt: PROMPT,
        media: { reference: items("reference", 1), audio: items("audio", 1) },
      }),
    /can't be combined/
  )
})

test("Wan 2.7: the prompt is optional on image-to-video only", () => {
  const { body } = run(wan27, {
    prompt: "   ",
    media: { start: items("start", 1) },
  })
  assert.ok(!("prompt" in body))
  assert.throws(() => run(wan27, { prompt: "" }), /prompt is required/)
  assert.throws(
    () => run(wan27, { media: { video: items("video", 1) } }),
    /prompt is required/
  )
})

test("Wan 2.6: duration is an integer select, 5|10|15 and 5|10 on references", () => {
  const { body } = run(wan26, { prompt: PROMPT, settings: { duration: "10" } })
  assert.equal(body.duration, 10)
  assert.throws(
    () => run(wan26, { prompt: PROMPT, settings: { duration: 7 } }),
    /duration: choose one of 5, 10, 15/i
  )
  assert.throws(
    () =>
      run(wan26, {
        prompt: PROMPT,
        media: { video: items("video", 1) },
        settings: { duration: 15 },
      }),
    /duration: choose one of 5, 10\./i
  )
})

test("Wan 2.6: 480p, negative prompt and aspect ratio only where declared", () => {
  assert.throws(
    () => run(wan26, { prompt: PROMPT, settings: { resolution: "480p" } }),
    /resolution: choose one of 720p, 1080p/i
  )
  const t2v = run(wan26, {
    prompt: PROMPT,
    settings: { negativePrompt: "rain", aspectRatio: "1:1" },
  })
  assert.ok(!("negative_prompt" in t2v.body) && !("aspect_ratio" in t2v.body))
  const r2v = run(wan26, {
    prompt: PROMPT,
    media: { video: items("video", 1) },
    settings: { negativePrompt: "rain", seed: 5, multiShots: true },
  })
  for (const field of [
    "negative_prompt",
    "seed",
    "multi_shots",
    "prompt_extend",
  ])
    assert.ok(!(field in r2v.body), field)
})

test("Wan 2.6: multi-shot forces prompt extend; -1 seeds are refused", () => {
  const off = run(wan26, { prompt: PROMPT, settings: { multiShots: false } })
  assert.equal(off.body.prompt_extend, false)
  const on = run(wan26, {
    prompt: PROMPT,
    media: { start: items("start", 1) },
    settings: { multiShots: true, promptExtend: false },
  })
  assert.equal(on.body.prompt_extend, true)
  assert.throws(
    () => run(wan26, { prompt: PROMPT, settings: { seed: -1 } }),
    /seed: must be between 0 and 10000000/i
  )
})

test("Wan 2.6: no end frame; references are 1–3 clips; prompt everywhere", () => {
  assert.throws(
    () =>
      run(wan26, {
        prompt: PROMPT,
        media: { start: items("start", 1), end: items("end", 1) },
      }),
    /End frame is not supported/
  )
  assert.throws(
    () => run(wan26, { mode: "references", prompt: PROMPT }),
    /Add a video reference to use Wan 2\.6/
  )
  assert.throws(
    () => run(wan26, { prompt: PROMPT, media: { video: items("video", 4) } }),
    /maximum 3/
  )
  assert.throws(
    () => run(wan26, { media: { start: items("start", 1) } }),
    /prompt is required/
  )
})

test("HappyHorse: 1.1 defaults to 1080p, 1.0 to 720p (the only difference)", () => {
  assert.equal(run(happyHorse11, { prompt: PROMPT }).body.resolution, "1080p")
  assert.equal(run(happyHorse1, { prompt: PROMPT }).body.resolution, "720p")
  const shape = (entry) =>
    entry.workflows.map(({ path, ...rest }) => ({
      ...rest,
      path: path.split("/").pop(),
    }))
  assert.deepEqual(shape(happyHorse11), shape(happyHorse1))
  const { resolution: a, ...rest11 } = happyHorse11.settings
  const { resolution: b, ...rest1 } = happyHorse1.settings
  assert.deepEqual(rest11, rest1)
  assert.deepEqual(a.values, b.values)
})

test("HappyHorse: duration 3–15 on text, 2–15 on image and references", () => {
  for (const entry of [happyHorse11, happyHorse1]) {
    assert.throws(
      () => run(entry, { prompt: PROMPT, settings: { duration: 2 } }),
      /duration: must be between 3 and 15/i
    )
    const i2v = run(entry, {
      media: { start: items("start", 1) },
      settings: { duration: 2 },
    })
    assert.equal(i2v.body.duration, 2)
    const r2v = run(entry, {
      prompt: PROMPT,
      media: { reference: items("reference", 1) },
      settings: { duration: 2 },
    })
    assert.equal(r2v.body.duration, 2)
  }
})

test("HappyHorse: aspect ratio on text only; 9 references; no end frame or video", () => {
  const i2v = run(happyHorse11, {
    media: { start: items("start", 1) },
    settings: { aspectRatio: "9:16" },
  })
  assert.ok(!("aspect_ratio" in i2v.body))
  const r2v = run(happyHorse11, {
    prompt: PROMPT,
    media: { reference: items("reference", 1) },
    settings: { aspectRatio: "9:16" },
  })
  assert.ok(!("aspect_ratio" in r2v.body))
  assert.throws(
    () =>
      run(happyHorse1, {
        prompt: PROMPT,
        media: { reference: items("reference", 10) },
      }),
    /maximum 9 for Happy Horse 1\.0/
  )
  assert.throws(
    () =>
      run(happyHorse11, {
        prompt: PROMPT,
        media: { start: items("start", 1), end: items("end", 1) },
      }),
    /End frame is not supported/
  )
  assert.throws(
    () =>
      run(happyHorse11, {
        prompt: PROMPT,
        media: { video: items("video", 1) },
      }),
    /Video references are not supported/
  )
})

test("HappyHorse: the prompt is required on text and references", () => {
  assert.throws(
    () => run(happyHorse11, { prompt: "  " }),
    /A prompt is required for HappyHorse 1\.1/
  )
  assert.throws(
    () => run(happyHorse1, { media: { reference: items("reference", 2) } }),
    /A prompt is required for Happy Horse 1\.0/
  )
})
