import assert from "node:assert/strict"
import { test } from "node:test"

import { narrowedSchemaFields, unsentSchemaFields } from "./catalog-harness.mjs"

const { MODELS } = await import("../generation/catalog/index.ts")

// Every documented field a picker entry never sends, and every enum value or
// range bound it narrows, with the reason. checkEntry only proves that what we
// send is documented; these ledgers prove the reverse, so a dropped field or
// value is a deliberate, reviewed line here and never a silent template-style
// defect (model-catalog §5.3). Add a line only with its reason.

const SOUL_ID = "Soul ID character training is v2 (decisions 13.9, 4.10)"
const ELEMENTS = "Kling elements belong to the key's account and no endpoint lists them (decisions 4.10)"
// Wan 3.0 documents stay out of the Phase 6 generator: the upload contract
// (generation/upload-contract.ts, /api/upload) carries image, video and audio
// only, and a document role would need its own accepted types and size limits
// and an R2-only path, since the platform presign takes no documents.
const WAN_DOCUMENT = "document references need an R2-only document role (model-catalog §4.4, rule 11)"

const UNSENT = {
  "higgsfield-ai/soul/v2/standard custom_reference_id": SOUL_ID,
  "higgsfield-ai/soul/v2/standard custom_reference_strength": SOUL_ID,
  "higgsfield-ai/soul/v2/standard style_strength": "usage notes: has no effect",
  "higgsfield-ai/soul/cinema custom_reference_id": SOUL_ID,
  "higgsfield-ai/soul/cinema custom_reference_strength": SOUL_ID,
  "higgsfield-ai/soul/standard custom_reference_id": SOUL_ID,
  "higgsfield-ai/soul/standard custom_reference_strength": SOUL_ID,
  "higgsfield-ai/soul/v2/image-to-image custom_reference_id": SOUL_ID,
  "higgsfield-ai/soul/v2/image-to-image custom_reference_strength": SOUL_ID,
  "higgsfield-ai/soul/v2/image-to-image enhance_prompt": "console: reference prompt processing is always on",
  "higgsfield/ai-influencer item_image_urls": "one image role per workflow; image_url uses it",
  "higgsfield/ai-influencer selection": "options lookup not proxied; no multi-select setting",
  "higgsfield/ai-influencer body_color": "animal-only override with tier-dependent allOf",
  "higgsfield/ai-influencer pinned_species": "animal-only override with tier-dependent allOf",
  "higgsfield/ai-influencer trait_variants": "advanced override with tier-dependent allOf",
  "higgsfield/ai-influencer variation_index": "advanced override with tier-dependent allOf",
  "kling-video/o3/video-edit elements": ELEMENTS,
  "kling-video/omni/video-edit elements": ELEMENTS,
  "kling-video/omni/image-reference elements": ELEMENTS,
  "kling-video/omni/video-reference elements": ELEMENTS,
  "kling-video/o3/video-reference elements": ELEMENTS,
  "kling-video/o3/image-reference elements": ELEMENTS,
  "kling-video/o3/image-reference first_frame_url": "schema-only, undocumented in the usage notes",
  "kling-video/o3/image-reference last_frame_url": "schema-only, undocumented in the usage notes",
  "kling-video/v4.0/image-to-video image_urls": "middle keyframes (≤8) need a core middle-frame role",
  "kling-video/v4.0/reference-to-video elements": ELEMENTS,
  "kling-video/v4.0/reference-to-video image_url": "hidden in the console UI, missing from the parameter table",
  "kling-video/v4.0/reference-to-video end_image_url": "hidden in the console UI, missing from the parameter table",
  "kling-video/v4.0/video-edit elements": ELEMENTS,
  "kling-video/v4.0/video-edit image_url": "hidden in the console UI, missing from the parameter table",
  "kling-video/v4.0/video-edit end_image_url": "hidden in the console UI, missing from the parameter table",
  ...Object.fromEntries(
    ["std", "pro", "4k"].flatMap((tier) =>
      ["text-to-video", "image-to-video"].map((kind) => [
        `kling-video/v3.0/${tier}/${kind} elements`,
        ELEMENTS,
      ])
    )
  ),
  "alibaba/wan-3.0/reference-to-video file_url": WAN_DOCUMENT,
  "alibaba/wan-3.0/reference-to-video link_url": "Higgsfield would fetch a URL we never vetted (decisions 8.3)",
  "alibaba/wan-3.0-prime/reference-to-video file_url": WAN_DOCUMENT,
  "alibaba/wan-3.0-prime/reference-to-video link_url": "Higgsfield would fetch a URL we never vetted (decisions 8.3)",
  "minimax/h3/image-to-video aspect_ratio": "the output follows the keyframe even when one is sent",
}

const NARROWED = {
  "marketing-studio/image quality enum without [\"low\",\"medium\"]": "Preset mode on 2.0 Alpha: quality must be high (usage notes)",
  "wan/v2.6/image-to-video seed min 0 (schema -1)": "-1 is allowed but its meaning is undocumented, so it is never offered",
  "wan/v2.6/text-to-video seed min 0 (schema -1)": "-1 is allowed but its meaning is undocumented, so it is never offered",
  "xai/grok-imagine-video/v1.5/reference-to-video resolution enum without [\"1080p\"]": "the API rejects 1080p whenever image_urls or audio_url is sent (usage notes)",
}

const sorted = (keys) => [...keys].sort()

test("every documented field a picker entry never sends is listed with its reason", () => {
  const unsent = new Set(MODELS.flatMap(unsentSchemaFields))
  assert.deepEqual(sorted(unsent), sorted(Object.keys(UNSENT)))
  for (const reason of Object.values(UNSENT)) assert.ok(reason.trim())
})

test("every narrowed enum or range is listed with its reason", () => {
  const narrowed = new Set(MODELS.flatMap(narrowedSchemaFields))
  assert.deepEqual(sorted(narrowed), sorted(Object.keys(NARROWED)))
})
