import type { PresetDocument } from "@/lib/db/schemas"

import { PLACEHOLDER_COVER_PREFIX } from "./types"

/**
 * The launch effects (decision 6.14): our own presets over Live catalog
 * models, written by us; no names, copy or media from Higgsfield's effects
 * (decision 2.5). `pnpm db:seed:presets` upserts them by slug.
 *
 * - Settings use the catalog's keys and values (validatePreset checks each
 *   one against the model, and builds the request the generator would send).
 * - `promptTemplate` follows lib/presets/template.ts: `{subject}` marks what
 *   the user writes; a template without it is complete.
 * - `inputs` map onto the model's media roles: a required start frame makes
 *   the effect image-to-video.
 * - Covers are our own art per category. `pnpm media:showcase` makes a
 *   cover per effect with the app and the site shows it while `coverUrl`
 *   is still the art (decision 13.34); an owner can also set `coverUrl`
 *   to a storage URL in /admin/presets.
 */

export type SeedPreset = Omit<PresetDocument, "createdAt" | "updatedAt">

function cover(categoryKey: string): string {
  return `${PLACEHOLDER_COVER_PREFIX}${categoryKey}.svg`
}

const START_FRAME = {
  role: "start",
  kind: "image",
  label: "Start frame",
  required: true,
} as const

export const SEED_PRESETS: readonly SeedPreset[] = [
  // Camera moves -------------------------------------------------------------
  {
    slug: "gentle-push-in",
    title: "Gentle Push-In",
    category: "Camera moves",
    description:
      "A slow, steady camera move into your still, with soft parallax behind the subject. Works for portraits, products and landscapes.",
    surface: "video",
    modelId: "ltx-2.5-pro",
    promptTemplate:
      "Slow, steady push-in toward {subject}. Soft natural light, gentle parallax in the background, calm cinematic pacing, one continuous shot.",
    subjectHint: "the main subject of the photo",
    inputs: [{ ...START_FRAME, hint: "The still the camera moves into" }],
    settings: {
      aspectRatio: "16:9",
      duration: 6,
      cameraMovement: "dolly_in",
      resolution: "1080p",
    },
    coverUrl: cover("camera-moves"),
    order: 10,
    active: true,
  },
  {
    slug: "rising-reveal",
    title: "Rising Reveal",
    category: "Camera moves",
    description:
      "The camera starts low beside your subject and lifts on a jib to reveal the wider scene around it.",
    surface: "video",
    modelId: "ltx-2.5-fast",
    promptTemplate:
      "The camera rises smoothly on a jib, starting low beside {subject} and lifting to reveal the wide scene behind it. Natural light, steady motion.",
    subjectHint: "the subject in the foreground",
    inputs: [{ ...START_FRAME, hint: "A wide shot works best" }],
    settings: {
      aspectRatio: "16:9",
      duration: 8,
      cameraMovement: "jib_up",
      resolution: "1080p",
    },
    coverUrl: cover("camera-moves"),
    order: 20,
    active: true,
  },
  {
    slug: "side-glide",
    title: "Side Glide",
    category: "Camera moves",
    description:
      "A smooth sideways tracking move past your subject, with foreground elements sliding by for depth.",
    surface: "video",
    modelId: "pixverse-6",
    promptTemplate:
      "Smooth lateral tracking shot gliding past {subject}, foreground elements sliding by for depth, steady and unhurried camera, natural light.",
    subjectHint: "the subject",
    inputs: [{ ...START_FRAME }],
    settings: {
      aspectRatio: "16:9",
      duration: 5,
      resolution: "720p",
      generateAudio: false,
    },
    coverUrl: cover("camera-moves"),
    order: 30,
    active: true,
  },
  // Cinematic ------------------------------------------------------------------
  {
    slug: "golden-hour-drama",
    title: "Golden Hour Drama",
    category: "Cinematic",
    description:
      "A quiet, backlit moment at sunset with long shadows, warm haze and a film-camera look. Prompt only, no upload needed.",
    surface: "video",
    modelId: "cinema-studio-4",
    inputMode: "text",
    promptTemplate:
      "{subject} at golden hour, long warm shadows and drifting haze, backlit silhouettes, a quiet dramatic moment shot on film.",
    subjectHint: "a lone traveller on a hilltop",
    inputs: [],
    settings: {
      aspectRatio: "21:9",
      duration: 5,
      resolution: "720p",
      generateAudio: true,
      cameraModel: "35mm-film",
      light: "contre-jour",
      genre: "drama",
      pacing: "calm",
    },
    coverUrl: cover("cinematic"),
    order: 40,
    active: true,
  },
  {
    slug: "midnight-noir",
    title: "Midnight Noir",
    category: "Cinematic",
    description:
      "Rain, street lamps and hard shadows in black and white, with a slow tracking camera. Prompt only.",
    surface: "video",
    modelId: "cinema-studio-4",
    inputMode: "text",
    promptTemplate:
      "A rain-soaked city street at night in high-contrast black and white, {subject} under a flickering street lamp, deep shadows, slow tracking camera.",
    subjectHint: "a detective in a long coat",
    inputs: [],
    settings: {
      aspectRatio: "16:9",
      duration: 5,
      resolution: "720p",
      generateAudio: true,
      genre: "noir",
      light: "practicals",
      cameraMovement: "tracking",
    },
    coverUrl: cover("cinematic"),
    order: 50,
    active: true,
  },
  {
    slug: "living-photo",
    title: "Living Photo",
    category: "Cinematic",
    description:
      "Subtle natural motion for a still photo: a light breeze, blinking, breathing and soft ambient sound, with the framing kept as it is.",
    surface: "video",
    modelId: "seedance-2.5",
    inputMode: "frames",
    promptTemplate:
      "Bring this photo to life with subtle, natural motion: hair and fabric move in a light breeze, soft blinking and breathing, ambient sound. Keep the framing and the people unchanged.",
    inputs: [
      {
        role: "start",
        kind: "image",
        label: "Photo",
        required: true,
        hint: "A portrait or a scene with people",
      },
    ],
    settings: {
      duration: 5,
      resolution: "720p",
      generateAudio: true,
    },
    coverUrl: cover("cinematic"),
    order: 60,
    active: true,
  },
  // Product ------------------------------------------------------------------
  {
    slug: "studio-turntable",
    title: "Studio Turntable",
    category: "Product",
    description:
      "Your product turns slowly on a seamless studio set, with a clean rim light and crisp reflections.",
    surface: "video",
    modelId: "kling-3-turbo",
    promptTemplate:
      "{subject} turns slowly on a seamless studio turntable, soft key light with a clean rim highlight, crisp reflections, product commercial look.",
    subjectHint: "the product",
    inputs: [
      {
        role: "start",
        kind: "image",
        label: "Product photo",
        required: true,
        hint: "A clear shot on a plain background",
      },
    ],
    settings: { aspectRatio: "1:1", duration: 5, resolution: "1080p" },
    coverUrl: cover("product"),
    order: 70,
    active: true,
  },
  {
    slug: "splash-hero-shot",
    title: "Splash Hero Shot",
    category: "Product",
    description:
      "A commercial hero image with a water splash frozen around your product on a dark gradient.",
    surface: "image",
    modelId: "qwen-image-3",
    promptTemplate:
      "Product hero shot of {subject} with a dynamic water splash frozen mid-air around it, droplets catching studio light, dark gradient backdrop, crisp commercial detail.",
    subjectHint: "a sparkling water can",
    inputs: [],
    settings: { aspectRatio: "3:4", resolution: "2k" },
    coverUrl: cover("product"),
    order: 80,
    active: true,
  },
  {
    slug: "minimal-flat-lay",
    title: "Minimal Flat Lay",
    category: "Product",
    description:
      "A top-down editorial flat lay on pastel paper with soft shadows and only a few props.",
    surface: "image",
    modelId: "z-image-turbo",
    promptTemplate:
      "Top-down flat lay of {subject} arranged on pastel paper, soft diffused shadows, minimal props, clean editorial product photography.",
    subjectHint: "a skincare set",
    inputs: [],
    settings: { aspectRatio: "1:1", resolution: "2k" },
    coverUrl: cover("product"),
    order: 90,
    active: true,
  },
  // Portrait -----------------------------------------------------------------
  {
    slug: "studio-headshot",
    title: "Studio Headshot",
    category: "Portrait",
    description:
      "A clean professional headshot: soft key light, neutral grey backdrop and sharp eyes.",
    surface: "image",
    modelId: "soul-2",
    promptTemplate:
      "Professional studio headshot of {subject}, soft key light and gentle fill, neutral grey backdrop, shallow depth of field, sharp eyes, natural skin texture.",
    subjectHint: "a smiling woman in her thirties",
    inputs: [],
    settings: { aspectRatio: "3:4", resolution: "1080p" },
    coverUrl: cover("portrait"),
    order: 100,
    active: true,
  },
  {
    slug: "film-portrait",
    title: "Film Portrait",
    category: "Portrait",
    description:
      "A candid window-light portrait with fine grain and muted, warm colours, as if shot on 35mm film.",
    surface: "image",
    modelId: "soul-standard",
    promptTemplate:
      "Candid 35mm film portrait of {subject} by a window, soft daylight, fine grain, muted warm colours, relaxed natural expression.",
    subjectHint: "an older man reading",
    inputs: [],
    settings: { aspectRatio: "2:3", resolution: "1080p" },
    coverUrl: cover("portrait"),
    order: 110,
    active: true,
  },
  // Stylize ------------------------------------------------------------------
  {
    slug: "ink-sketch",
    title: "Ink Sketch",
    category: "Stylize",
    description:
      "Redraws your picture as a loose ink sketch with watercolour washes, keeping the composition recognisable.",
    surface: "image",
    modelId: "qwen-image-3",
    promptTemplate:
      "Redraw this image as a loose black ink sketch with soft watercolour washes on textured paper. Keep the composition and the subject recognisable.",
    inputs: [
      {
        role: "reference",
        kind: "image",
        label: "Image",
        required: true,
        hint: "The picture to redraw",
      },
    ],
    settings: { resolution: "1k" },
    coverUrl: cover("stylize"),
    order: 120,
    active: true,
  },
  {
    slug: "bold-poster",
    title: "Bold Poster",
    category: "Stylize",
    description:
      "A minimalist poster with one strong graphic, flat colours and a large clean headline.",
    surface: "image",
    modelId: "ideogram-4",
    promptTemplate:
      "Bold minimalist poster for {subject}: one strong central graphic, flat colours, a large clean sans-serif headline, generous margins, Swiss grid layout.",
    subjectHint: "a summer jazz night",
    inputs: [],
    settings: { aspectRatio: "2:3", renderingSpeed: "QUALITY" },
    coverUrl: cover("stylize"),
    order: 130,
    active: true,
  },
]
