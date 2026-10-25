/**
 * The studios (decision 13.32): purpose-built workflow pages over catalog
 * models, at /studios/<slug>. Names, copy and art are our own; each page
 * says which catalog models power it. Pure data, safe anywhere.
 */

export type StudioSlug =
  "shot-director" | "ad-lab" | "persona-builder" | "photo-roll" | "recast"

/** Art variants drawn by components/studios/studio-art.tsx. */
export type StudioArt = "director" | "ads" | "persona" | "roll" | "recast"

export type StudioStep = { title: string; body: string }

export type StudioMeta = {
  slug: StudioSlug
  name: string
  /** One short line under the name (cards and hero). */
  tagline: string
  /** The hero's explanation: what the studio does and how. */
  explainer: string
  steps: readonly [StudioStep, StudioStep, StudioStep]
  output: "Image" | "Video" | "Image and video"
  /** Catalog model ids the studio submits to, in the order its steps use them. */
  models: readonly [string, ...string[]]
  art: StudioArt
  badge?: "NEW"
}

export const STUDIOS: readonly StudioMeta[] = [
  {
    slug: "shot-director",
    name: "Shot Director",
    tagline: "Direct a cinematic shot like a film crew would.",
    explainer:
      "Write the scene, then choose the camera body, lens, aperture and move, and the light, palette, genre and era. One directed shot runs as a single take with sound; a sequence strings up to six shots together.",
    steps: [
      {
        title: "Write the scene",
        body: "Say what happens and where. Add images to keep characters and places consistent.",
      },
      {
        title: "Set up the camera",
        body: "Pick a recipe or choose each control; anything left on Auto is chosen for you.",
      },
      {
        title: "Roll",
        body: "Your take lands in your library with the rest of your videos.",
      },
    ],
    output: "Video",
    models: ["cinema-studio-4", "kling-3"],
    art: "director",
    badge: "NEW",
  },
  {
    slug: "ad-lab",
    name: "Ad Lab",
    tagline: "From a product brief to ready-to-run ad creative.",
    explainer:
      "Describe the product and the audience and get up to eight different ad concepts in one go, or upload product photos and stage them in a studio, lifestyle or on-model shoot, with a person of your choice.",
    steps: [
      {
        title: "Brief or photos",
        body: "Write what you sell and who it is for, or start from your product photos.",
      },
      {
        title: "Pick the angle",
        body: "Choose how many concepts, or a shot style or preset for the shoot.",
      },
      {
        title: "Ship it",
        body: "Every concept and shot is saved to your library, ready to download.",
      },
    ],
    output: "Image",
    models: ["ads-studio", "marketing-studio-image"],
    art: "ads",
  },
  {
    slug: "persona-builder",
    name: "Persona Builder",
    tagline: "Invent a character, shoot it anywhere, make it move.",
    explainer:
      "Design an original virtual character, human or animal, as a character sheet. Then re-shoot it in new scenes and animate it with the movement of any clip, all from one page.",
    steps: [
      {
        title: "Design",
        body: "Pick a character type and add a short direction or your own photo.",
      },
      {
        title: "Shoot",
        body: "Place the character in up to four scenes per run.",
      },
      {
        title: "Move",
        body: "Give it a motion clip and it performs the same moves.",
      },
    ],
    output: "Image and video",
    models: [
      "ai-influencer",
      "soul-2-image-to-image",
      "kling-3-motion-control",
    ],
    art: "persona",
  },
  {
    slug: "photo-roll",
    name: "Photo Roll",
    tagline: "Many scenes, one subject, one look.",
    explainer:
      "Make a whole set of photos that belong together: the same subject in up to eight scenes, rendered with one style and one seed so the roll reads like a single shoot. Start from a photo or a description.",
    steps: [
      {
        title: "Pick the subject",
        body: "Upload a photo or describe who or what the roll is about.",
      },
      {
        title: "List the scenes",
        body: "Write your own or start from a scene pack.",
      },
      {
        title: "Develop",
        body: "Each scene is its own image, all in the same look.",
      },
    ],
    output: "Image",
    models: ["soul-2-image-to-image", "soul-2", "z-image-turbo"],
    art: "roll",
  },
  {
    slug: "recast",
    name: "Recast",
    tagline: "Remake any edit with your own cast.",
    explainer:
      "Upload a video edit you like and recreate it with your own characters, places and products: keep its motion and timing, swap a single element, restyle the whole clip, or make one character perform its moves.",
    steps: [
      {
        title: "Add the edit",
        body: "Upload the reference clip, at least 4 seconds long.",
      },
      {
        title: "Add your cast",
        body: "Images of the characters, places or products that go in.",
      },
      {
        title: "Recast",
        body: "The new version keeps the original's movement and lands in your library.",
      },
    ],
    output: "Video",
    models: ["genjutsu", "kling-3-motion-control"],
    art: "recast",
    badge: "NEW",
  },
]

export const STUDIOS_HREF = "/studios"

export function studioHref(slug: StudioSlug): string {
  return `${STUDIOS_HREF}/${slug}`
}

export function getStudio(slug: string): StudioMeta | undefined {
  return STUDIOS.find((studio) => studio.slug === slug)
}
