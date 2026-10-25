import assert from "node:assert/strict"
import { test } from "node:test"

import {
  assertValidRequest,
  checkEntry,
  enumerateWorkflows,
  samplePlanes,
  uncoveredWorkflows,
} from "./catalog-harness.mjs"

const {
  default: kling3Models,
  kling3,
  kling3Turbo,
} = await import("../generation/catalog/models/kling-3.ts")
const { default: kling3Motion } =
  await import("../generation/catalog/models/kling-3-motion-control.ts")
const { default: kling26 } =
  await import("../generation/catalog/models/kling-2.6.ts")
const { default: kling26Motion } =
  await import("../generation/catalog/models/kling-2.6-motion-control.ts")
const { default: kling25 } =
  await import("../generation/catalog/models/kling-2.5.ts")
const { toPlatform } = await import("../generation/to-platform.ts")
const { getModel, modelsForSurface } =
  await import("../generation/catalog/index.ts")
const { findWorkflow, settingsFor } =
  await import("../generation/catalog/mappers.ts")

const ENTRIES = [...kling3Models, kling26, kling25, kling3Motion, kling26Motion]

const url = (name) => `https://cdn.example.com/${name}`
const item = (role, kind, name) => ({ id: name, role, kind, url: url(name) })
const START = item("start", "image", "start.png")
const END = item("end", "image", "end.png")
const CLIP = item("source", "video", "clip.mp4")
const PROMPT = "A paper boat drifts down a rain-soaked street"
const plane = (model, { prompt = "", media = {}, settings = {} } = {}) => ({
  model,
  prompt: { text: prompt },
  media,
  settings,
})

/** toPlatform snapshot: exact path and body, and the body passes the docs schema. */
function snapshot(entry, input, expected) {
  assert.deepEqual(toPlatform(input), expected)
  assertValidRequest(entry, input)
}

test("the family files export the six picker entries", () => {
  assert.deepEqual(
    ENTRIES.map((entry) => entry.id),
    [
      "kling-3",
      "kling-3-turbo",
      "kling-2.6",
      "kling-2.5",
      "kling-3-motion-control",
      "kling-2.6-motion-control",
    ]
  )
})

test("all 17 documented workflows are reachable", () => {
  const paths = ENTRIES.flatMap((entry) =>
    enumerateWorkflows(entry).map((w) => w.path)
  )
  assert.deepEqual(paths.sort(), [
    "kling-video/motion-control/pro",
    "kling-video/motion-control/std",
    "kling-video/v2.5-turbo/pro/image-to-video",
    "kling-video/v2.5-turbo/pro/text-to-video",
    "kling-video/v2.5-turbo/standard/image-to-video",
    "kling-video/v2.6/pro/image-to-video",
    "kling-video/v2.6/pro/text-to-video",
    "kling-video/v3.0-turbo/image-to-video",
    "kling-video/v3.0-turbo/text-to-video",
    "kling-video/v3.0/4k/image-to-video",
    "kling-video/v3.0/4k/text-to-video",
    "kling-video/v3.0/pro/image-to-video",
    "kling-video/v3.0/pro/text-to-video",
    "kling-video/v3.0/std/image-to-video",
    "kling-video/v3.0/std/text-to-video",
    "kling-video/v3/motion-control/pro",
    "kling-video/v3/motion-control/std",
  ])
})

for (const entry of ENTRIES) {
  test(`${entry.id} matches its schemas`, () => checkEntry(entry))

  const samples = samplePlanes(entry)
  test(`${entry.id}: samples reach every workflow`, () =>
    assert.deepEqual(uncoveredWorkflows(entry, samples), []))
  for (const sample of samples)
    test(`${entry.id} ${sample.name}`, () => {
      assertValidRequest(entry, sample.plane, { workflow: sample.workflow })
    })
}

// --- toPlatform snapshots: a minimal and a maximal plane per workflow -------

for (const tier of ["std", "pro", "4k"]) {
  const prefix = `kling-video/v3.0/${tier}`
  test(`Kling 3.0 ${tier} text-to-video: minimal and maximal bodies`, () => {
    snapshot(kling3, plane("kling-3", { prompt: PROMPT, settings: { tier } }), {
      path: `${prefix}/text-to-video`,
      body: {
        prompt: PROMPT,
        duration: 5,
        sound: "on",
        multi_shots: false,
        cfg_scale: 0.5,
        aspect_ratio: "16:9",
      },
    })
    const long = "a".repeat(2500)
    snapshot(
      kling3,
      plane("kling-3", {
        prompt: long,
        settings: {
          tier,
          aspectRatio: "9:16",
          duration: 15,
          sound: false,
          multiShots: true,
          cfgScale: 0.75,
        },
      }),
      {
        path: `${prefix}/text-to-video`,
        body: {
          prompt: long,
          duration: 15,
          sound: "off",
          multi_shots: true,
          cfg_scale: 0.75,
          aspect_ratio: "9:16",
        },
      }
    )
  })

  test(`Kling 3.0 ${tier} image-to-video: minimal and maximal bodies`, () => {
    snapshot(
      kling3,
      plane("kling-3", {
        prompt: PROMPT,
        media: { start: [START] },
        settings: { tier },
      }),
      {
        path: `${prefix}/image-to-video`,
        body: {
          prompt: PROMPT,
          image_url: START.url,
          duration: 5,
          sound: "on",
          multi_shots: false,
          cfg_scale: 0.5,
        },
      }
    )
    snapshot(
      kling3,
      plane("kling-3", {
        prompt: PROMPT,
        media: { start: [START], end: [END] },
        settings: {
          tier,
          aspectRatio: "1:1",
          duration: 3,
          sound: false,
          multiShots: true,
          cfgScale: 1,
        },
      }),
      {
        path: `${prefix}/image-to-video`,
        body: {
          prompt: PROMPT,
          image_url: START.url,
          last_image_url: END.url,
          duration: 3,
          sound: "off",
          multi_shots: true,
          cfg_scale: 1,
        },
      }
    )
  })
}

test("Kling 3.0 Turbo text-to-video: minimal and maximal bodies", () => {
  snapshot(kling3Turbo, plane("kling-3-turbo", { prompt: PROMPT }), {
    path: "kling-video/v3.0-turbo/text-to-video",
    body: {
      prompt: PROMPT,
      duration: 5,
      resolution: "720p",
      aspect_ratio: "16:9",
    },
  })
  const long = "a".repeat(3072)
  snapshot(
    kling3Turbo,
    plane("kling-3-turbo", {
      prompt: long,
      settings: { aspectRatio: "1:1", duration: 15, resolution: "1080p" },
    }),
    {
      path: "kling-video/v3.0-turbo/text-to-video",
      body: {
        prompt: long,
        duration: 15,
        resolution: "1080p",
        aspect_ratio: "1:1",
      },
    }
  )
})

test("Kling 3.0 Turbo image-to-video: minimal and maximal bodies", () => {
  snapshot(
    kling3Turbo,
    plane("kling-3-turbo", { prompt: PROMPT, media: { start: [START] } }),
    {
      path: "kling-video/v3.0-turbo/image-to-video",
      body: {
        prompt: PROMPT,
        image_url: START.url,
        duration: 5,
        resolution: "720p",
      },
    }
  )
  const long = "a".repeat(2500)
  snapshot(
    kling3Turbo,
    plane("kling-3-turbo", {
      prompt: long,
      media: { start: [START] },
      settings: { aspectRatio: "9:16", duration: 3, resolution: "1080p" },
    }),
    {
      path: "kling-video/v3.0-turbo/image-to-video",
      body: {
        prompt: long,
        image_url: START.url,
        duration: 3,
        resolution: "1080p",
      },
    }
  )
})

test("Kling 2.6 text-to-video: minimal and maximal bodies", () => {
  snapshot(kling26, plane("kling-2.6", { prompt: PROMPT }), {
    path: "kling-video/v2.6/pro/text-to-video",
    body: {
      prompt: PROMPT,
      duration: 5,
      sound: "on",
      cfg_scale: 0.5,
      aspect_ratio: "16:9",
    },
  })
  snapshot(
    kling26,
    plane("kling-2.6", {
      prompt: PROMPT,
      settings: {
        aspectRatio: "1:1",
        duration: 10,
        sound: false,
        cfgScale: 0.25,
      },
    }),
    {
      path: "kling-video/v2.6/pro/text-to-video",
      body: {
        prompt: PROMPT,
        duration: 10,
        sound: "off",
        cfg_scale: 0.25,
        aspect_ratio: "1:1",
      },
    }
  )
})

test("Kling 2.6 image-to-video: minimal and maximal bodies", () => {
  snapshot(
    kling26,
    plane("kling-2.6", { prompt: PROMPT, media: { start: [START] } }),
    {
      path: "kling-video/v2.6/pro/image-to-video",
      body: {
        prompt: PROMPT,
        image_url: START.url,
        duration: 5,
        sound: "on",
        cfg_scale: 0.5,
      },
    }
  )
  snapshot(
    kling26,
    plane("kling-2.6", {
      prompt: PROMPT,
      media: { start: [START] },
      settings: {
        aspectRatio: "9:16",
        duration: "10",
        sound: false,
        cfgScale: 1,
      },
    }),
    {
      path: "kling-video/v2.6/pro/image-to-video",
      body: {
        prompt: PROMPT,
        image_url: START.url,
        duration: 10,
        sound: "off",
        cfg_scale: 1,
        aspect_ratio: "9:16",
      },
    }
  )
})

test("Kling 2.5 Turbo Pro text-to-video: minimal and maximal bodies", () => {
  snapshot(kling25, plane("kling-2.5", { prompt: PROMPT }), {
    path: "kling-video/v2.5-turbo/pro/text-to-video",
    body: { prompt: PROMPT, duration: 5, cfg_scale: 0.5 },
  })
  snapshot(
    kling25,
    plane("kling-2.5", {
      prompt: PROMPT,
      settings: {
        tier: "pro",
        duration: 10,
        cfgScale: 0.75,
        negativePrompt: "blur, captions",
      },
    }),
    {
      path: "kling-video/v2.5-turbo/pro/text-to-video",
      body: {
        prompt: PROMPT,
        duration: 10,
        cfg_scale: 0.75,
        negative_prompt: "blur, captions",
      },
    }
  )
})

for (const tier of ["standard", "pro"]) {
  test(`Kling 2.5 Turbo ${tier} image-to-video: minimal and maximal bodies`, () => {
    const path = `kling-video/v2.5-turbo/${tier}/image-to-video`
    snapshot(
      kling25,
      plane("kling-2.5", {
        prompt: PROMPT,
        media: { start: [START] },
        settings: { tier },
      }),
      {
        path,
        body: {
          prompt: PROMPT,
          image_url: START.url,
          duration: 5,
          cfg_scale: 0.5,
        },
      }
    )
    snapshot(
      kling25,
      plane("kling-2.5", {
        prompt: PROMPT,
        media: { start: [START] },
        settings: {
          tier,
          duration: 10,
          cfgScale: 0,
          negativePrompt: "low detail",
        },
      }),
      {
        path,
        body: {
          prompt: PROMPT,
          image_url: START.url,
          duration: 10,
          cfg_scale: 0,
          negative_prompt: "low detail",
        },
      }
    )
  })
}

for (const [entry, prefix] of [
  [kling3Motion, "kling-video/v3/motion-control"],
  [kling26Motion, "kling-video/motion-control"],
]) {
  for (const tier of ["std", "pro"]) {
    test(`${entry.label} ${tier}: minimal and maximal bodies`, () => {
      const media = { start: [START], source: [CLIP] }
      snapshot(entry, plane(entry.id, { media, settings: { tier } }), {
        path: `${prefix}/${tier}`,
        body: {
          image_url: START.url,
          video_url: CLIP.url,
          keep_original_sound: "yes",
          character_orientation: "video",
        },
      })
      snapshot(
        entry,
        plane(entry.id, {
          prompt: PROMPT,
          media,
          settings: {
            tier,
            keepOriginalSound: false,
            characterOrientation: "image",
            duration: 10,
          },
        }),
        {
          path: `${prefix}/${tier}`,
          body: {
            prompt: PROMPT,
            image_url: START.url,
            video_url: CLIP.url,
            keep_original_sound: "no",
            character_orientation: "image",
          },
        }
      )
    })
  }
}

// --- Rules ----------------------------------------------------------------

test("tier selects pick the path and are never sent; Kling 3.0 and Motion Control default to Standard", () => {
  assert.equal(
    toPlatform(plane("kling-3", { prompt: PROMPT })).path,
    "kling-video/v3.0/std/text-to-video"
  )
  assert.equal(
    toPlatform(
      plane("kling-3-motion-control", {
        media: { start: [START], source: [CLIP] },
      })
    ).path,
    "kling-video/v3/motion-control/std"
  )
  assert.equal(
    toPlatform(
      plane("kling-2.6-motion-control", {
        media: { start: [START], source: [CLIP] },
      })
    ).path,
    "kling-video/motion-control/std"
  )
  for (const tier of ["std", "pro", "4k"]) {
    const { body } = toPlatform(
      plane("kling-3", { prompt: PROMPT, settings: { tier } })
    )
    assert.ok(!("tier" in body))
  }
  assert.throws(
    () =>
      toPlatform(
        plane("kling-3", { prompt: PROMPT, settings: { tier: "turbo" } })
      ),
    /tier/i
  )
})

test("Kling 3.0: aspect ratio exists only on text-to-video", () => {
  const keys = (workflow) =>
    settingsFor(kling3, { workflow }).map(([key]) => key)
  assert.deepEqual(keys("std-text-to-video"), [
    "tier",
    "aspectRatio",
    "duration",
    "sound",
    "multiShots",
    "multiPrompt",
    "cfgScale",
  ])
  assert.deepEqual(keys("4k-image-to-video"), [
    "tier",
    "duration",
    "sound",
    "multiShots",
    "multiPrompt",
    "cfgScale",
  ])
  const withFrame = findWorkflow(kling3, {
    media: { start: [START] },
    settings: { tier: "pro" },
  })
  assert.equal(withFrame.id, "pro-image-to-video")
  assert.deepEqual(
    settingsFor(kling3Turbo, { workflow: "image-to-video" }).map(([k]) => k),
    ["duration", "resolution"]
  )
})

test("an end frame needs a start frame; Turbo, 2.6 and 2.5 take no end frame", () => {
  assert.throws(
    () =>
      toPlatform(plane("kling-3", { prompt: PROMPT, media: { end: [END] } })),
    /Add a start frame before using an end frame/
  )
  for (const model of ["kling-3-turbo", "kling-2.6", "kling-2.5"])
    assert.throws(
      () =>
        toPlatform(
          plane(model, {
            prompt: PROMPT,
            media: { start: [START], end: [END] },
          })
        ),
      /End frame is not supported/
    )
  assert.deepEqual(kling3.roles, { start: 1, end: 1 })
  for (const entry of [kling3Turbo, kling26, kling25])
    assert.deepEqual(entry.roles, { start: 1 })
})

test("prompts are required and capped at the documented lengths", () => {
  for (const model of ["kling-3", "kling-3-turbo", "kling-2.6", "kling-2.5"])
    assert.throws(
      () => toPlatform(plane(model, { prompt: "   " })),
      /A prompt is required/
    )
  assert.throws(
    () => toPlatform(plane("kling-3", { prompt: "a".repeat(2501) })),
    /at most 2,500 characters/
  )
  assert.throws(
    () =>
      toPlatform(
        plane("kling-3-turbo", {
          prompt: "a".repeat(2501),
          media: { start: [START] },
        })
      ),
    /at most 2,500 characters/
  )
  assert.throws(
    () => toPlatform(plane("kling-3-turbo", { prompt: "a".repeat(3073) })),
    /at most 3,072 characters/
  )
  const trimmed = toPlatform(plane("kling-2.6", { prompt: `  ${PROMPT}  ` }))
  assert.equal(trimmed.body.prompt, PROMPT)
})

test("durations are whole seconds in the documented ranges and sets", () => {
  for (const duration of [2, 16, 4.5])
    assert.throws(
      () =>
        toPlatform(
          plane("kling-3", { prompt: PROMPT, settings: { duration } })
        ),
      /duration/i
    )
  for (const model of ["kling-2.6", "kling-2.5"]) {
    assert.throws(
      () =>
        toPlatform(plane(model, { prompt: PROMPT, settings: { duration: 7 } })),
      /choose one of 5, 10/
    )
    const { body } = toPlatform(
      plane(model, { prompt: PROMPT, settings: { duration: "10" } })
    )
    assert.equal(body.duration, 10)
  }
})

test("cfg_scale stays within 0–1 in steps of 0.01", () => {
  for (const model of ["kling-3", "kling-2.6", "kling-2.5"]) {
    assert.throws(
      () =>
        toPlatform(
          plane(model, { prompt: PROMPT, settings: { cfgScale: 0.555 } })
        ),
      /steps of 0\.01/
    )
    assert.throws(
      () =>
        toPlatform(
          plane(model, { prompt: PROMPT, settings: { cfgScale: 1.5 } })
        ),
      /between 0 and 1/
    )
  }
})

test("Kling 3.0 shots: 1–6, prompts ≤512 characters, 1–15 s each", () => {
  const send = (shots) =>
    toPlatform(
      plane("kling-3", {
        prompt: PROMPT,
        settings: { multiShots: true, multiPrompt: JSON.stringify(shots) },
      })
    ).body
  const six = Array.from({ length: 6 }, (_, n) => ({
    prompt: `Shot ${n + 1}`.padEnd(512, "."),
    duration: 15,
  }))
  assert.equal(send(six).multi_prompt.length, 6)
  assert.throws(
    () => send([...six, { prompt: "one more", duration: 2 }]),
    /1–6 shots/
  )
  assert.throws(
    () => send([{ prompt: "x".repeat(513), duration: 3 }]),
    /Shot 1: at most 512/
  )
  assert.throws(
    () => send([{ prompt: "ok", duration: 3 }, { prompt: "  ", duration: 3 }]),
    /Shot 2: describe the shot/
  )
  for (const duration of [0, 16, 2.5])
    assert.throws(
      () => send([{ prompt: "ok", duration }]),
      /1–15 seconds/,
      String(duration)
    )
  assert.throws(
    () =>
      toPlatform(
        plane("kling-3", {
          prompt: PROMPT,
          settings: { multiShots: true, multiPrompt: "not json" },
        })
      ),
    /invalid shots/i
  )
  // Prompts are trimmed; the stored setting is the canonical JSON.
  assert.deepEqual(send([{ prompt: "  wide  ", duration: 4 }]).multi_prompt, [
    { prompt: "wide", duration: 4 },
  ])
})

test("elements and undeclared fields are never sent; shots only with Multi-shot", () => {
  const shots = JSON.stringify([{ prompt: "shot", duration: 3 }])
  const settings = {
    elements: ["123"],
    multiPrompt: shots,
    resolution: "1080p",
    multiShots: true,
  }
  const { body } = toPlatform(plane("kling-3", { prompt: PROMPT, settings }))
  assert.deepEqual(Object.keys(body).sort(), [
    "aspect_ratio",
    "cfg_scale",
    "duration",
    "multi_prompt",
    "multi_shots",
    "prompt",
    "sound",
  ])
  assert.equal(body.multi_shots, true)
  assert.deepEqual(body.multi_prompt, [{ prompt: "shot", duration: 3 }])
  // Multi-shot off: the shot list does not exist, so it is never sent.
  const single = toPlatform(
    plane("kling-3", {
      prompt: PROMPT,
      settings: { multiPrompt: shots, multiShots: false },
    })
  ).body
  assert.equal(single.multi_shots, false)
  assert.ok(!("multi_prompt" in single))
  // Multi-shot on without custom shots keeps the top-level duration (notes).
  const noShots = toPlatform(
    plane("kling-3", { prompt: PROMPT, settings: { multiShots: true } })
  ).body
  assert.ok(!("multi_prompt" in noShots))
  for (const entry of ENTRIES)
    for (const key of Object.keys(entry.settings))
      assert.ok(!/element/i.test(key), `${entry.id}: ${key}`)
  // Kling 2.5 Turbo has no sound or aspect ratio; Turbo has no sound.
  const turbo25 = toPlatform(
    plane("kling-2.5", {
      prompt: PROMPT,
      settings: { sound: false, aspectRatio: "9:16", resolution: "1080p" },
    })
  )
  assert.deepEqual(Object.keys(turbo25.body).sort(), [
    "cfg_scale",
    "duration",
    "prompt",
  ])
  const turbo3 = toPlatform(
    plane("kling-3-turbo", { prompt: PROMPT, settings: { sound: false } })
  )
  assert.ok(!("sound" in turbo3.body))
})

test("Kling 2.6 image-to-video aspect ratio is Auto (omitted) until picked", () => {
  const [[, i2v]] = settingsFor(kling26, { workflow: "image-to-video" }).filter(
    ([key]) => key === "aspectRatio"
  )
  assert.equal(i2v.noDefault, true)
  const [[, t2v]] = settingsFor(kling26, { workflow: "text-to-video" }).filter(
    ([key]) => key === "aspectRatio"
  )
  assert.equal(t2v.default, "16:9")
  const { body } = toPlatform(
    plane("kling-2.6", {
      prompt: PROMPT,
      media: { start: [START] },
      settings: { aspectRatio: "" },
    })
  )
  assert.ok(!("aspect_ratio" in body))
})

test("Kling 2.5 Turbo: Standard needs a start frame, Pro takes text", () => {
  assert.throws(
    () =>
      toPlatform(
        plane("kling-2.5", { prompt: PROMPT, settings: { tier: "standard" } })
      ),
    /Add a start frame to use Kling 2\.5 Turbo/
  )
  assert.equal(kling25.settings.tier.default, "pro")
  const blank = toPlatform(
    plane("kling-2.5", { prompt: PROMPT, settings: { negativePrompt: "  " } })
  )
  assert.ok(!("negative_prompt" in blank.body))
})

test("Motion Control needs a character image and a motion clip, never a duration", () => {
  for (const model of ["kling-3-motion-control", "kling-2.6-motion-control"]) {
    assert.throws(
      () => toPlatform(plane(model, { media: { start: [START] } })),
      /Add a source video/
    )
    assert.throws(
      () => toPlatform(plane(model, { media: { source: [CLIP] } })),
      /Add a start frame/
    )
    // The template's `video` role is our `source`.
    assert.throws(
      () =>
        toPlatform(
          plane(model, {
            media: {
              start: [START],
              video: [item("video", "video", "clip.mp4")],
            },
          })
        ),
      /Video references are not supported/
    )
  }
  for (const entry of [kling3Motion, kling26Motion]) {
    assert.deepEqual(entry.requiredRoles, ["source", "start"])
    assert.deepEqual(entry.roles, { source: 1, start: 1 })
    assert.equal(entry.requirePrompt, false)
    assert.ok(
      !settingsFor(entry).some(([key]) => key === "duration"),
      `${entry.id} has no duration`
    )
  }
})

test("picker placement, badges and categories follow model-catalog §4.1", () => {
  const meta = (entry) => ({
    tabs: entry.tabs,
    badges: entry.badges ?? [],
    category: entry.category,
    icon: entry.icon,
    status: entry.status,
    requirePrompt: entry.requirePrompt,
  })
  const create = {
    tabs: ["create"],
    icon: "kling",
    status: "live",
    requirePrompt: true,
  }
  const motion = {
    tabs: ["motion"],
    icon: "kling",
    status: "live",
    requirePrompt: false,
  }
  assert.deepEqual(meta(kling3), {
    ...create,
    badges: ["TOP", "AUDIO", "4K"],
    category: "GENERAL",
  })
  assert.deepEqual(meta(kling3Turbo), {
    ...create,
    badges: ["FAST"],
    category: "FAST",
  })
  assert.deepEqual(meta(kling26), {
    ...create,
    badges: ["AUDIO"],
    category: "CINEMATIC",
  })
  assert.deepEqual(meta(kling25), {
    ...create,
    badges: ["FAST"],
    category: "FAST",
  })
  assert.deepEqual(meta(kling3Motion), {
    ...motion,
    badges: [],
    category: "MOTION",
  })
  assert.deepEqual(meta(kling26Motion), {
    ...motion,
    badges: [],
    category: "MOTION",
  })

  const ids = (tab) =>
    modelsForSurface("video", tab)
      .map((entry) => entry.id)
      .filter((id) => ENTRIES.some((entry) => entry.id === id))
  assert.deepEqual(ids("create"), [
    "kling-3",
    "kling-3-turbo",
    "kling-2.6",
    "kling-2.5",
  ])
  assert.deepEqual(ids("motion"), [
    "kling-3-motion-control",
    "kling-2.6-motion-control",
  ])
  assert.deepEqual(ids("edit"), [])
})

test("the template's per-tier Kling ids are folded into the tier selects", () => {
  for (const id of [
    "kling-3-std",
    "kling-3-pro",
    "kling-3-4k",
    "kling-3-motion-std",
    "kling-3-motion-pro",
  ])
    assert.throws(() => getModel(id), /Unknown model/)
  for (const entry of ENTRIES) assert.equal(getModel(entry.id), entry)
})
