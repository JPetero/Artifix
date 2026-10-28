/**
 * Style packs (decision 13.80): ready-made looks for Cast shots and film
 * frames, after SimpliGen's preset packs (a prompt template's shot type,
 * lighting, atmosphere and lens values). Our own copy. A style adds one
 * sentence of direction to the prompt; it never changes the model or the
 * references, so it costs nothing extra and works on every engine.
 */

export type StylePack = {
  id: string
  name: string
  description: string
  shot: string
  lighting: string
  atmosphere: string
  technical: string
}

export const STYLE_PACKS: readonly StylePack[] = [
  {
    id: "cinematic",
    name: "Cinematic",
    description: "A still from a feature film",
    shot: "cinematic medium shot",
    lighting: "motivated practical light with soft contrast",
    atmosphere: "rich color grade, subtle film grain",
    technical: "anamorphic 50mm lens, shallow depth of field",
  },
  {
    id: "golden-hour",
    name: "Golden hour",
    description: "Warm, low sun and long shadows",
    shot: "candid shot",
    lighting: "warm golden-hour sunlight with gentle rim light",
    atmosphere: "glowing, nostalgic",
    technical: "85mm lens, f/1.8, creamy background blur",
  },
  {
    id: "phone-candid",
    name: "Phone candid",
    description: "Looks like a real phone photo",
    shot: "casual smartphone snapshot",
    lighting: "natural available light",
    atmosphere: "authentic, unposed, everyday",
    technical: "phone camera, slight wide-angle, natural noise",
  },
  {
    id: "editorial",
    name: "Editorial",
    description: "Magazine fashion shoot",
    shot: "full-body fashion editorial pose",
    lighting: "crisp studio strobe with a large softbox",
    atmosphere: "polished, confident, high fashion",
    technical: "medium-format camera, sharp detail",
  },
  {
    id: "neon-night",
    name: "Neon night",
    description: "City night with colored lights",
    shot: "street shot at night",
    lighting: "neon signs casting magenta and teal light",
    atmosphere: "moody, wet reflections, light haze",
    technical: "35mm lens, f/1.4, high-ISO texture",
  },
  {
    id: "product-ad",
    name: "Product ad",
    description: "Clean commercial look",
    shot: "commercial hero shot with the product clearly visible",
    lighting: "bright, even studio light with soft reflections",
    atmosphere: "clean, premium, aspirational",
    technical: "100mm lens, everything in focus",
  },
  {
    id: "documentary",
    name: "Documentary",
    description: "Real moments, observed",
    shot: "observational documentary frame",
    lighting: "natural window light",
    atmosphere: "honest, quiet, lived-in",
    technical: "35mm lens, handheld feel, muted colors",
  },
  {
    id: "anime",
    name: "Anime",
    description: "Hand-drawn animation style",
    shot: "anime key visual",
    lighting: "soft cel shading with bright highlights",
    atmosphere: "vivid, expressive",
    technical: "clean line art, painted background",
  },
]

const BY_ID = new Map(STYLE_PACKS.map((style) => [style.id, style]))

export function getStyle(id: string | null | undefined): StylePack | null {
  return id ? (BY_ID.get(id) ?? null) : null
}

/** The sentence a style adds to a prompt. */
export function styleSentence(style: StylePack): string {
  return `Style: ${style.shot}, ${style.lighting}, ${style.atmosphere}, ${style.technical}.`
}

/**
 * A prompt with a style's direction, before "Photorealistic." (which an
 * illustrated style replaces).
 */
export function withStyle(prompt: string, style: StylePack | null): string {
  if (!style) return prompt
  const base =
    style.id === "anime"
      ? prompt.replace(/\s*Photorealistic[^.]*\.\s*/g, " ").trim()
      : prompt
  return `${base} ${styleSentence(style)}`
}
