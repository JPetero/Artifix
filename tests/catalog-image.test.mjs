import assert from "node:assert/strict"
import { test } from "node:test"

import {
  CONSOLE_SCHEMAS,
  DOCS_SCHEMAS,
  assertValidRequest,
  checkEntry,
  enumerateWorkflows,
  samplePlanes,
  uncoveredWorkflows,
} from "./catalog-harness.mjs"

const FILES = {
  soul: ["soul-2", "soul-cinema", "soul-standard", "soul-2-image-to-image"],
  "ai-influencer": ["ai-influencer"],
  "marketing-studio-image": ["marketing-studio-image"],
  "ads-studio": ["ads-studio"],
  "grok-imagine-2": ["grok-imagine-2"],
  "ideogram-4": ["ideogram-4"],
  "qwen-image-3": ["qwen-image-3"],
  "recraft-4.1": ["recraft-4.1", "recraft-4.1-utility"],
  "z-image-turbo": ["z-image-turbo"],
}
const modules = {}
for (const file of Object.keys(FILES))
  modules[file] = await import(`../generation/catalog/models/${file}.ts`)
const entries = Object.values(modules).flatMap((m) => [m.default].flat())
const byId = Object.fromEntries(entries.map((entry) => [entry.id, entry]))

const { toPlatform } = await import("../generation/to-platform.ts")
const { getModel, modelsForSurface } =
  await import("../generation/catalog/index.ts")
const { findWorkflow, normalizeSettings, settingsFor } =
  await import("../generation/catalog/mappers.ts")

// --- Helpers -------------------------------------------------------------------

const UUID = "3db34ab5-3439-4317-9e03-08dc30852e69"
const url = (name, ext = "png") => `https://cdn.example.com/${name}.${ext}`
const refs = (count, ext) =>
  Array.from({ length: count }, (_, n) => ({
    id: `reference-${n}`,
    role: "reference",
    kind: "image",
    url: url(`reference-${n}`, ext),
  }))
const urls = (count, ext) => refs(count, ext).map((item) => item.url)
const plane = (
  model,
  { prompt = "", media = {}, settings = {}, ...rest } = {}
) => ({
  model,
  prompt: { text: prompt },
  media,
  settings,
  ...rest,
})
/** Runs the plane through the harness, then snapshots `toPlatform` (path + body). */
function snapshot(p, expected) {
  assertValidRequest(byId[p.model], p)
  assert.deepEqual(toPlatform(p), expected)
}
const fails = (p, pattern) =>
  assert.throws(() => assertValidRequest(byId[p.model], p), pattern)

// --- The family files ------------------------------------------------------------

test("each family file exports its picker entries", () => {
  for (const [file, ids] of Object.entries(FILES))
    assert.deepEqual(
      [modules[file].default].flat().map((entry) => entry.id),
      ids,
      file
    )
})

const MY_FAMILIES = new Set([
  "soul-2",
  "soul-cinema",
  "soul-standard",
  "marketing-studio-image",
  "ads-studio",
  "grok-image-2",
  "ideogram-4",
  "qwen-image-3",
  "recraft-v4-1",
  "recraft-v4-1-pro",
  "recraft-v4-1-utility",
  "recraft-v4-1-utility-pro",
  "z-image-turbo",
])
const CONSOLE_PATHS = [
  "higgsfield-ai/soul/v2/image-to-image",
  "higgsfield/ai-influencer",
]

test("every documented workflow of these families is reachable, plus 2 console ids", () => {
  const docsPaths = DOCS_SCHEMAS.records
    .filter((r) => MY_FAMILIES.has(r.family) && r.endpointId)
    .map((r) => r.endpointId)
  assert.equal(docsPaths.length, 16)
  for (const path of CONSOLE_PATHS)
    assert.ok(
      CONSOLE_SCHEMAS.records.some((r) => r.endpointId === path),
      path
    )
  const reached = new Set(
    entries.flatMap((entry) => enumerateWorkflows(entry).map((w) => w.path))
  )
  assert.deepEqual([...reached].sort(), [...docsPaths, ...CONSOLE_PATHS].sort())
})

for (const entry of entries) {
  test(`${entry.id} matches its schemas`, () => checkEntry(entry))

  const samples = samplePlanes(entry)
  test(`${entry.id}: samples reach every workflow`, () =>
    assert.deepEqual(uncoveredWorkflows(entry, samples), []))
  for (const sample of samples)
    test(`${entry.id} ${sample.name}`, () => {
      assertValidRequest(entry, sample.plane, { workflow: sample.workflow })
    })
}

test("every entry is public and submit-ready through getModel", () => {
  for (const entry of entries) assert.equal(getModel(entry.id), entry)
})

test("tabs: text-only models in Create, image editors in both, Soul i2i in Edit", () => {
  const mine = (tab) =>
    modelsForSurface("image", tab)
      .map((m) => m.id)
      .filter((id) => id in byId)
  assert.deepEqual(mine("create"), [
    "soul-2",
    "soul-cinema",
    "soul-standard",
    "ai-influencer",
    "marketing-studio-image",
    "ads-studio",
    "grok-imagine-2",
    "ideogram-4",
    "qwen-image-3",
    "recraft-4.1",
    "recraft-4.1-utility",
    "z-image-turbo",
  ])
  assert.deepEqual(mine("edit"), [
    "soul-2-image-to-image",
    "marketing-studio-image",
    "grok-imagine-2",
    "ideogram-4",
    "qwen-image-3",
  ])
  // Soul 2.0 is the default Image model (decisions 4.8).
  assert.equal(modelsForSurface("image")[0]?.id, "soul-2")
})

test("metadata: badges, categories, icons and statuses", () => {
  const meta = Object.fromEntries(
    entries.map((e) => [
      e.id,
      [e.status, e.category, (e.badges ?? []).join(","), e.icon ?? ""],
    ])
  )
  assert.deepEqual(meta, {
    "soul-2": ["live", "PORTRAIT", "TOP", ""],
    "soul-cinema": ["live", "CINEMATIC", "TOP", ""],
    "soul-standard": ["live", "GENERAL", "", ""],
    "soul-2-image-to-image": ["console", "EDIT", "", ""],
    "ai-influencer": ["console", "CHARACTER", "", ""],
    "marketing-studio-image": ["live", "MARKETING", "4K", ""],
    "ads-studio": ["live", "MARKETING", "", ""],
    "grok-imagine-2": ["live", "GENERAL", "", "grok"],
    "ideogram-4": ["live", "DESIGN", "", "ideogram"],
    "qwen-image-3": ["live", "GENERAL", "", "qwen"],
    "recraft-4.1": ["live", "DESIGN", "", "recraft"],
    "recraft-4.1-utility": ["live", "DESIGN", "", "recraft"],
    "z-image-turbo": ["live", "FAST", "FAST", "z-image"],
  })
  assert.deepEqual(byId["grok-imagine-2"].aliases, ["Grok Imagine 2.0"])
})

// --- Snapshots: a minimal and a maximal plane per workflow -----------------------

test("Soul 2.0 text-to-image", () => {
  const prompt = "A portrait in soft window light"
  snapshot(plane("soul-2", { prompt }), {
    path: "higgsfield-ai/soul/v2/standard",
    body: {
      prompt,
      aspect_ratio: "1:1",
      resolution: "720p",
      enhance_prompt: false,
      batch_size: 1,
    },
  })
  snapshot(
    plane("soul-2", {
      prompt,
      settings: {
        aspectRatio: "9:16",
        resolution: "1080p",
        enhancePrompt: true,
        styleId: UUID,
        seed: 1_000_000,
        batchSize: "4",
      },
    }),
    {
      path: "higgsfield-ai/soul/v2/standard",
      body: {
        prompt,
        aspect_ratio: "9:16",
        resolution: "1080p",
        enhance_prompt: true,
        style_id: UUID,
        seed: 1_000_000,
        batch_size: 4,
      },
    }
  )
})

test("Soul Cinema text-to-image (style_id is never sent)", () => {
  const prompt = "Rain on a neon street, anamorphic"
  snapshot(plane("soul-cinema", { prompt }), {
    path: "higgsfield-ai/soul/cinema",
    body: {
      prompt,
      aspect_ratio: "1:1",
      enhance_prompt: false,
      resolution: "720p",
      batch_size: 1,
    },
  })
  snapshot(
    plane("soul-cinema", {
      prompt,
      settings: {
        aspectRatio: "3:2",
        enhancePrompt: true,
        resolution: "1080p",
        seed: 42,
        batchSize: 4,
        styleId: UUID,
      },
    }),
    {
      path: "higgsfield-ai/soul/cinema",
      body: {
        prompt,
        aspect_ratio: "3:2",
        enhance_prompt: true,
        resolution: "1080p",
        seed: 42,
        batch_size: 4,
      },
    }
  )
})

test("Soul Standard text-to-image (4:3 default, one steering image)", () => {
  const prompt = "A ceramicist at work"
  snapshot(plane("soul-standard", { prompt }), {
    path: "higgsfield-ai/soul/standard",
    body: {
      prompt,
      aspect_ratio: "4:3",
      enhance_prompt: false,
      style_strength: 1,
      resolution: "720p",
      batch_size: 1,
    },
  })
  snapshot(
    plane("soul-standard", {
      prompt,
      media: { reference: refs(1) },
      settings: {
        aspectRatio: "16:9",
        enhancePrompt: true,
        styleId: UUID,
        styleStrength: 0.35,
        resolution: "1080p",
        seed: 7,
        batchSize: "4",
      },
    }),
    {
      path: "higgsfield-ai/soul/standard",
      body: {
        prompt,
        image_reference_url: url("reference-0"),
        aspect_ratio: "16:9",
        enhance_prompt: true,
        style_id: UUID,
        style_strength: 0.35,
        resolution: "1080p",
        seed: 7,
        batch_size: 4,
      },
    }
  )
})

test("Soul 2.0 Image to Image (console; enhance_prompt is not offered)", () => {
  const prompt = "Same scene at golden hour"
  const media = { reference: refs(1) }
  snapshot(plane("soul-2-image-to-image", { prompt, media }), {
    path: "higgsfield-ai/soul/v2/image-to-image",
    body: {
      prompt,
      image_url: url("reference-0"),
      aspect_ratio: "4:3",
      resolution: "720p",
      batch_size: 1,
    },
  })
  snapshot(
    plane("soul-2-image-to-image", {
      prompt,
      media,
      settings: {
        aspectRatio: "2:3",
        resolution: "1080p",
        styleId: UUID,
        seed: 99,
        batchSize: "4",
        enhancePrompt: false,
      },
    }),
    {
      path: "higgsfield-ai/soul/v2/image-to-image",
      body: {
        prompt,
        image_url: url("reference-0"),
        aspect_ratio: "2:3",
        resolution: "1080p",
        style_id: UUID,
        seed: 99,
        batch_size: 4,
      },
    }
  )
})

test("AI Influencer (console; the prompt box is the brief)", () => {
  snapshot(plane("ai-influencer"), {
    path: "higgsfield/ai-influencer",
    body: { tier: "normal" },
  })
  const prompt = "A cheerful street-food reviewer"
  snapshot(
    plane("ai-influencer", {
      prompt,
      media: { reference: refs(1, "webp") },
      settings: { characterType: "cats", seed: 123 },
    }),
    {
      path: "higgsfield/ai-influencer",
      body: {
        brief: prompt,
        image_url: url("reference-0", "webp"),
        tier: "cats",
        seed: 123,
      },
    }
  )
})

test("Marketing Studio Image: one workflow per version, 2.5 Flare by default", () => {
  const prompt = "A perfume bottle on wet black stone"
  const defaults = {
    prompt,
    quality: "high",
    resolution: "2k",
    aspect_ratio: "auto",
    moderation: "auto",
  }
  for (const [version, path] of [
    [undefined, "marketing-studio/image/flare"],
    ["sunburst", "marketing-studio/image/sunburst"],
    ["alpha", "marketing-studio/image"],
  ])
    snapshot(
      plane("marketing-studio-image", {
        prompt,
        settings: version ? { version } : {},
      }),
      { path, body: defaults }
    )
  const max = (version, quality, extra) =>
    plane("marketing-studio-image", {
      prompt,
      media: { reference: refs(16, "webp") },
      settings: { version, quality, moderation: "low", ...extra },
    })
  snapshot(max("flare", "max", { resolution: "4k", aspectRatio: "21:9" }), {
    path: "marketing-studio/image/flare",
    body: {
      prompt,
      image_urls: urls(16, "webp"),
      quality: "max",
      resolution: "4k",
      aspect_ratio: "21:9",
      moderation: "low",
    },
  })
  snapshot(
    max("sunburst", "xhigh", { resolution: "1k", aspectRatio: "9:16" }),
    {
      path: "marketing-studio/image/sunburst",
      body: {
        prompt,
        image_urls: urls(16, "webp"),
        quality: "xhigh",
        resolution: "1k",
        aspect_ratio: "9:16",
        moderation: "low",
      },
    }
  )
  snapshot(max("alpha", "medium", { resolution: "4k", aspectRatio: "3:4" }), {
    path: "marketing-studio/image",
    body: {
      prompt,
      image_urls: urls(16, "webp"),
      quality: "medium",
      resolution: "4k",
      aspect_ratio: "3:4",
      moderation: "low",
    },
  })
})

test("Ads Studio", () => {
  const prompt =
    "Launch ads for a reusable bottle that keeps drinks cold for 24 hours"
  snapshot(plane("ads-studio", { prompt }), {
    path: "higgsfield/ads-studio/v1.0",
    body: { prompt, batch_size: 1, aspect_ratio: "1:1" },
  })
  snapshot(
    plane("ads-studio", {
      prompt,
      media: { reference: refs(10) },
      settings: {
        niche: "Outdoor gear",
        targetAudience: "Hikers aged 25 to 40",
        language: "German",
        batchSize: 8,
        aspectRatio: "1:3",
      },
    }),
    {
      path: "higgsfield/ads-studio/v1.0",
      body: {
        prompt,
        image_urls: urls(10),
        niche: "Outdoor gear",
        language: "German",
        batch_size: 8,
        aspect_ratio: "1:3",
        target_audience: "Hikers aged 25 to 40",
      },
    }
  )
})

test("Grok Image 2.0: text-to-image and edit on one path", () => {
  const prompt = "A chrome tiger, poster style"
  snapshot(plane("grok-imagine-2", { prompt }), {
    path: "xai/grok-imagine-image-2.0",
    body: { prompt, quality: "medium", resolution: "1k", aspect_ratio: "auto" },
  })
  snapshot(
    plane("grok-imagine-2", {
      prompt,
      media: { reference: refs(10) },
      settings: { quality: "low", resolution: "2k", aspectRatio: "2:1" },
    }),
    {
      path: "xai/grok-imagine-image-2.0",
      body: {
        prompt,
        image_urls: urls(10),
        quality: "low",
        resolution: "2k",
        aspect_ratio: "2:1",
      },
    }
  )
})

test("Ideogram 4.0: text-to-image and remix", () => {
  const prompt = "Hi"
  snapshot(plane("ideogram-4", { prompt }), {
    path: "ideogram/v4.0",
    body: { prompt, aspect_ratio: "1:1", rendering_speed: "DEFAULT" },
  })
  const long = "p".repeat(2048)
  snapshot(
    plane("ideogram-4", {
      prompt: long,
      // image_weight belongs to Remix only.
      settings: {
        aspectRatio: "23:9",
        renderingSpeed: "QUALITY",
        imageWeight: 80,
      },
    }),
    {
      path: "ideogram/v4.0",
      body: { prompt: long, aspect_ratio: "23:9", rendering_speed: "QUALITY" },
    }
  )
  const media = { reference: refs(1) }
  snapshot(plane("ideogram-4", { prompt, media }), {
    path: "ideogram/v4.0",
    body: {
      prompt,
      image_url: url("reference-0"),
      aspect_ratio: "1:1",
      rendering_speed: "DEFAULT",
    },
  })
  snapshot(
    plane("ideogram-4", {
      prompt: long,
      media,
      settings: {
        aspectRatio: "9:23",
        renderingSpeed: "TURBO",
        imageWeight: 100,
      },
    }),
    {
      path: "ideogram/v4.0",
      body: {
        prompt: long,
        image_url: url("reference-0"),
        aspect_ratio: "9:23",
        rendering_speed: "TURBO",
        image_weight: 100,
      },
    }
  )
})

test("Qwen Image 3: no references → text-to-image, 1–3 → edit", () => {
  const prompt = "一只在雪地里的狐狸, watercolor"
  const enhancement = { prompt_extend: true, enable_thinking: true }
  snapshot(plane("qwen-image-3", { prompt }), {
    path: "alibaba/qwen-image-3/text-to-image",
    body: {
      prompt,
      resolution: "1k",
      aspect_ratio: "1:1",
      ...enhancement,
      prompt_extend_mode: "direct",
    },
  })
  snapshot(
    plane("qwen-image-3", {
      prompt,
      settings: {
        seed: 2_147_483_647,
        resolution: "2k",
        aspectRatio: "21:9",
        promptExtend: true,
        enableThinking: false,
        negativePrompt: "blurry, text",
        promptExtendMode: "agent",
      },
    }),
    {
      path: "alibaba/qwen-image-3/text-to-image",
      body: {
        prompt,
        seed: 2_147_483_647,
        resolution: "2k",
        aspect_ratio: "21:9",
        prompt_extend: true,
        enable_thinking: false,
        negative_prompt: "blurry, text",
        prompt_extend_mode: "agent",
      },
    }
  )
  snapshot(plane("qwen-image-3", { prompt, media: { reference: refs(1) } }), {
    path: "alibaba/qwen-image-3/edit",
    body: {
      prompt,
      image_urls: urls(1),
      resolution: "1k",
      aspect_ratio: "1:1",
      ...enhancement,
      prompt_extend_mode: "direct",
    },
  })
  snapshot(
    plane("qwen-image-3", {
      prompt,
      media: { reference: refs(3) },
      settings: {
        seed: 0,
        resolution: "2k",
        aspectRatio: "9:7",
        promptExtend: false,
        enableThinking: false,
        negativePrompt: "extra fingers",
        // Single value on edit: always "direct".
        promptExtendMode: "agent",
      },
    }),
    {
      path: "alibaba/qwen-image-3/edit",
      body: {
        prompt,
        image_urls: urls(3),
        seed: 0,
        resolution: "2k",
        aspect_ratio: "9:7",
        prompt_extend: false,
        enable_thinking: false,
        negative_prompt: "extra fingers",
        prompt_extend_mode: "direct",
      },
    }
  )
})

for (const [id, base] of [
  ["recraft-4.1", "recraft/v4.1"],
  ["recraft-4.1-utility", "recraft/v4.1/utility"],
])
  test(`${id}: the Resolution select picks the standard or Pro path`, () => {
    const prompt = "A flat fox logo, two colors"
    snapshot(plane(id, { prompt }), {
      path: `${base}/text-to-image`,
      body: {
        prompt,
        aspect_ratio: "1:1",
        output_format: "jpg",
        resolution: "1k",
      },
    })
    const long = "r".repeat(10000)
    snapshot(
      plane(id, {
        prompt: long,
        settings: {
          resolution: "1k",
          aspectRatio: "14:10",
          outputFormat: "webp",
        },
      }),
      {
        path: `${base}/text-to-image`,
        body: {
          prompt: long,
          aspect_ratio: "14:10",
          output_format: "webp",
          resolution: "1k",
        },
      }
    )
    snapshot(plane(id, { prompt, settings: { resolution: "2k" } }), {
      path: `${base}/pro/text-to-image`,
      body: {
        prompt,
        aspect_ratio: "1:1",
        output_format: "jpg",
        resolution: "2k",
      },
    })
    snapshot(
      plane(id, {
        prompt: long,
        settings: {
          resolution: "2k",
          aspectRatio: "10:14",
          outputFormat: "png",
        },
      }),
      {
        path: `${base}/pro/text-to-image`,
        body: {
          prompt: long,
          aspect_ratio: "10:14",
          output_format: "png",
          resolution: "2k",
        },
      }
    )
  })

test("Z-Image Turbo", () => {
  const prompt = "A quick sketch of a bicycle"
  snapshot(plane("z-image-turbo", { prompt }), {
    path: "z-image/turbo",
    body: {
      prompt,
      resolution: "1k",
      aspect_ratio: "1:1",
      prompt_extend: false,
    },
  })
  const long = "z".repeat(800)
  snapshot(
    plane("z-image-turbo", {
      prompt: long,
      settings: {
        seed: 0,
        resolution: "2k",
        aspectRatio: "7:9",
        promptExtend: true,
      },
    }),
    {
      path: "z-image/turbo",
      body: {
        prompt: long,
        seed: 0,
        resolution: "2k",
        aspect_ratio: "7:9",
        prompt_extend: true,
      },
    }
  )
})

// --- Rules ---------------------------------------------------------------------------

test("Soul: Soul ID fields, null seeds and style_strength on 2.0 are never sent", () => {
  for (const id of [
    "soul-2",
    "soul-cinema",
    "soul-standard",
    "soul-2-image-to-image",
  ]) {
    const entry = byId[id]
    for (const key of Object.keys(entry.settings))
      assert.ok(!/customReference/.test(key), `${id}: ${key}`)
    const media = id === "soul-2-image-to-image" ? { reference: refs(1) } : {}
    const { body } = assertValidRequest(
      entry,
      plane(id, {
        prompt: "x",
        media,
        settings: {
          seed: "",
          customReferenceId: UUID,
          customReferenceStrength: 0.5,
        },
      })
    )
    assert.ok(!("seed" in body) && !("custom_reference_id" in body), id)
    assert.ok(!("custom_reference_strength" in body), id)
  }
  assert.ok(!("styleStrength" in byId["soul-2"].settings))
  assert.equal(byId["soul-2"].settings.batchSize.integer, true)
  fails(plane("soul-2", { prompt: "x", settings: { seed: 0 } }), /seed/i)
  fails(
    plane("soul-2", { prompt: "x", settings: { batchSize: "2" } }),
    /batch size/i
  )
  fails(plane("soul-2", { prompt: " " }), /prompt is required/)
  fails(
    plane("soul-2", { prompt: "x", media: { reference: refs(1) } }),
    /not supported/
  )
  fails(
    plane("soul-standard", { prompt: "x", media: { reference: refs(2) } }),
    /maximum 1/
  )
})

test("Soul 2.0 Image to Image needs its reference photo", () => {
  fails(plane("soul-2-image-to-image", { prompt: "x" }), /image reference/)
  assert.deepEqual(byId["soul-2-image-to-image"].requiredRoles, ["reference"])
  assert.equal(byId["soul-2-image-to-image"].sources[0].kind, "console")
})

test("Marketing Studio Image: the version is UI-only and quality follows it", () => {
  const entry = byId["marketing-studio-image"]
  const at = (settings, media = {}) =>
    plane("marketing-studio-image", { prompt: "x", settings, media })
  const { body } = assertValidRequest(entry, at({ version: "alpha" }))
  for (const key of ["version", "enhance_prompt", "preset_id"])
    assert.ok(!(key in body), key)
  fails(at({ version: "alpha", quality: "xhigh" }), /quality/i)
  const alpha = findWorkflow(entry, {
    media: {},
    settings: { version: "alpha" },
  })
  assert.equal(alpha.id, "alpha")
  assert.deepEqual(
    normalizeSettings(entry, { version: "alpha", quality: "max" }, alpha)
      .quality,
    "high"
  )
  assert.equal(findWorkflow(entry, { media: {}, settings: {} }).id, "flare")
  fails(at({}, { reference: refs(17) }), /maximum 16/)
  fails(at({}, { reference: refs(1, "gif") }), /GIF files are not supported/)
  fails(
    plane("marketing-studio-image", { prompt: "x".repeat(5001) }),
    /at most 5,000/
  )
})

test("Marketing Studio Image: Preset mode sends enhance_prompt with a preset and 1–2 images", () => {
  const entry = byId["marketing-studio-image"]
  const PRESET = "c2143317-f28d-4c3c-a0b8-39bd547e08a7"
  const at = (settings, media = { reference: refs(2) }) =>
    plane("marketing-studio-image", {
      prompt: "x",
      inputMode: "preset",
      settings,
      media,
    })
  for (const [version, path] of [
    [undefined, "marketing-studio/image/flare"],
    ["sunburst", "marketing-studio/image/sunburst"],
    ["alpha", "marketing-studio/image"],
  ]) {
    const { path: sent, body } = assertValidRequest(
      entry,
      at({ ...(version ? { version } : {}), presetId: PRESET })
    )
    assert.equal(sent, path)
    assert.equal(body.enhance_prompt, true)
    assert.equal(body.preset_id, PRESET)
    assert.equal(body.image_urls.length, 2)
    assert.equal(body.quality, "high")
  }
  // Flare and Sunburst keep every quality; 2.0 Alpha is locked to high.
  assert.equal(
    assertValidRequest(entry, at({ presetId: PRESET, quality: "max" })).body
      .quality,
    "max"
  )
  assert.equal(
    assertValidRequest(
      entry,
      at({ version: "alpha", presetId: PRESET, quality: "low" })
    ).body.quality,
    "high"
  )
  fails(at({}), /Choose a preset/)
  fails(at({ presetId: PRESET }, {}), /Add an image reference/)
  fails(at({ presetId: PRESET }, { reference: refs(3) }), /maximum 2/)
  // The references mode never sends the preset fields.
  const { body } = assertValidRequest(
    entry,
    plane("marketing-studio-image", {
      prompt: "x",
      settings: { presetId: PRESET },
      media: { reference: refs(3) },
    })
  )
  assert.ok(!("enhance_prompt" in body) && !("preset_id" in body))
})

test("Ads Studio: blank text settings are omitted, limits are enforced", () => {
  const entry = byId["ads-studio"]
  const ad = (settings = {}, extra = {}) =>
    plane("ads-studio", { prompt: "A brief", settings, ...extra })
  const { body } = assertValidRequest(
    entry,
    ad({ niche: "  ", targetAudience: "", language: "" })
  )
  assert.deepEqual(Object.keys(body).sort(), [
    "aspect_ratio",
    "batch_size",
    "prompt",
  ])
  assert.equal(entry.settings.batchSize.max, 8)
  fails(ad({ batchSize: 9 }), /between 1 and 8/)
  fails(ad({ batchSize: 0 }), /between 1 and 8/)
  fails(ad({ niche: "n".repeat(1001) }), /1000 characters/)
  fails(ad({ language: "l".repeat(81) }), /80 characters/)
  fails(ad({ targetAudience: "t".repeat(2001) }), /2000 characters/)
  fails(ad({ aspectRatio: "auto" }), /aspect ratio/i)
  fails(ad({}, { prompt: "   " }), /prompt is required/)
  fails(ad({}, { prompt: "b".repeat(8001) }), /at most 8,000/)
  fails(ad({}, { media: { reference: refs(11) } }), /maximum 10/)
  assert.deepEqual(entry.tabs, ["create"])
})

test("Grok Image 2.0: no 4k, at most 10 references, prompt always required", () => {
  fails(
    plane("grok-imagine-2", { prompt: "x", settings: { resolution: "4k" } }),
    /resolution/i
  )
  fails(
    plane("grok-imagine-2", { prompt: "x", media: { reference: refs(11) } }),
    /maximum 10/
  )
  fails(
    plane("grok-imagine-2", { media: { reference: refs(1) } }),
    /prompt is required/
  )
})

test("Ideogram 4.0: one remix image, image_weight only once set, no resolution", () => {
  const remix = assertValidRequest(
    byId["ideogram-4"],
    plane("ideogram-4", {
      prompt: "Make it a poster",
      media: { reference: refs(1) },
      settings: { resolution: "2k" },
    })
  )
  assert.ok(!("image_weight" in remix.body) && !("resolution" in remix.body))
  assert.equal(typeof remix.body.image_url, "string")
  fails(plane("ideogram-4", { prompt: "x" }), /at least 2/)
  fails(
    plane("ideogram-4", { prompt: "xx", media: { reference: refs(2) } }),
    /maximum 1/
  )
  fails(
    plane("ideogram-4", {
      prompt: "xx",
      media: { reference: refs(1) },
      settings: { imageWeight: 0 },
    }),
    /between 1 and 100/
  )
  const keys = (workflow) =>
    settingsFor(byId["ideogram-4"], { workflow }).map(([k]) => k)
  assert.ok(keys("remix").includes("imageWeight"))
  assert.ok(!keys("text-to-image").includes("imageWeight"))
})

test("Qwen Image 3: Prompt extend off turns Thinking off; the edit mode is fixed", () => {
  const entry = byId["qwen-image-3"]
  for (const media of [{}, { reference: refs(2) }]) {
    const { body } = assertValidRequest(
      entry,
      plane("qwen-image-3", {
        prompt: "x",
        media,
        settings: { promptExtend: false, enableThinking: true },
      })
    )
    assert.equal(body.prompt_extend, false)
    assert.equal(body.enable_thinking, false)
  }
  fails(
    plane("qwen-image-3", { prompt: "x", media: { reference: refs(4) } }),
    /maximum 3/
  )
  fails(
    plane("qwen-image-3", {
      prompt: "x",
      settings: { promptExtendMode: "smart" },
    }),
    /choose one of/
  )
  const keys = (workflow) => settingsFor(entry, { workflow }).map(([k]) => k)
  assert.ok(keys("text-to-image").includes("promptExtendMode"))
  assert.ok(!keys("edit").includes("promptExtendMode"))
  const { body } = assertValidRequest(
    entry,
    plane("qwen-image-3", { prompt: "x", settings: { negativePrompt: "  " } })
  )
  assert.ok(!("negative_prompt" in body))
  assert.ok("prompt_extend" in body && "enable_thinking" in body)
})

test("Recraft V4.1: text only, resolution is sent fixed per path", () => {
  for (const id of ["recraft-4.1", "recraft-4.1-utility"]) {
    assert.deepEqual(byId[id].roles, {})
    fails(
      plane(id, { prompt: "x", media: { reference: refs(1) } }),
      /not supported/
    )
    fails(
      plane(id, { prompt: "x", settings: { resolution: "4k" } }),
      /resolution/i
    )
    fails(plane(id, { prompt: "x".repeat(10001) }), /at most 10,000/)
  }
})

test("Z-Image Turbo: 800 characters, text only", () => {
  fails(plane("z-image-turbo", { prompt: "z".repeat(801) }), /at most 800/)
  fails(
    plane("z-image-turbo", { prompt: "x", media: { reference: refs(1) } }),
    /not supported/
  )
  fails(
    plane("z-image-turbo", { prompt: "x", settings: { aspectRatio: "auto" } }),
    /aspect ratio/i
  )
})

test("AI Influencer: optional brief up to 4,000 characters, one identity photo", () => {
  const entry = byId["ai-influencer"]
  assert.equal(entry.requirePrompt, false)
  fails(plane("ai-influencer", { prompt: "b".repeat(4001) }), /at most 4,000/)
  fails(plane("ai-influencer", { media: { reference: refs(2) } }), /maximum 1/)
  fails(
    plane("ai-influencer", { settings: { characterType: "dragons" } }),
    /choose one of/
  )
  fails(plane("ai-influencer", { settings: { seed: 0 } }), /seed/i)
  const { body } = assertValidRequest(
    entry,
    plane("ai-influencer", { prompt: "  " })
  )
  assert.deepEqual(body, { tier: "normal" })
})
