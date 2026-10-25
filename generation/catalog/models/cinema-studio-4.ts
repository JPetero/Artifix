// Cinema Studio 4.0 (Higgsfield), docs family `cinema-studio-4`, 1 workflow, Live:
//   https://docs.higgsfield.ai/docs/models/cinema-studio-4/generate
// Picker: "Cinema Studio 4.0" in Create Video (model-catalog §4.1 row 25, §4.4)
// with Text and References modes on the one path; the API itself switches to
// reference-to-video when any media array is non-empty (usage notes). There
// are no start/end frame fields: image guidance goes through `image_urls`.
import { defineModel } from "../defaults"
import { list, snakeParams } from "../mappers"
import { NONE } from "../types"
import type {
  BodyContext,
  EnumField,
  MediaRole,
  PromptRule,
  SettingField,
  Workflow,
} from "../types"

const PATH = "higgsfield/cinema-studio/4.0"

/** "35mm-film" → "35mm film"; `overrides` keep proper spellings. */
function labelsFor(
  values: readonly string[],
  overrides: Readonly<Record<string, string>> = {}
): Record<string, string> {
  return Object.fromEntries(
    values.map((value) => {
      const text = value.replace(/-/g, " ")
      return [
        value,
        overrides[value] ?? text.charAt(0).toUpperCase() + text.slice(1),
      ]
    })
  )
}

/**
 * The nine creative controls have no default (rule 2): "Auto" omits the
 * field and lets the director choose. The literal "auto" is rejected by the
 * API, so it is never a value.
 */
function creative(
  label: string,
  values: readonly string[],
  overrides?: Readonly<Record<string, string>>
): EnumField {
  return {
    type: "enum",
    label,
    values,
    default: NONE,
    noDefault: true,
    labels: labelsFor(values, overrides),
  }
}

const CAMERA_MODEL = ["modern", "35mm-film", "8mm-film", "dv-camcorder"]
const CAMERA_LENS = [
  "clean-sharp",
  "anamorphic",
  "vintage-anamorphic",
  "warm-vintage",
  "halation-vintage",
]
const CAMERA_APERTURE = ["f14-wide-open", "f4-moderate", "f11-deep-focus"]
const CAMERA_MOVEMENT = [
  "snorricam",
  "robot-arm",
  "tilt-up",
  "rack-focus",
  "tilt-down",
  "pov",
  "pan-left",
  "crane-up",
  "pan-right",
  "crane-down",
  "side-tracking",
  "pedestal-up",
  "pedestal-down",
  "handheld",
  "tracking",
  "drone-orbit",
  "dolly-zoom",
  "aerial-pullback",
  "static-shot",
  "bullet-time",
  "whip-pan",
  "slow-zoom-in",
  "arc-left",
  "slow-zoom-out",
  "arc-right",
  "truck-right",
  "dolly-in",
  "truck-left",
  "dolly-out",
  "slider-right",
  "crush-zoom",
  "slider-left",
  "helicopter-shot",
]
const LIGHT = [
  "silhouette",
  "practicals",
  "window",
  "overhead-fall",
  "contre-jour",
  "soft-cross",
]
// No swatches are documented. `crimson-vigi` is copied exactly as documented.
const COLOR_PALETTE = [
  "static-noon",
  "twilight-fable",
  "back-row-kissing-seats",
  "on-the-other-side-of-the-porthole",
  "the-emerald-ambush",
  "highway-standoff",
  "the-faded-fresco",
  "oil-ochre",
  "the-mountain-convent",
  "ghost-in-the-code",
  "pink-velvet",
  "two-days-to-the-horizon",
  "industrial-fog",
  "stairs-go-up",
  "field-post",
  "home-is-the-next-gas-station",
  "glossy-flesh",
  "the-crimson-ballet",
  "neon-rain-at-midnight",
  "the-morning-after-rain",
  "the-iron-borough",
  "the-ground",
  "the-investigation",
  "turquoise-mirage",
  "a-dream-in-color",
  "breakfast-on-schedule",
  "favela-gold",
  "a-hotel-for-one",
  "after-dark",
  "crimson-vigi",
  "the-neighbors-saw-everything",
  "the-grey-channel",
  "mirage-at-noon",
  "bubblegum-boulevard",
  "yellow-room",
  "the-earth-keeps-things-reluctantly",
  "tropic-fever-dream",
  "bioluminescent-night",
  "dont-turn-it-off-im-watching",
  "the-silk-curtain-falls",
  "the-butterfly",
  "playtime",
  "wallpaper-romance",
  "overtime",
  "the-way-home-is-longer",
  "everyone-speaks-in-whispers",
  "runaway-summer",
  "amber-wasteland",
  "the-circus",
  "gasoline-sunset",
]
const GENRE = ["epic", "drama", "noir", "comedy", "horror", "action"]
const ERA = ["1960s", "1980s", "1990s", "2000s", "2020s"]
const PACING = ["chaotic", "dynamic", "calm", "single-shot"]

const settings = {
  // No "auto" here, unlike other Cinema Studio versions.
  aspectRatio: {
    type: "enum",
    values: ["16:9", "4:3", "1:1", "3:4", "9:16", "21:9"],
    default: "16:9",
  },
  duration: { type: "range", min: 4, max: 30, default: 5, unit: "s" },
  resolution: { type: "enum", values: ["480p", "720p"], default: "720p" },
  generateAudio: { type: "boolean", default: true },
  cameraModel: creative("Camera", CAMERA_MODEL, {
    "dv-camcorder": "DV camcorder",
  }),
  cameraLens: creative("Lens", CAMERA_LENS),
  cameraAperture: creative("Aperture", CAMERA_APERTURE, {
    "f14-wide-open": "f/1.4 wide open",
    "f4-moderate": "f/4 moderate",
    "f11-deep-focus": "f/11 deep focus",
  }),
  cameraMovement: creative("Camera movement", CAMERA_MOVEMENT, { pov: "POV" }),
  light: creative("Lighting", LIGHT, { "contre-jour": "Contre-jour" }),
  colorPalette: creative("Color palette", COLOR_PALETTE, {
    "dont-turn-it-off-im-watching": "Don't turn it off, I'm watching",
  }),
  genre: creative("Genre", GENRE),
  era: creative("Era", ERA),
  pacing: creative("Pacing", PACING),
} satisfies Record<string, SettingField>

// Both modes send every setting; every key is the camelCase of its field.
const params = snakeParams(...Object.keys(settings))

// Required, with non-whitespace text (schema pattern \S).
const prompt: PromptRule = { required: true }

const TOKEN = /<<<(image|video|audio)_(\d+)>>>/g
const TOKEN_ROLE: Readonly<Record<string, MediaRole>> = {
  image: "reference",
  video: "video",
  audio: "audio",
}
const TOKEN_NOUN: Readonly<Record<string, string>> = {
  image: "image",
  video: "video",
  audio: "audio clip",
}

/**
 * Prompt tokens are optional, numbered from 1 within each media type, and
 * each one must name an attached item of that type (usage notes).
 */
function checkTokens({ prompt: typed, urls }: BodyContext): void {
  for (const [token, type, n] of typed.matchAll(TOKEN)) {
    const count = urls(TOKEN_ROLE[type]).length
    const index = Number(n)
    if (index >= 1 && index <= count) continue
    const noun = TOKEN_NOUN[type]
    throw new Error(
      count === 0
        ? `The prompt uses ${token}, but no ${noun} is attached. Attach one or remove the token.`
        : `The prompt uses ${token}, but only ${count} ${noun}${count === 1 ? " is" : "s are"} attached.`
    )
  }
}

const textWorkflow: Workflow = {
  id: "text-to-video",
  label: "Text to video",
  path: PATH,
  mode: "text",
  media: {},
  prompt,
  params,
  validate: checkTokens,
}

const referenceWorkflow: Workflow = {
  id: "reference-to-video",
  label: "Reference to video",
  path: PATH,
  mode: "references",
  // The per-type caps already add up to the documented 50-item total. Video
  // and audio are each normalized to a 30 s budget by the API.
  media: {
    reference: list("image_urls", 30),
    video: list("video_urls", 10),
    audio: list("audio_urls", 10),
  },
  // Any non-empty array switches the API to reference-to-video.
  requireAnyOf: ["reference", "video", "audio"],
  prompt,
  params,
  validate: checkTokens,
}

export const cinemaStudio4 = defineModel({
  id: "cinema-studio-4",
  label: "Cinema Studio 4.0",
  surface: "video",
  family: "cinema-studio-4",
  provider: "Higgsfield",
  status: "live",
  description:
    "A shot-level video generator where you dial in the camera body, lens, aperture, movement, lighting, palette, genre, era and pacing, or leave each one on automatic.",
  bestFor:
    "Cinematic 4–30 s shots with native sound when you want to set the film grammar yourself, optionally guided by up to 30 images, 10 videos and 10 audio clips.",
  aliases: ["Cinema Studio"],
  badges: ["AUDIO"],
  category: "CINEMATIC",
  tabs: ["create"],
  // No icon: no Higgsfield logo (decisions 13.22).
  order: 70,
  sources: [
    {
      kind: "docs",
      url: "https://docs.higgsfield.ai/docs/models/cinema-studio-4/generate",
    },
  ],
  mediaModes: [
    { id: "text", label: "Text" },
    { id: "references", label: "References" },
  ],
  settings,
  workflows: [textWorkflow, referenceWorkflow],
})

const models = [cinemaStudio4]
export default models
