// Phase 4 family tests: Genjutsu, Cinema Studio 4.0, Grok Imagine Video 1.5,
// Hailuo 2.3, MiniMax H3, LTX-2.5 (Fast, Pro) and PixVerse V6.
import assert from "node:assert/strict"
import { existsSync } from "node:fs"
import { test } from "node:test"
import { fileURLToPath } from "node:url"

import {
  DOCS_SCHEMAS,
  assertValidRequest,
  checkEntry,
  enumerateWorkflows,
  samplePlanes,
  uncoveredWorkflows,
} from "./catalog-harness.mjs"

const MODELS_DIR = "../generation/catalog/models"
const genjutsuFile = await import(`${MODELS_DIR}/genjutsu.ts`)
const cinemaFile = await import(`${MODELS_DIR}/cinema-studio-4.ts`)
const grokFile = await import(`${MODELS_DIR}/grok-imagine-video-1.5.ts`)
const hailuoFile = await import(`${MODELS_DIR}/minimax-hailuo-2.3.ts`)
const h3File = await import(`${MODELS_DIR}/minimax-h3.ts`)
const ltxFile = await import(`${MODELS_DIR}/ltx-2.5.ts`)
const pixverseFile = await import(`${MODELS_DIR}/pixverse-6.ts`)

const { MODELS, getModel, modelsForSurface } =
  await import("../generation/catalog/index.ts")
const { findWorkflow, normalizeSettings, settingsFor } =
  await import("../generation/catalog/mappers.ts")
const { toPlatform } = await import("../generation/to-platform.ts")

const { genjutsu, genjutsuWithRestyle, RESTYLE_PRESETS } = genjutsuFile
const { cinemaStudio4 } = cinemaFile
const { grokImagineVideo15: grok } = grokFile
const { hailuo23 } = hailuoFile
const { minimaxH3 } = h3File
const { ltx25Fast, ltx25Pro } = ltxFile
const { pixverse6 } = pixverseFile

const FILES = {
  "genjutsu.ts": [genjutsuFile.default, ["genjutsu"]],
  "cinema-studio-4.ts": [cinemaFile.default, ["cinema-studio-4"]],
  "grok-imagine-video-1.5.ts": [grokFile.default, ["grok-imagine-video-1.5"]],
  "minimax-hailuo-2.3.ts": [hailuoFile.default, ["minimax-hailuo-2.3"]],
  "minimax-h3.ts": [h3File.default, ["minimax-h3"]],
  "ltx-2.5.ts": [ltxFile.default, ["ltx-2.5-fast", "ltx-2.5-pro"]],
  "pixverse-6.ts": [pixverseFile.default, ["pixverse-6"]],
}
const ENTRIES = Object.values(FILES).flatMap(([models]) => models)
const FAMILIES = [
  "genjutsu",
  "cinema-studio-4",
  "grok-video-1-5",
  "hailuo-2-3",
  "minimax-h3",
  "ltx-2-5",
  "pixverse-v6",
]

const UUID = "3db34ab5-3439-4317-9e03-08dc30852e69"

// --- Media and plane helpers ---------------------------------------------------

const EXT = {
  source: "mp4",
  start: "png",
  end: "png",
  reference: "png",
  video: "mp4",
  audio: "wav",
}
const item = (role, n, ext = EXT[role]) => ({
  id: `${role}-${n}`,
  role,
  url: `https://cdn.example.com/${role}-${n}.${ext}`,
})
const many = (role, count) =>
  Array.from({ length: count }, (_, n) => item(role, n))
const one = (role) => many(role, 1)
const urlsOf = (items) => items.map((i) => i.url)
const plane = (
  model,
  { mode, prompt = "", media = {}, settings = {} } = {}
) => ({
  model,
  ...(mode ? { inputMode: mode } : {}),
  prompt: { text: prompt },
  media,
  settings,
})

// --- Files, coverage and the harness --------------------------------------------

test("each family file exports its picker entries", () => {
  for (const [file, [models, ids]] of Object.entries(FILES))
    assert.deepEqual(
      models.map((entry) => entry.id),
      ids,
      file
    )
})

test("the old LTX template files are replaced by ltx-2.5.ts", () => {
  for (const name of ["ltx-2.5-fast.ts", "ltx-2.5-pro.ts"])
    assert.ok(
      !existsSync(
        fileURLToPath(new URL(`${MODELS_DIR}/${name}`, import.meta.url))
      ),
      name
    )
})

test("all 16 documented endpoints of these families are reachable (19 workflows)", () => {
  const documented = DOCS_SCHEMAS.records
    .filter((record) => FAMILIES.includes(record.family))
    .map((record) => record.endpointId)
    .sort()
  const workflows = ENTRIES.flatMap((entry) => enumerateWorkflows(entry))
  assert.equal(documented.length, 16)
  assert.equal(workflows.length, 19)
  assert.deepEqual(
    [...new Set(workflows.map((w) => w.path))].sort(),
    documented
  )
})

test("all entries are installed and listed in their tabs", () => {
  for (const entry of ENTRIES) assert.equal(getModel(entry.id), entry)
  const create = modelsForSurface("video", "create").map((m) => m.id)
  for (const id of [
    "cinema-studio-4",
    "grok-imagine-video-1.5",
    "minimax-hailuo-2.3",
    "minimax-h3",
    "ltx-2.5-fast",
    "ltx-2.5-pro",
    "pixverse-6",
  ])
    assert.ok(create.includes(id), id)
  assert.ok(!create.includes("genjutsu"))
  assert.ok(modelsForSurface("video", "edit").some((m) => m.id === "genjutsu"))
  assert.ok(
    modelsForSurface("video", "motion").some((m) => m.id === "genjutsu")
  )
  assert.ok(
    MODELS.every(
      (m) => !m.workflows?.some((w) => w.path.startsWith("higgsfiled/"))
    )
  )
})

test("icons exist, and Higgsfield models have none (decisions 13.22)", () => {
  for (const entry of ENTRIES) {
    if (entry.provider === "Higgsfield")
      assert.equal(entry.icon, undefined, entry.id)
    else
      assert.ok(
        existsSync(
          fileURLToPath(
            new URL(`../public/model-icons/${entry.icon}.svg`, import.meta.url)
          )
        ),
        `${entry.id}: ${entry.icon}.svg`
      )
  }
})

// The installed Genjutsu has Restyle; the harness fills its required preset.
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

// --- toPlatform snapshots: a minimal and a maximal plane per workflow -----------

const SRC = one("source")
const START = one("start")
const END = one("end")
const REF1 = one("reference")
const REF5 = many("reference", 5)
const REF7 = many("reference", 7)
const REF8 = many("reference", 8)
const REF9 = many("reference", 9)
const REF30 = many("reference", 30)
const VID1 = one("video")
const VID3 = many("video", 3)
const VID10 = many("video", 10)
const AUD1 = one("audio")
const AUD3 = many("audio", 3)
const AUD10 = many("audio", 10)

const PROMPT = "A slow dolly shot of a lighthouse at dawn"
const CINEMA_CREATIVE = {
  settings: {
    cameraModel: "35mm-film",
    cameraLens: "vintage-anamorphic",
    cameraAperture: "f11-deep-focus",
    cameraMovement: "helicopter-shot",
    light: "contre-jour",
    colorPalette: "crimson-vigi",
    genre: "noir",
    era: "1960s",
    pacing: "single-shot",
  },
  body: {
    camera_model: "35mm-film",
    camera_lens: "vintage-anamorphic",
    camera_aperture: "f11-deep-focus",
    camera_movement: "helicopter-shot",
    light: "contre-jour",
    color_palette: "crimson-vigi",
    genre: "noir",
    era: "1960s",
    pacing: "single-shot",
  },
}
const H3_DEFAULTS = { duration: 5, resolution: "2K", aigc_watermark: false }
const LTX_DEFAULTS = {
  aspect_ratio: "16:9",
  duration: 6,
  fps: 25,
  resolution: "720p",
  generate_audio: true,
}
const PIX_DEFAULTS = { duration: 5, resolution: "720p", generate_audio: true }

const SNAPSHOTS = [
  // Genjutsu
  {
    name: "genjutsu motion transfer, minimal",
    entry: genjutsu,
    workflow: "motion-transfer",
    plane: plane("genjutsu", {
      mode: "motion-transfer",
      media: { source: SRC, reference: REF1 },
    }),
    path: "higgsfield/genjutsu/motion-transfer/v1.0",
    body: {
      resolution: "720p",
      video_url: SRC[0].url,
      image_urls: urlsOf(REF1),
    },
  },
  {
    name: "genjutsu motion transfer, maximal",
    entry: genjutsu,
    workflow: "motion-transfer",
    plane: plane("genjutsu", {
      mode: "motion-transfer",
      prompt: "  Make them dance on the rooftop  ",
      media: { source: SRC, reference: REF8 },
      settings: { resolution: "1080p" },
    }),
    path: "higgsfield/genjutsu/motion-transfer/v1.0",
    body: {
      prompt: "Make them dance on the rooftop",
      resolution: "1080p",
      video_url: SRC[0].url,
      image_urls: urlsOf(REF8),
    },
  },
  {
    name: "genjutsu object swap, minimal",
    entry: genjutsu,
    workflow: "object-swap",
    plane: plane("genjutsu", {
      mode: "object-swap",
      media: { source: SRC, reference: REF1 },
    }),
    path: "higgsfield/genjutsu/object-swap/v1.0",
    body: {
      resolution: "720p",
      video_url: SRC[0].url,
      image_urls: urlsOf(REF1),
    },
  },
  {
    name: "genjutsu object swap, maximal",
    entry: genjutsu,
    workflow: "object-swap",
    plane: plane("genjutsu", {
      mode: "object-swap",
      prompt: "Swap the mug for the red can",
      media: { source: SRC, reference: REF8 },
      settings: { resolution: "480p" },
    }),
    path: "higgsfield/genjutsu/object-swap/v1.0",
    body: {
      prompt: "Swap the mug for the red can",
      resolution: "480p",
      video_url: SRC[0].url,
      image_urls: urlsOf(REF8),
    },
  },
  {
    name: "genjutsu restyle, minimal",
    entry: genjutsuWithRestyle,
    workflow: "restyle",
    plane: plane(genjutsuWithRestyle.id, {
      mode: "restyle",
      media: { source: SRC },
      settings: { presetId: UUID },
    }),
    path: "higgsfield/genjutsu/restyle/v1.0",
    body: { preset_id: UUID, resolution: "720p", video_url: SRC[0].url },
  },
  {
    name: "genjutsu restyle, maximal",
    entry: genjutsuWithRestyle,
    workflow: "restyle",
    plane: plane(genjutsuWithRestyle.id, {
      mode: "restyle",
      prompt: "Keep the faces recognizable",
      media: { source: SRC, reference: REF5 },
      settings: { presetId: UUID, resolution: "1080p" },
    }),
    path: "higgsfield/genjutsu/restyle/v1.0",
    body: {
      prompt: "Keep the faces recognizable",
      preset_id: UUID,
      resolution: "1080p",
      video_url: SRC[0].url,
      image_urls: urlsOf(REF5),
    },
  },
  // Cinema Studio 4.0
  {
    name: "cinema studio text, minimal",
    entry: cinemaStudio4,
    workflow: "text-to-video",
    plane: plane("cinema-studio-4", { mode: "text", prompt: PROMPT }),
    path: "higgsfield/cinema-studio/4.0",
    body: {
      prompt: PROMPT,
      aspect_ratio: "16:9",
      duration: 5,
      resolution: "720p",
      generate_audio: true,
    },
  },
  {
    name: "cinema studio text, maximal",
    entry: cinemaStudio4,
    workflow: "text-to-video",
    plane: plane("cinema-studio-4", {
      mode: "text",
      prompt: PROMPT,
      settings: {
        aspectRatio: "21:9",
        duration: 30,
        resolution: "480p",
        generateAudio: false,
        ...CINEMA_CREATIVE.settings,
      },
    }),
    path: "higgsfield/cinema-studio/4.0",
    body: {
      prompt: PROMPT,
      aspect_ratio: "21:9",
      duration: 30,
      resolution: "480p",
      generate_audio: false,
      ...CINEMA_CREATIVE.body,
    },
  },
  {
    name: "cinema studio references, minimal",
    entry: cinemaStudio4,
    workflow: "reference-to-video",
    plane: plane("cinema-studio-4", {
      mode: "references",
      prompt: PROMPT,
      media: { reference: REF1 },
    }),
    path: "higgsfield/cinema-studio/4.0",
    body: {
      prompt: PROMPT,
      aspect_ratio: "16:9",
      duration: 5,
      resolution: "720p",
      generate_audio: true,
      image_urls: urlsOf(REF1),
    },
  },
  {
    name: "cinema studio references, maximal (50 items and tokens)",
    entry: cinemaStudio4,
    workflow: "reference-to-video",
    plane: plane("cinema-studio-4", {
      mode: "references",
      prompt: "<<<image_30>>> walks past <<<video_10>>> to <<<audio_10>>>",
      media: { reference: REF30, video: VID10, audio: AUD10 },
      settings: {
        aspectRatio: "9:16",
        duration: 4,
        ...CINEMA_CREATIVE.settings,
      },
    }),
    path: "higgsfield/cinema-studio/4.0",
    body: {
      prompt: "<<<image_30>>> walks past <<<video_10>>> to <<<audio_10>>>",
      aspect_ratio: "9:16",
      duration: 4,
      resolution: "720p",
      generate_audio: true,
      ...CINEMA_CREATIVE.body,
      image_urls: urlsOf(REF30),
      video_urls: urlsOf(VID10),
      audio_urls: urlsOf(AUD10),
    },
  },
  // Grok Imagine Video 1.5 (one path, three shapes)
  {
    name: "grok text, minimal",
    entry: grok,
    workflow: "text-to-video",
    plane: plane("grok-imagine-video-1.5", { mode: "frames", prompt: PROMPT }),
    path: "xai/grok-imagine-video/v1.5/reference-to-video",
    body: {
      prompt: PROMPT,
      aspect_ratio: "auto",
      duration: 5,
      resolution: "480p",
    },
  },
  {
    name: "grok text, maximal",
    entry: grok,
    workflow: "text-to-video",
    plane: plane("grok-imagine-video-1.5", {
      mode: "frames",
      prompt: PROMPT,
      settings: { aspectRatio: "2:3", duration: 15, resolution: "1080p" },
    }),
    path: "xai/grok-imagine-video/v1.5/reference-to-video",
    body: {
      prompt: PROMPT,
      aspect_ratio: "2:3",
      duration: 15,
      resolution: "1080p",
    },
  },
  {
    name: "grok first frame, minimal",
    entry: grok,
    workflow: "image-to-video",
    plane: plane("grok-imagine-video-1.5", {
      mode: "frames",
      prompt: PROMPT,
      media: { start: START },
    }),
    path: "xai/grok-imagine-video/v1.5/reference-to-video",
    body: {
      prompt: PROMPT,
      aspect_ratio: "auto",
      duration: 5,
      resolution: "480p",
      image_url: START[0].url,
    },
  },
  {
    name: "grok first frame, maximal",
    entry: grok,
    workflow: "image-to-video",
    plane: plane("grok-imagine-video-1.5", {
      mode: "frames",
      prompt: PROMPT,
      media: { start: START },
      settings: { aspectRatio: "3:2", duration: 1, resolution: "1080p" },
    }),
    path: "xai/grok-imagine-video/v1.5/reference-to-video",
    body: {
      prompt: PROMPT,
      aspect_ratio: "3:2",
      duration: 1,
      resolution: "1080p",
      image_url: START[0].url,
    },
  },
  {
    name: "grok references, minimal",
    entry: grok,
    workflow: "reference-to-video",
    plane: plane("grok-imagine-video-1.5", {
      mode: "references",
      prompt: PROMPT,
      media: { reference: REF1 },
    }),
    path: "xai/grok-imagine-video/v1.5/reference-to-video",
    body: {
      prompt: PROMPT,
      aspect_ratio: "auto",
      duration: 5,
      resolution: "480p",
      image_urls: urlsOf(REF1),
    },
  },
  {
    name: "grok references, maximal",
    entry: grok,
    workflow: "reference-to-video",
    plane: plane("grok-imagine-video-1.5", {
      mode: "references",
      prompt: PROMPT,
      media: { reference: REF7, audio: AUD1 },
      settings: { aspectRatio: "9:16", duration: 15, resolution: "720p" },
    }),
    path: "xai/grok-imagine-video/v1.5/reference-to-video",
    body: {
      prompt: PROMPT,
      aspect_ratio: "9:16",
      duration: 15,
      resolution: "720p",
      image_urls: urlsOf(REF7),
      audio_url: AUD1[0].url,
    },
  },
  // Hailuo 2.3 Standard
  {
    name: "hailuo text, minimal",
    entry: hailuo23,
    workflow: "text-to-video",
    plane: plane("minimax-hailuo-2.3", { prompt: PROMPT }),
    path: "minimax/hailuo-2.3/standard/text-to-video",
    body: { prompt: PROMPT, duration: 6, prompt_optimizer: true },
  },
  {
    name: "hailuo text, maximal",
    entry: hailuo23,
    workflow: "text-to-video",
    plane: plane("minimax-hailuo-2.3", {
      prompt: PROMPT,
      settings: { duration: "10", promptOptimizer: false },
    }),
    path: "minimax/hailuo-2.3/standard/text-to-video",
    body: { prompt: PROMPT, duration: 10, prompt_optimizer: false },
  },
  {
    name: "hailuo image, minimal",
    entry: hailuo23,
    workflow: "image-to-video",
    plane: plane("minimax-hailuo-2.3", {
      prompt: PROMPT,
      media: { start: START },
    }),
    path: "minimax/hailuo-2.3/standard/image-to-video",
    body: {
      prompt: PROMPT,
      duration: 6,
      prompt_optimizer: true,
      image_url: START[0].url,
    },
  },
  {
    name: "hailuo image, maximal",
    entry: hailuo23,
    workflow: "image-to-video",
    plane: plane("minimax-hailuo-2.3", {
      prompt: PROMPT,
      media: { start: START },
      settings: { duration: 10, promptOptimizer: false },
    }),
    path: "minimax/hailuo-2.3/standard/image-to-video",
    body: {
      prompt: PROMPT,
      duration: 10,
      prompt_optimizer: false,
      image_url: START[0].url,
    },
  },
  // MiniMax H3
  {
    name: "h3 text, minimal",
    entry: minimaxH3,
    workflow: "text-to-video",
    plane: plane("minimax-h3", { mode: "frames", prompt: PROMPT }),
    path: "minimax/h3/text-to-video",
    body: { prompt: PROMPT, ...H3_DEFAULTS, aspect_ratio: "auto" },
  },
  {
    name: "h3 text, maximal",
    entry: minimaxH3,
    workflow: "text-to-video",
    plane: plane("minimax-h3", {
      mode: "frames",
      prompt: "p".repeat(7000),
      settings: { duration: 15, aspectRatio: "21:9", aigcWatermark: true },
    }),
    path: "minimax/h3/text-to-video",
    body: {
      prompt: "p".repeat(7000),
      duration: 15,
      resolution: "2K",
      aigc_watermark: true,
      aspect_ratio: "21:9",
    },
  },
  {
    name: "h3 frames, minimal",
    entry: minimaxH3,
    workflow: "image-to-video",
    plane: plane("minimax-h3", {
      mode: "frames",
      prompt: PROMPT,
      media: { start: START },
    }),
    path: "minimax/h3/image-to-video",
    body: { prompt: PROMPT, ...H3_DEFAULTS, image_url: START[0].url },
  },
  {
    name: "h3 frames, maximal (aspect not sent)",
    entry: minimaxH3,
    workflow: "image-to-video",
    plane: plane("minimax-h3", {
      mode: "frames",
      prompt: PROMPT,
      media: { start: START, end: END },
      settings: { duration: 15, aigcWatermark: true, aspectRatio: "9:16" },
    }),
    path: "minimax/h3/image-to-video",
    body: {
      prompt: PROMPT,
      duration: 15,
      resolution: "2K",
      aigc_watermark: true,
      image_url: START[0].url,
      end_image_url: END[0].url,
    },
  },
  {
    name: "h3 references, minimal (video only)",
    entry: minimaxH3,
    workflow: "reference-to-video",
    plane: plane("minimax-h3", {
      mode: "references",
      prompt: PROMPT,
      media: { video: VID1 },
    }),
    path: "minimax/h3/reference-to-video",
    body: {
      prompt: PROMPT,
      ...H3_DEFAULTS,
      aspect_ratio: "auto",
      video_urls: urlsOf(VID1),
    },
  },
  {
    name: "h3 references, maximal",
    entry: minimaxH3,
    workflow: "reference-to-video",
    plane: plane("minimax-h3", {
      mode: "references",
      prompt: PROMPT,
      media: { reference: REF9, video: VID3, audio: AUD3 },
      settings: { aspectRatio: "adaptive", duration: 10, aigcWatermark: true },
    }),
    path: "minimax/h3/reference-to-video",
    body: {
      prompt: PROMPT,
      duration: 10,
      resolution: "2K",
      aigc_watermark: true,
      aspect_ratio: "adaptive",
      image_urls: urlsOf(REF9),
      video_urls: urlsOf(VID3),
      audio_urls: urlsOf(AUD3),
    },
  },
  // LTX-2.5 Fast and Pro
  ...[
    [
      ltx25Fast,
      "fast",
      { fps: 48, resolution: "4k" },
      { fps: 50, resolution: "2k" },
    ],
    [
      ltx25Pro,
      "pro",
      { fps: 50, resolution: "1080p" },
      { fps: 24, resolution: "1080p" },
    ],
  ].flatMap(([entry, tier, textMax, imageMax]) => [
    {
      name: `${entry.id} text, minimal`,
      entry,
      workflow: "text-to-video",
      plane: plane(entry.id, { prompt: "ok" }),
      path: `lightricks/ltx-2.5/text-to-video/${tier}`,
      body: { prompt: "ok", ...LTX_DEFAULTS },
    },
    {
      name: `${entry.id} text, maximal`,
      entry,
      workflow: "text-to-video",
      plane: plane(entry.id, {
        prompt: "l".repeat(5000),
        settings: {
          aspectRatio: "9:16",
          duration: 10,
          generateAudio: false,
          cameraMovement: "focus_shift",
          ...textMax,
        },
      }),
      path: `lightricks/ltx-2.5/text-to-video/${tier}`,
      body: {
        prompt: "l".repeat(5000),
        aspect_ratio: "9:16",
        duration: 10,
        generate_audio: false,
        camera_movement: "focus_shift",
        ...textMax,
      },
    },
    {
      name: `${entry.id} image, minimal`,
      entry,
      workflow: "image-to-video",
      plane: plane(entry.id, { prompt: PROMPT, media: { start: START } }),
      path: `lightricks/ltx-2.5/image-to-video/${tier}`,
      body: { prompt: PROMPT, ...LTX_DEFAULTS, image_url: START[0].url },
    },
    {
      name: `${entry.id} image, maximal`,
      entry,
      workflow: "image-to-video",
      plane: plane(entry.id, {
        prompt: PROMPT,
        media: { start: START, end: END },
        settings: { duration: 8, cameraMovement: "jib_up", ...imageMax },
      }),
      path: `lightricks/ltx-2.5/image-to-video/${tier}`,
      body: {
        prompt: PROMPT,
        ...LTX_DEFAULTS,
        duration: 8,
        camera_movement: "jib_up",
        ...imageMax,
        image_url: START[0].url,
        end_image_url: END[0].url,
      },
    },
  ]),
  // PixVerse V6
  {
    name: "pixverse text, minimal",
    entry: pixverse6,
    workflow: "text-to-video",
    plane: plane("pixverse-6", { prompt: PROMPT }),
    path: "pixverse/v6/text-to-video",
    body: { prompt: PROMPT, ...PIX_DEFAULTS, aspect_ratio: "16:9" },
  },
  {
    name: "pixverse text, maximal",
    entry: pixverse6,
    workflow: "text-to-video",
    plane: plane("pixverse-6", {
      prompt: PROMPT,
      settings: {
        aspectRatio: "3:4",
        duration: 15,
        resolution: "1080p",
        generateAudio: false,
        negativePrompt: "blurry, watermark",
        seed: 2147483647,
      },
    }),
    path: "pixverse/v6/text-to-video",
    body: {
      prompt: PROMPT,
      aspect_ratio: "3:4",
      duration: 15,
      resolution: "1080p",
      generate_audio: false,
      negative_prompt: "blurry, watermark",
      seed: 2147483647,
    },
  },
  {
    name: "pixverse image, minimal",
    entry: pixverse6,
    workflow: "image-to-video",
    plane: plane("pixverse-6", { prompt: PROMPT, media: { start: START } }),
    path: "pixverse/v6/image-to-video",
    body: { prompt: PROMPT, ...PIX_DEFAULTS, image_url: START[0].url },
  },
  {
    name: "pixverse image, maximal (aspect not sent, seed 0 kept)",
    entry: pixverse6,
    workflow: "image-to-video",
    plane: plane("pixverse-6", {
      prompt: PROMPT,
      media: { start: START, end: END },
      settings: {
        aspectRatio: "1:1",
        duration: 1,
        resolution: "360p",
        negativePrompt: "text overlays",
        seed: 0,
      },
    }),
    path: "pixverse/v6/image-to-video",
    body: {
      prompt: PROMPT,
      duration: 1,
      resolution: "360p",
      generate_audio: true,
      negative_prompt: "text overlays",
      seed: 0,
      image_url: START[0].url,
      end_image_url: END[0].url,
    },
  },
]

test("snapshots cover a minimal and a maximal plane of every workflow", () => {
  for (const entry of ENTRIES)
    for (const workflow of entry.workflows) {
      // Genjutsu's two installed workflows are shared with the restyle entry.
      const cases = SNAPSHOTS.filter(
        (s) =>
          s.workflow === workflow.id && s.entry.workflows.includes(workflow)
      )
      assert.ok(
        cases.some((s) => s.name.includes("minimal")),
        `${entry.id}/${workflow.id} minimal`
      )
      assert.ok(
        cases.some((s) => s.name.includes("maximal")),
        `${entry.id}/${workflow.id} maximal`
      )
    }
})

for (const snapshot of SNAPSHOTS)
  test(`toPlatform: ${snapshot.name}`, () => {
    const request = assertValidRequest(snapshot.entry, snapshot.plane, {
      workflow: snapshot.workflow,
    })
    assert.deepEqual(request, { path: snapshot.path, body: snapshot.body })
  })

// --- Genjutsu --------------------------------------------------------------------

test("genjutsu: one entry in Edit Video and Motion Control, modes by tab", () => {
  assert.deepEqual(genjutsu.tabs, ["edit", "motion"])
  assert.deepEqual(
    genjutsu.mediaModes.map((m) => [m.id, m.tab]),
    [
      ["motion-transfer", "motion"],
      ["object-swap", "edit"],
    ]
  )
  assert.deepEqual(genjutsu.badges, ["NEW"])
  assert.deepEqual(genjutsu.requiredRoles, ["source", "reference"])
  assert.equal(genjutsu.requirePrompt, false)
})

test("genjutsu: both inputs alike, so a plane without a mode is refused", () => {
  const media = { source: SRC, reference: REF1 }
  assert.throws(
    () => toPlatform(plane("genjutsu", { media })),
    /Choose a Genjutsu mode: Motion transfer, Object swap, Restyle\./
  )
})

test("genjutsu: motion transfer and object swap need a source and 1–8 images", () => {
  for (const mode of ["motion-transfer", "object-swap"]) {
    assert.throws(
      () => toPlatform(plane("genjutsu", { mode, media: { source: SRC } })),
      /Add an image reference/
    )
    assert.throws(
      () => toPlatform(plane("genjutsu", { mode, media: { reference: REF1 } })),
      /Add a source video/
    )
    assert.throws(
      () =>
        toPlatform(
          plane("genjutsu", {
            mode,
            media: { source: SRC, reference: many("reference", 9) },
          })
        ),
      /maximum 8/
    )
  }
  assert.throws(
    () =>
      toPlatform(
        plane("genjutsu", {
          mode: "object-swap",
          prompt: "x".repeat(10_001),
          media: { source: SRC, reference: REF1 },
        })
      ),
    /at most 10,000/
  )
})

test("genjutsu restyle is installed, its preset from the lookup list", () => {
  assert.equal(getModel("genjutsu"), genjutsuWithRestyle)
  assert.equal(
    toPlatform(
      plane("genjutsu", {
        mode: "restyle",
        media: { source: SRC },
        settings: { presetId: UUID },
      })
    ).path,
    "higgsfield/genjutsu/restyle/v1.0"
  )
  assert.equal(genjutsuWithRestyle.id, "genjutsu")
  assert.deepEqual(
    genjutsuWithRestyle.mediaModes.map((m) => m.id),
    ["motion-transfer", "object-swap", "restyle"]
  )
  assert.equal(genjutsuWithRestyle.settings.presetId.source, RESTYLE_PRESETS)
  assert.equal(RESTYLE_PRESETS, "genjutsu-restyle-presets")
})

test("genjutsu restyle: a preset uuid is required, images are optional (≤5)", () => {
  const restyle = (extra) =>
    plane(genjutsuWithRestyle.id, {
      mode: "restyle",
      media: { source: SRC },
      ...extra,
    })
  assert.throws(
    () => assertValidRequest(genjutsuWithRestyle, restyle({})),
    /Choose a style preset/
  )
  assert.throws(
    () =>
      assertValidRequest(
        genjutsuWithRestyle,
        restyle({ settings: { presetId: "noir" } })
      ),
    /invalid style preset/i
  )
  assert.throws(
    () =>
      assertValidRequest(
        genjutsuWithRestyle,
        restyle({
          media: { source: SRC, reference: many("reference", 6) },
          settings: { presetId: UUID },
        })
      ),
    /maximum 5/
  )
  const { body } = assertValidRequest(
    genjutsuWithRestyle,
    restyle({ settings: { presetId: UUID } })
  )
  assert.ok(
    !("image_urls" in body),
    "no images: image_urls omitted, never null"
  )
  // The lookup is hidden until the page supplies options (SettingsDialog).
  assert.deepEqual(
    settingsFor(genjutsuWithRestyle, { workflow: "restyle" }).map(([key]) => key),
    ["resolution", "presetId"]
  )
})

// --- Cinema Studio 4.0 -------------------------------------------------------------

test("cinema studio: the nine creative controls are omitted until picked", () => {
  const creative = [
    "cameraModel",
    "cameraLens",
    "cameraAperture",
    "cameraMovement",
    "light",
    "colorPalette",
    "genre",
    "era",
    "pacing",
  ]
  for (const key of creative) {
    const field = cinemaStudio4.settings[key]
    assert.equal(field.noDefault, true, key)
    assert.ok(!field.values.includes("auto"), key)
  }
  assert.equal(cinemaStudio4.settings.colorPalette.values.length, 50)
  assert.equal(cinemaStudio4.settings.cameraMovement.values.length, 33)
  assert.equal(
    cinemaStudio4.settings.colorPalette.labels["crimson-vigi"],
    "Crimson vigi"
  )
  assert.equal(
    cinemaStudio4.settings.cameraModel.labels["35mm-film"],
    "35mm film"
  )
  assert.throws(
    () =>
      toPlatform(
        plane("cinema-studio-4", {
          mode: "text",
          prompt: PROMPT,
          settings: { cameraModel: "auto" },
        })
      ),
    /choose one of/
  )
})

test("cinema studio: prompt tokens must name an attached item of the same type", () => {
  const refs = (prompt, media) =>
    plane("cinema-studio-4", { mode: "references", prompt, media })
  assert.throws(
    () =>
      toPlatform(
        plane("cinema-studio-4", {
          mode: "text",
          prompt: "Hero from <<<image_1>>>",
        })
      ),
    /<<<image_1>>>, but no image is attached/
  )
  assert.throws(
    () =>
      toPlatform(
        refs("Hero from <<<image_3>>>", { reference: many("reference", 2) })
      ),
    /<<<image_3>>>, but only 2 images are attached/
  )
  assert.throws(
    () => toPlatform(refs("Score: <<<audio_1>>>", { reference: REF1 })),
    /no audio clip is attached/
  )
  assert.throws(
    () => toPlatform(refs("<<<video_0>>>", { video: VID1 })),
    /only 1 video is attached/
  )
  const ok = toPlatform(
    refs("<<<image_1>>> dances to <<<audio_1>>>", {
      reference: REF1,
      audio: AUD1,
    })
  )
  assert.equal(ok.body.prompt, "<<<image_1>>> dances to <<<audio_1>>>")
})

test("cinema studio: Text takes no media, References needs one item (audio alone is fine)", () => {
  assert.throws(
    () =>
      toPlatform(
        plane("cinema-studio-4", {
          mode: "text",
          prompt: PROMPT,
          media: { reference: REF1 },
        })
      ),
    /not supported/
  )
  assert.throws(
    () =>
      toPlatform(
        plane("cinema-studio-4", { mode: "references", prompt: PROMPT })
      ),
    /Add at least one image, video, or audio reference/
  )
  const audioOnly = toPlatform(
    plane("cinema-studio-4", {
      mode: "references",
      prompt: PROMPT,
      media: { audio: AUD1 },
    })
  )
  assert.deepEqual(audioOnly.body.audio_urls, urlsOf(AUD1))
  // The UI infers no mode without media; the text workflow takes it.
  assert.equal(
    toPlatform(plane("cinema-studio-4", { prompt: PROMPT })).path,
    "higgsfield/cinema-studio/4.0"
  )
})

test("cinema studio: a non-blank prompt is required; duration 4–30 whole seconds", () => {
  assert.throws(
    () => toPlatform(plane("cinema-studio-4", { mode: "text", prompt: "   " })),
    /prompt is required/
  )
  for (const duration of [3, 31, 4.5])
    assert.throws(
      () =>
        toPlatform(
          plane("cinema-studio-4", {
            mode: "text",
            prompt: PROMPT,
            settings: { duration },
          })
        ),
      /duration/i
    )
  assert.throws(
    () =>
      toPlatform(
        plane("cinema-studio-4", {
          mode: "text",
          prompt: PROMPT,
          settings: { resolution: "1080p" },
        })
      ),
    /resolution/i
  )
})

// --- Grok Imagine Video 1.5 ----------------------------------------------------------

test("grok: 1080p is refused with references and reset by a mode change", () => {
  const r2v = grok.workflows.find((w) => w.id === "reference-to-video")
  assert.throws(
    () =>
      toPlatform(
        plane("grok-imagine-video-1.5", {
          mode: "references",
          prompt: PROMPT,
          media: { reference: REF1 },
          settings: { resolution: "1080p" },
        })
      ),
    /resolution: choose one of 480p, 720p/i
  )
  assert.equal(
    normalizeSettings(grok, { resolution: "1080p" }, r2v).resolution,
    "480p"
  )
  assert.equal(
    normalizeSettings(grok, { resolution: "720p" }, r2v).resolution,
    "720p"
  )
  assert.equal(
    findWorkflow(grok, { inputMode: "references", media: {}, settings: {} }).id,
    "reference-to-video"
  )
})

test("grok: a first frame and references are never combined; audio needs an image", () => {
  assert.throws(
    () =>
      toPlatform(
        plane("grok-imagine-video-1.5", {
          prompt: PROMPT,
          media: { start: START, reference: REF1 },
        })
      ),
    /either frames or references/
  )
  assert.throws(
    () =>
      toPlatform(
        plane("grok-imagine-video-1.5", {
          mode: "references",
          prompt: PROMPT,
          media: { audio: AUD1 },
        })
      ),
    /Add an image reference/
  )
  assert.throws(
    () =>
      toPlatform(
        plane("grok-imagine-video-1.5", {
          mode: "references",
          prompt: PROMPT,
          media: { reference: REF1, audio: many("audio", 2) },
        })
      ),
    /maximum 1/
  )
})

test("grok: only JPEG, PNG, WebP or GIF images; no video role; prompt required", () => {
  assert.throws(
    () =>
      toPlatform(
        plane("grok-imagine-video-1.5", {
          prompt: PROMPT,
          media: { start: [item("start", 0, "svg")] },
        })
      ),
    /SVG files are not supported/
  )
  assert.deepEqual(grok.roles, { start: 1, reference: 7, audio: 1 })
  assert.equal(grok.requirePrompt, true)
  assert.throws(
    () =>
      toPlatform(plane("grok-imagine-video-1.5", { media: { start: START } })),
    /prompt is required/
  )
})

// --- Hailuo 2.3 -------------------------------------------------------------------------

test("hailuo: 6 or 10 s as numbers; no aspect, resolution or end frame", () => {
  assert.throws(
    () =>
      toPlatform(
        plane("minimax-hailuo-2.3", {
          prompt: PROMPT,
          settings: { duration: 5 },
        })
      ),
    /duration/i
  )
  const { body } = toPlatform(
    plane("minimax-hailuo-2.3", {
      prompt: PROMPT,
      settings: { aspectRatio: "9:16", resolution: "1080p" },
    })
  )
  assert.deepEqual(Object.keys(body).sort(), [
    "duration",
    "prompt",
    "prompt_optimizer",
  ])
  assert.throws(
    () =>
      toPlatform(
        plane("minimax-hailuo-2.3", {
          prompt: PROMPT,
          media: { start: START, end: END },
        })
      ),
    /End frame is not supported/
  )
  assert.throws(
    () => toPlatform(plane("minimax-hailuo-2.3", { media: { start: START } })),
    /prompt is required/
  )
})

// --- MiniMax H3 ---------------------------------------------------------------------------

test("h3: resolution is always the documented 2K, never the template's 720p", () => {
  const { body } = toPlatform(
    plane("minimax-h3", { prompt: PROMPT, settings: { resolution: "720p" } })
  )
  assert.equal(body.resolution, "2K")
  assert.ok(
    !settingsFor(minimaxH3).some(([key]) => key === "resolution"),
    "hidden"
  )
})

test("h3: the aspect control applies to text and references, not frames", () => {
  const keys = (workflow) =>
    settingsFor(minimaxH3, { workflow }).map(([key]) => key)
  assert.deepEqual(keys("image-to-video"), ["duration", "aigcWatermark"])
  assert.deepEqual(keys("text-to-video"), [
    "aspectRatio",
    "duration",
    "aigcWatermark",
  ])
  assert.deepEqual(keys("reference-to-video"), [
    "aspectRatio",
    "duration",
    "aigcWatermark",
  ])
})

test("h3: audio can't be the only reference; empty arrays are never sent", () => {
  assert.throws(
    () =>
      toPlatform(
        plane("minimax-h3", {
          mode: "references",
          prompt: PROMPT,
          media: { audio: AUD1 },
        })
      ),
    /Add at least one image or video reference/
  )
  const { body } = toPlatform(
    plane("minimax-h3", {
      mode: "references",
      prompt: PROMPT,
      media: { reference: REF1, video: [], audio: AUD1 },
    })
  )
  assert.ok(!("video_urls" in body))
  assert.throws(
    () =>
      toPlatform(
        plane("minimax-h3", {
          mode: "references",
          prompt: PROMPT,
          media: { video: many("video", 4) },
        })
      ),
    /maximum 3/
  )
})

test("h3: the prompt is required and stops at 7,000 characters", () => {
  assert.throws(
    () => toPlatform(plane("minimax-h3", { prompt: " " })),
    /prompt is required/
  )
  assert.throws(
    () => toPlatform(plane("minimax-h3", { prompt: "p".repeat(7001) })),
    /at most 7,000/
  )
  assert.throws(
    () =>
      toPlatform(
        plane("minimax-h3", { prompt: PROMPT, settings: { duration: 4 } })
      ),
    /duration/i
  )
})

// --- LTX-2.5 ---------------------------------------------------------------------------------

test("ltx: duration and fps are always sent as numbers", () => {
  for (const entry of [ltx25Fast, ltx25Pro]) {
    const { body } = toPlatform(
      plane(entry.id, {
        prompt: PROMPT,
        settings: { duration: "8", fps: "24" },
      })
    )
    assert.equal(body.duration, 8)
    assert.equal(body.fps, 24)
    assert.throws(
      () =>
        toPlatform(
          plane(entry.id, { prompt: PROMPT, settings: { duration: 5 } })
        ),
      /duration/i
    )
  }
})

test("ltx: 2k, 4k and 48 fps are Fast-only", () => {
  assert.deepEqual(ltx25Fast.settings.resolution.values, [
    "720p",
    "1080p",
    "2k",
    "4k",
  ])
  assert.deepEqual(ltx25Pro.settings.resolution.values, ["720p", "1080p"])
  assert.deepEqual(ltx25Fast.settings.fps.values, ["24", "25", "48", "50"])
  assert.deepEqual(ltx25Pro.settings.fps.values, ["24", "25", "50"])
  assert.throws(
    () =>
      toPlatform(
        plane("ltx-2.5-pro", { prompt: PROMPT, settings: { resolution: "4k" } })
      ),
    /resolution/i
  )
  assert.throws(
    () =>
      toPlatform(
        plane("ltx-2.5-pro", { prompt: PROMPT, settings: { fps: 48 } })
      ),
    /frame rate/i
  )
  assert.deepEqual(ltx25Fast.badges, ["FAST", "4K", "AUDIO"])
  assert.deepEqual(ltx25Pro.badges, ["AUDIO"])
})

test("ltx: camera movement is omitted until picked ('None')", () => {
  assert.equal(ltx25Fast.settings.cameraMovement.noneLabel, "None")
  const { body } = toPlatform(
    plane("ltx-2.5-fast", { prompt: PROMPT, settings: { cameraMovement: "" } })
  )
  assert.ok(!("camera_movement" in body))
})

test("ltx: the prompt is 2–5,000 characters; an end frame needs a start frame", () => {
  assert.throws(
    () => toPlatform(plane("ltx-2.5-fast", { prompt: "a" })),
    /at least 2/
  )
  assert.throws(
    () => toPlatform(plane("ltx-2.5-pro", { prompt: "l".repeat(5001) })),
    /at most 5,000/
  )
  assert.throws(
    () =>
      toPlatform(
        plane("ltx-2.5-fast", { prompt: PROMPT, media: { end: END } })
      ),
    /Add a start frame before using an end frame/
  )
  // The template dropped start frames; they now route to image-to-video.
  assert.equal(
    toPlatform(
      plane("ltx-2.5-pro", { prompt: PROMPT, media: { start: START } })
    ).path,
    "lightricks/ltx-2.5/image-to-video/pro"
  )
})

// --- PixVerse V6 ----------------------------------------------------------------------------

test("pixverse: no aspect ratio on image-to-video; blank extras are omitted", () => {
  assert.ok(
    !settingsFor(pixverse6, { workflow: "image-to-video" }).some(
      ([key]) => key === "aspectRatio"
    )
  )
  const { body } = toPlatform(
    plane("pixverse-6", {
      prompt: PROMPT,
      media: { start: START },
      settings: { aspectRatio: "9:16", negativePrompt: "  ", seed: "" },
    })
  )
  assert.deepEqual(Object.keys(body).sort(), [
    "duration",
    "generate_audio",
    "image_url",
    "prompt",
    "resolution",
  ])
})

test("pixverse: negative prompt ≤2,048, seed 0–2,147,483,647, whole-second duration", () => {
  assert.throws(
    () =>
      toPlatform(
        plane("pixverse-6", {
          prompt: PROMPT,
          settings: { negativePrompt: "n".repeat(2049) },
        })
      ),
    /at most 2048/
  )
  assert.throws(
    () =>
      toPlatform(
        plane("pixverse-6", { prompt: PROMPT, settings: { seed: 2147483648 } })
      ),
    /seed/i
  )
  assert.throws(
    () =>
      toPlatform(
        plane("pixverse-6", { prompt: PROMPT, settings: { duration: 2.5 } })
      ),
    /whole number/
  )
  assert.throws(
    () => toPlatform(plane("pixverse-6", { prompt: "p".repeat(5001) })),
    /at most 5,000/
  )
  assert.throws(
    () =>
      toPlatform(plane("pixverse-6", { prompt: PROMPT, media: { end: END } })),
    /Add a start frame before using an end frame/
  )
})
