// AI Influencer (Higgsfield), console id `higgsfield/ai-influencer`, 1
// workflow, Console-documented (decisions 13.10):
//   https://open.higgsfield.ai/models/higgsfield/ai-influencer/playground
// Renders an original character as a reference sheet. Every input is
// optional; the prompt box sends the documented `brief` (≤4,000 characters).
//
// Sent: `tier`, `brief`, `image_url` (identity photo) and `seed`. Not offered
// yet:
// - `item_image_urls` (up to 3 clothing or item references): the contract has
//   one image reference role per workflow, and `image_url` uses it.
// - `selection`: keys come from GET /models/higgsfield/ai-influencer/options,
//   which no server route proxies yet, and the contract has no multi-select.
// - `variation_index`, `body_color`, `pinned_species`, `trait_variants`:
//   animal-only or advanced overrides whose allOf rules depend on `tier`.
// Left out, they take their documented defaults.
import { defineModel } from "../defaults"
import { single } from "../mappers"

export const aiInfluencer = defineModel({
  id: "ai-influencer",
  surface: "image",
  label: "AI Influencer",
  family: "ai-influencer",
  provider: "Higgsfield",
  status: "console",
  description:
    "Designs an original virtual character, human or animal, and renders it as a character sheet, optionally from your own photo.",
  bestFor:
    "Inventing a persona for social content or storytelling: pick a character type, add a short direction, or start from an identity photo.",
  category: "CHARACTER",
  tabs: ["create"],
  order: 4,
  // No icon: the Higgsfield mark never appears in the UI (decisions 13.22).
  sources: [
    {
      kind: "console",
      url: "https://open.higgsfield.ai/models/higgsfield/ai-influencer/playground",
    },
  ],
  settings: {
    characterType: {
      type: "enum",
      label: "Character type",
      values: [
        "normal",
        "freak",
        "total",
        "insects",
        "frogs",
        "cats",
        "dogs",
        "capybaras",
        "birds",
      ],
      default: "normal",
      labels: {
        normal: "Human, natural",
        freak: "Human, bold",
        total: "Human, extreme",
        insects: "Insect",
        frogs: "Frog",
        cats: "Cat",
        dogs: "Dog",
        capybaras: "Capybara",
        birds: "Bird",
      },
    },
    seed: {
      type: "seed",
      min: 1,
      max: 1_000_000,
      advanced: true,
      description:
        "Picks the character's traits. The same seed does not guarantee the same image.",
    },
  },
  workflows: [
    {
      id: "character-sheet",
      label: "Character sheet",
      path: "higgsfield/ai-influencer",
      // Non-animated JPEG, PNG or WebP (console notes).
      media: { reference: single("image_url", ["jpg", "jpeg", "png", "webp"]) },
      prompt: { required: false, maxLength: 4000, field: "brief" },
      params: { characterType: "tier", seed: "seed" },
    },
  ],
})

const models = [aiInfluencer]
export default models
