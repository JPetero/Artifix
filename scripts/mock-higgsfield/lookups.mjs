/**
 * Fixture lists for the documented helper GET endpoints, in their documented
 * shapes (model pages soul-standard/generate, soul-2/generate,
 * marketing-studio-image/generate-and-edit and genjutsu/restyle). Ids are
 * fixed UUIDs; the Soul 2 default style id and the Genjutsu example preset id
 * are the ones the docs and schemas use. Previews are served by the mock.
 */

const SOUL_STYLES = [
  ["3db34ab5-3439-4317-9e03-08dc30852e69", "General", "The default Soul look."],
  [
    "6b2c71f0-4d1e-4c55-9a43-0e9b8a2f1d01",
    "Editorial",
    "A polished editorial image style.",
  ],
  [
    "7c3d82a1-5e2f-4d66-8b54-1fac9b3a2e02",
    "Film grain",
    "Soft analog film with visible grain.",
  ],
  [
    "8d4e93b2-6f30-4e77-9c65-2abd0c4b3f03",
    "Neon night",
    "Saturated city lights after dark.",
  ],
  [
    "9e5fa4c3-7041-4f88-8d76-3bce1d5c4a04",
    "Studio white",
    "Clean seamless white backdrop.",
  ],
]

const SOUL_STYLES_V1 = [
  [
    "1a7f2c3d-0b4e-4f5a-8c6d-7e8f9a0b1c11",
    "Realistic",
    "Natural light and true-to-life color.",
  ],
  [
    "2b8a3d4e-1c5f-4a6b-9d7e-8f9a0b1c2d12",
    "Cinematic",
    "Wide dynamic range and film color.",
  ],
  [
    "3c9b4e5f-2d6a-4b7c-8e8f-9a0b1c2d3e13",
    "Fashion",
    "High-contrast fashion lighting.",
  ],
]

const MARKETING_PRESETS = [
  [
    "0f1e2d3c-4b5a-4968-8778-695a4b3c2d01",
    "Editorial product portrait",
    "3:4",
    "Editorial",
  ],
  [
    "1e2d3c4b-5a69-4877-9685-a4b3c2d1e002",
    "Sunlit tabletop",
    "1:1",
    "Lifestyle",
  ],
  ["2d3c4b5a-6978-4867-a594-b3c2d1e0f003", "Studio packshot", "1:1", "Studio"],
  [
    "3c4b5a69-7887-4956-b4a3-c2d1e0f1a004",
    "Outdoor adventure",
    "16:9",
    "Lifestyle",
  ],
  ["4b5a6978-8796-4a45-83b2-d1e0f1a2b005", "Minimal pastel", "4:5", "Studio"],
  ["5a697887-96a5-4b34-92c1-e0f1a2b3c006", "Luxury dark", "3:4", "Editorial"],
  ["69788796-a5b4-4c23-a1d0-f1a2b3c4d007", "Street style", "9:16", "Fashion"],
]

const RESTYLE_PRESETS = [
  ["c2143317-f28d-4c3c-a0b8-39bd547e08a7", "Cel-Shaded CG Anime"],
  ["d3254428-0a9e-4d4d-b1c9-4ace658f19b8", "Claymation"],
  ["e4365539-1baf-4e5e-82da-5bdf769a2ac9", "Oil Painting"],
  ["f547664a-2cb0-4f6f-93eb-6ce087ab3bda", "Watercolor"],
]

/** `GET` lookup handlers keyed by path. `preview(id)` builds a preview URL. */
export function lookupRoutes(preview) {
  return {
    "/v1/text2image/soul-styles": () => ({
      status: 200,
      body: SOUL_STYLES_V1.map(([id, name, description]) => ({
        id,
        name,
        description,
        preview_url: preview(id),
      })),
    }),
    "/v1/text2image/soul-styles/v2": () => ({
      status: 200,
      body: SOUL_STYLES.map(([id, name, description]) => ({
        id,
        name,
        description,
        preview_url: preview(id),
      })),
    }),
    "/models/higgsfield/genjutsu/restyle/v1.0/presets": () => ({
      status: 200,
      body: {
        model: "higgsfield/genjutsu/restyle/v1.0",
        items: RESTYLE_PRESETS.map(([id, name]) => ({
          id,
          name,
          preview_url: preview(id),
        })).sort(
          (a, b) => a.name.localeCompare(b.name) || a.id.localeCompare(b.id)
        ),
      },
    }),
    "/marketing-studio/image/presets": (query) =>
      marketingPresets(query, preview),
  }
}

function queryError(name, msg, input) {
  return { type: "value_error", loc: ["query", name], msg, input }
}

/** `?search=&size=&cursor=` paging; `cursor` in the answer is the next offset or null. */
function marketingPresets(query, preview) {
  const errors = []
  const search = query.get("search")
  const sizeText = query.get("size") ?? "50"
  const cursorText = query.get("cursor") ?? "0"
  const size = /^\d+$/.test(sizeText) ? Number(sizeText) : NaN
  const cursor = /^\d+$/.test(cursorText) ? Number(cursorText) : NaN
  if (search !== null && (search.length < 1 || search.length > 100))
    errors.push(
      queryError("search", "String should have 1 to 100 characters", search)
    )
  if (!(size >= 1 && size <= 100))
    errors.push(
      queryError("size", "Input should be an integer from 1 to 100", sizeText)
    )
  if (!(cursor >= 0))
    errors.push(
      queryError("cursor", "Input should be a non-negative integer", cursorText)
    )
  if (errors.length) return { status: 422, body: { detail: errors } }
  const needle = search?.toLowerCase()
  const all = MARKETING_PRESETS.filter(
    ([, name, , group]) =>
      !needle ||
      name.toLowerCase().includes(needle) ||
      group.toLowerCase().includes(needle)
  )
  const page = all.slice(cursor, cursor + size)
  const next = cursor + size < all.length ? cursor + size : null
  return {
    status: 200,
    body: {
      total: all.length,
      cursor: next,
      items: page.map(([id, name, aspect_ratio, group_name]) => ({
        id,
        type: "ads",
        name,
        cover_image: preview(id),
        metadata: { aspect_ratio, group_name },
        format_slugs: [],
      })),
    },
  }
}
