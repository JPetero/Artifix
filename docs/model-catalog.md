# Artifix model catalog

Every model workflow Artifix can call through the Higgsfield REST API with its single server-side key, how each one maps onto our picker, and everything Higgsfield names elsewhere that we cannot call yet.

- **Retrieved:** 2026-10-24 (docs, console, live site, template, CLI and skills were all read on this date).
- **Ground truth for paths, parameters, enums and limits:** `docs/higgsfield-model-schemas.json` (84 records extracted from docs.higgsfield.ai). The master tables in §3 are generated from that file, so every REST path, enum, range and default in them is copied from it, not retyped.
- **Companion documents:** `docs/higgsfield-api.md` (transport: auth, submit, polling, uploads, webhooks, billing), `docs/template-notes.md` (the Studio template's code) and `docs/decisions.md` (product decisions; where it differs from this file, the decisions log wins).
- **Rule:** we never invent an endpoint path, parameter name, enum value or price. Anything without a source is marked as unknown.
- **Lead review (2026-10-25):** `docs/decisions.md` §13 supersedes parts of this file:
  - Ads Studio is an Image picker entry, and Soul ID training is v2 (13.9).
  - The console ids in §6.2 (U17, U18, U27 and U28) have official console model docs. They are now **Console-documented**: Phase 4 imports their schemas and ships them (13.10).
  - Public console prices seed `model_pricing`, and `/estimate` guards each submit (13.13).
  - The raw console snapshot is in `docs/research/console-2026-10-24/`.

## Contents

1. [Summary](#1-summary)
2. [Status legend and table notation](#2-status-legend-and-table-notation)
3. [Master table](#3-master-table)
4. [Per-family notes](#4-per-family-notes)
5. [Template catalog reconciliation](#5-template-catalog-reconciliation)
6. [Template-only, Unverified and Not-in-API items](#6-template-only-unverified-and-not-in-api-items)
7. [Pricing](#7-pricing)
8. [Open questions](#8-open-questions)
9. [Direct providers (decision 13.33)](#9-direct-providers-decision-1333)

---

## 1. Summary

### 1.1 Counts by surface and status

Counts are workflows (one REST endpoint each) for Live and Template-only, and named items for Unverified and Not in API.

| Surface | Live | Template-only | Unverified | Not in API |
|---|---|---|---|---|
| Image | 16 workflows in 13 families | 1 path (Flux 2) | 25 items | 2 items |
| Video | 67 workflows in 22 families | 9 paths in 4 template entries (Seedance 2.0 Fast ×3, Seedance 2.0 Mini ×3, Flux 3 ×2, Higgsfield DoP ×1) | 18 items | 4 items |
| Audio | 0 (no audio endpoint is documented) | 0 | 6 items | 2 items |
| Training | 1 workflow (Soul ID) | 0 | 0 | 0 |
| 3D, utility, app features | 0 | 0 | 3 items | 7 items |
| **Total** | **84 workflows in 36 families** | **10 paths in 5 template entries** | **52 items** | **15 items** |

The docs' own index says the same: 17 image workflows (16 generators plus Soul ID training) and 67 video workflows. The public console catalog reports audio = 0.

What this becomes in Artifix (§4.1):

| | Count |
|---|---|
| Picker entries, Image generator | 11 (Ads Studio added by decisions 13.9) |
| Picker entries, Video → Create Video | 21 |
| Picker entries, Video → Edit Video | 4 (Seedance 2.5 Edit, Kling O3 Edit, Kling Omni Edit, Genjutsu) |
| Picker entries, Video → Motion Control | 3 (Kling 3.0 Motion Control, Kling 2.6 Motion Control, Genjutsu) |
| Unique picker entries (Genjutsu counted once) | 38 |
| Dedicated pages outside the picker | 0 in v1. Ads Studio joins the Image picker, and Soul ID training is v2 (decisions 13.9) |
| Documented workflows reachable in v1 | 83 of 84 (Soul ID training is v2) |
| Console-documented, imported in Phase 4 (decisions 13.10) | 6 ids shipped: Kling 4.0 ×4, AI Influencer, Soul 2.0 image-to-image (schemas in `docs/console-model-schemas.json`, from `pnpm schemas:console`). Genjutsu Lite ×2 stays Unverified (U28): its console records have `docs_enabled: false` at import (2026-10-25) |
| Template-only, Unverified and Not-in-API items shown in the picker | 0 |

### 1.2 Sources and their priority

| Priority | Source | Used for | Never used for |
|---|---|---|---|
| 1 | **Live docs**: docs.higgsfield.ai pages, captured in `_reference/hf-docs/pages/*.md`, extracted to `docs/higgsfield-model-schemas.json` | REST paths, request fields, enums, ranges, defaults, conditional rules, usage notes, documented prices | — |
| 1a | `openapi.json`, `llms-full.txt` | Cross-checks only. `llms.txt` calls openapi.json supplementary; where it disagrees with a docs page (Soul Standard), the page wins | Overriding a docs page |
| 2 | **Console**: open.higgsfield.ai (console.higgsfield.ai redirects there), read signed out | Public USD prices, which model ids exist on the platform, availability hints | REST paths for anything the docs do not document (those stay Unverified) |
| 3 | **Studio template**: `_reference/app-templates/generation/catalog/**` | UI patterns (roles, mediaModes, picker order, icons, settings dialog); REST path evidence only when no docs page exists (Template-only) | API behaviour when it contradicts the docs (it often does, see §5) |
| 4 | **Live site**: higgsfield.ai captures in `docs/screens/` | Names, tabs, badges, picker grouping, page layout | API behaviour |
| 5 | **CLI and skills**: `_reference/cli/MODELS.md`, `_reference/skills/higgsfield-generate/**` | Model positioning, "best for" hints, prompt guidance | REST paths (CLI names such as `nano_banana_2` are job-set types of a different API) |
| 6 | SDKs: `_reference/higgsfield-js` (src/v2), `_reference/higgsfield-client` | Transport behaviour | Model ids (their README examples are not confirmed paths) |

For API behaviour the order is **live docs > console > template**. For UI patterns the template and the live site lead.

### 1.3 Headline findings

- All 84 documented workflows are buildable. Live means documented, not yet confirmed for our account: the owner still has to confirm access with our key (§8).
- The template covers 51 of the 84 documented workflows. 33 are missing, and most of the 38 template entries send bodies the docs reject or do not declare (§5). We use the template's UI patterns, not its catalog values.
- Several of Higgsfield's headline web models have no documented REST endpoint and stay out of the picker (§6): Nano Banana, GPT Image 2 / 2.5, Seedream, Veo and every audio model.
- Kling 4.0 has no docs-site page, but it has official console model docs. It is Console-documented and imported in Phase 4 (decisions 13.10). Genjutsu Lite's console records are not docs-enabled (`docs_enabled: false` at the Phase 4 import), so it stays Unverified (U28).
- The console publishes a signed-out price list for 89 modes. Its current (sale) prices seed `model_pricing` for the brief's pure `priceFor`. Account prices can only be lower. `POST /estimate/{path}` guards each submit (§7.4, decisions 13.13).

---

## 2. Status legend and table notation

### 2.1 Status

| Status | Meaning | In the picker? |
|---|---|---|
| **Live** | Documented on docs.higgsfield.ai with an endpoint and a complete schema. Account access still has to be confirmed with our key. | Yes |
| **Template-only** | The REST path exists in Higgsfield's template model files, but no public docs page documents it. Confirm in the console before enabling. | No, until confirmed |
| **Console-documented** | Not on docs.higgsfield.ai, but the public console serves an official model page for the id, with `docs_enabled`, `availability_state: available`, an input schema and the REST URL. Added by decisions 13.10. | Yes, once Phase 4 imports the schema and the mapper tests pass |
| **Unverified** | Named by the live site, the CLI or the skills, with no REST path from the docs, the template or a console model page. | No |
| **Not in API** | A Higgsfield web-app, agent or CLI feature with no public REST endpoint (a router, a workflow chain, a studio UI). | No |

### 2.2 Master table notation

- **REST path**: appended to `https://api.higgsfield.ai/`. It is the record's `endpointId`, copied by the generator. Soul ID is the one exception (its record has `endpointId: null`); its path comes from the page's Endpoint line.
- **Input mode**: `text` (prompt only), `image` (start frame; "± end" means an optional end frame), `firstLast` (start frame required and end frame optional, using the field names `first_frame_url`/`last_frame_url`), `reference` (reference arrays), `video-reference` (one reference clip plus images), `video-edit`, `video-extend`, `motion-control`, `object-swap`, `restyle`, `training`. "a | b" means one endpoint serves several modes.
- **Media inputs**: `role:field ×max`. Roles follow the template's `MediaRole` (`start`, `end`, `reference`, `video`, `source`, `audio`) plus two Artifix roles: `other:document` and `other:training-images`. `*` = required, `†` = conditionally required (the rule is in the same cell). Kinds follow the role: start/end/reference are images, video/source are videos, audio is audio.
- **Settings**: every non-media schema property, in schema order. `a|b|c` is an enum, `min–max` an integer range unless marked "(number)", `def` the schema default, "no default" means we omit the field unless the user picks a value, `*` means required by the schema, and "(nullable)" means null is accepted. The italic line is the UI or conditional rule; §4 has the full rules. Enums with more than 15 values are listed in §4.
- **Prompt**: `req` / `opt` plus documented limits. Where the usage notes are stricter than the schema, we follow the usage notes and say so.
- **Price source**: The cells say "Console price list (pending owner access)" unless the docs publish a price. Since the lead review (decisions 13.13), read that as "public console price list": §7.3 has the signed-out rates, and they seed `model_pricing`.
- **Docs**: the docs page, labelled with its path under `/docs/models/`.

---

## 3. Master table

### 3.1 Image

| Surface | Family | Provider | Workflow | REST path | Input mode | Media inputs (role:field ×max) | Settings (field: values/range, default) | Prompt | Price source | Status | Docs |
|---|---|---|---|---|---|---|---|---|---|---|---|
| Image | Soul 2.0 | Higgsfield | Text to image | `higgsfield-ai/soul/v2/standard` | text | none | `aspect_ratio`: 9:16\|16:9\|4:3\|3:4\|1:1\|2:3\|3:2, def 1:1<br>`resolution`: 720p\|1080p, def 720p<br>`enhance_prompt`: bool, def false<br>`custom_reference_id`: uuid, def null (nullable)<br>`custom_reference_strength`: 0–1 (number), def 1<br>`style_id`: uuid, def 3db34ab5-3439-4317-9e03-08dc30852e69<br>`style_strength`: 0–1 (number), def 1<br>`seed`: 1–1000000, no default<br>`batch_size`: 1\|4, def 1<br><i>style_id from GET /v1/text2image/soul-styles/v2; style_strength has no effect (hide); custom_reference_id = trained Soul ID (model_version v2), strength must be >0; never send seed:null</i> | req (no documented limit) | Console price list (pending owner access) | Live | [soul-2/generate](https://docs.higgsfield.ai/docs/models/soul-2/generate) |
| Image | Soul Cinema | Higgsfield | Text to image | `higgsfield-ai/soul/cinema` | text | none | `aspect_ratio`: 9:16\|16:9\|4:3\|3:4\|1:1\|2:3\|3:2, def 1:1<br>`enhance_prompt`: bool, def false<br>`resolution`: 720p\|1080p, def 720p<br>`custom_reference_id`: uuid, def null (nullable)<br>`custom_reference_strength`: 0–1 (number), def 1<br>`seed`: 1–1000000, no default<br>`batch_size`: 1\|4, def 1<br><i>Fixed style (do not send style_id); custom_reference_id (model_version cinema) forces prompt enhancement; never send seed:null</i> | req (no documented limit) | Console price list (pending owner access) · absent from public snapshot | Live | [soul-cinema/generate](https://docs.higgsfield.ai/docs/models/soul-cinema/generate) |
| Image | Soul Standard | Higgsfield | Text to image | `higgsfield-ai/soul/standard` | text | reference:image_reference_url ×1 (string\|null; steers enhancement only) | `aspect_ratio`: 9:16\|16:9\|4:3\|3:4\|1:1\|2:3\|3:2, def 4:3<br>`enhance_prompt`: bool, def false<br>`style_id`: uuid, def 464ea177-8d40-4940-8d9d-b438bab269c7<br>`style_strength`: 0–1 (number), def 1<br>`resolution`: 720p\|1080p, def 720p<br>`seed`: 1–1000000, def null (nullable)<br>`custom_reference_id`: uuid, def null (nullable)<br>`custom_reference_strength`: 0–1 (number), def 1<br>`batch_size`: 1\|4, def 1<br><i>style_id from GET /v1/text2image/soul-styles; custom_reference_id = Soul ID model_version v1; seed may be null</i> | req (no documented limit) | Console price list (pending owner access) | Live | [soul-standard/generate](https://docs.higgsfield.ai/docs/models/soul-standard/generate) |
| Image | Marketing Studio Image | Higgsfield | 2.0 Alpha | `marketing-studio/image` | reference | reference:image_urls ×16 (JPEG/PNG/WebP)<br>† enhance_prompt=true: 1–2 required, product first | `quality`: low\|medium\|high, def high<br>`preset_id`: uuid<br>`moderation`: auto\|low, def auto<br>`resolution`: 1k\|2k\|4k, def 2k<br>`aspect_ratio`: auto\|1:1\|3:2\|2:3\|4:3\|3:4\|16:9\|9:16\|21:9, def auto<br>`enhance_prompt`: bool, def false<br><i>If enhance_prompt=true: preset_id* (GET /marketing-studio/image/presets) and quality must be high</i> | req 1–5,000 | Console price list (pending owner access) | Live | [marketing-studio-image/generate-and-edit](https://docs.higgsfield.ai/docs/models/marketing-studio-image/generate-and-edit) |
| Image | Marketing Studio Image | Higgsfield | 2.5 Flare | `marketing-studio/image/flare` | reference | reference:image_urls ×16 (JPEG/PNG/WebP)<br>† enhance_prompt=true: 1–2 required, product first | `quality`: low\|medium\|high\|xhigh\|max, def high<br>`preset_id`: uuid<br>`moderation`: auto\|low, def auto<br>`resolution`: 1k\|2k\|4k, def 2k<br>`aspect_ratio`: auto\|1:1\|3:2\|2:3\|4:3\|3:4\|16:9\|9:16\|21:9, def auto<br>`enhance_prompt`: bool, def false<br><i>If enhance_prompt=true: preset_id* required (no quality lock)</i> | req 1–5,000 | Console price list (pending owner access) | Live | [marketing-studio-image/flare](https://docs.higgsfield.ai/docs/models/marketing-studio-image/flare) |
| Image | Marketing Studio Image | Higgsfield | 2.5 Sunburst | `marketing-studio/image/sunburst` | reference | reference:image_urls ×16 (JPEG/PNG/WebP)<br>† enhance_prompt=true: 1–2 required, product first | `quality`: low\|medium\|high\|xhigh\|max, def high<br>`preset_id`: uuid<br>`moderation`: auto\|low, def auto<br>`resolution`: 1k\|2k\|4k, def 2k<br>`aspect_ratio`: auto\|1:1\|3:2\|2:3\|4:3\|3:4\|16:9\|9:16\|21:9, def auto<br>`enhance_prompt`: bool, def false<br><i>If enhance_prompt=true: preset_id* required (no quality lock)</i> | req 1–5,000 | Console price list (pending owner access) | Live | [marketing-studio-image/sunburst](https://docs.higgsfield.ai/docs/models/marketing-studio-image/sunburst) |
| Image | Ads Studio | Higgsfield | Generate ads | `higgsfield/ads-studio/v1.0` | reference (0 refs = text-only) | reference:image_urls ×10 (http(s), no auth/cookies) | `niche`: text ≤1000, def ""<br>`language`: text ≤80, def ""<br>`batch_size`: 1–8, def 1<br>`aspect_ratio`: 1:1\|4:5\|5:4\|16:9\|9:16\|4:3\|3:4\|21:9\|3:2\|2:3\|2:1\|1:2\|3:1\|1:3, def 1:1<br>`target_audience`: text ≤2000, def ""<br><i>batch_size images per call; result images[] {index,url} + errors[]</i> | req 1–8,000, must contain non-whitespace | Docs: ≈$0.084 per image, illustrative (token-based, reconciled on completion) | Live | [ads-studio/generate](https://docs.higgsfield.ai/docs/models/ads-studio/generate) |
| Image | Grok Image 2.0 | xAI | Generate and edit | `xai/grok-imagine-image-2.0` | reference (0 refs = text-to-image, 1–10 = edit) | reference:image_urls ×10 | `quality`: low\|medium, def medium<br>`resolution`: 1k\|2k, def 1k<br>`aspect_ratio`: auto\|1:1\|1:2\|2:1\|3:2\|2:3\|4:3\|3:4\|16:9\|9:16, def auto | req (no documented limit) | Console price list (pending owner access) | Live | [grok-image-2/generate-and-edit](https://docs.higgsfield.ai/docs/models/grok-image-2/generate-and-edit) |
| Image | Ideogram 4.0 | Ideogram | Generate | `ideogram/v4.0` | text \| remix | reference:image_url ×1 (single string, not an array) | `aspect_ratio`: 23 values (listed in §4, Ideogram 4.0), def 1:1<br>`image_weight`: 1–100, no default<br>`rendering_speed`: TURBO\|DEFAULT\|QUALITY, def DEFAULT<br><i>image_weight only when image_url is attached; additionalProperties:false (no resolution field)</i> | req 2–2,048 | Console price list (pending owner access) | Live | [ideogram-4/generate](https://docs.higgsfield.ai/docs/models/ideogram-4/generate) |
| Image | Qwen Image 3 | Alibaba | Text to image | `alibaba/qwen-image-3/text-to-image` | text | none (additionalProperties:false) | `seed`: 0–2147483647, no default<br>`resolution`: 1k\|2k, def 1k<br>`aspect_ratio`: 1:1\|2:3\|3:2\|3:4\|4:3\|7:9\|9:7\|9:16\|16:9\|21:9, def 1:1<br>`prompt_extend`: bool, def true<br>`enable_thinking`: bool, def true<br>`negative_prompt`: text<br>`prompt_extend_mode`: direct\|agent, def direct<br><i>enable_thinking=true ⇒ prompt_extend must be true; always send both</i> | req, ≥1 non-whitespace char (~4,500 tokens advisory) | Console price list (pending owner access) | Live | [qwen-image-3/text-to-image](https://docs.higgsfield.ai/docs/models/qwen-image-3/text-to-image) |
| Image | Qwen Image 3 | Alibaba | Edit images | `alibaba/qwen-image-3/edit` | reference | reference:image_urls ×3* (min 1) | `seed`: 0–2147483647, no default<br>`resolution`: 1k\|2k, def 1k<br>`aspect_ratio`: 1:1\|2:3\|3:2\|3:4\|4:3\|7:9\|9:7\|9:16\|16:9\|21:9, def 1:1<br>`prompt_extend`: bool, def true<br>`enable_thinking`: bool, def true<br>`negative_prompt`: text<br>`prompt_extend_mode`: direct only, def direct<br><i>enable_thinking=true ⇒ prompt_extend must be true; prompt_extend_mode single value (hide)</i> | req (edit instruction), ≥1 non-whitespace char (~4,500 tokens advisory) | Console price list (pending owner access) | Live | [qwen-image-3/edit](https://docs.higgsfield.ai/docs/models/qwen-image-3/edit) |
| Image | Recraft V4.1 | Recraft | Text to image | `recraft/v4.1/text-to-image` | text | none (additionalProperties:false) | `colors`: array of {rgb:[R,G,B] 0–255} (no count limit documented)<br>`resolution`: 1k only, def 1k<br>`aspect_ratio`: 1:1\|2:1\|1:2\|3:2\|2:3\|4:3\|3:4\|5:4\|4:5\|6:10\|14:10\|10:14\|16:9\|9:16, def 1:1<br>`output_format`: jpg\|png\|webp, def jpg<br>`background_color`: {rgb:[R,G,B]} 0–255<br><i>resolution single value (hide); 2K = Pro endpoint</i> | req 1–10,000 | Console price list (pending owner access) | Live | [recraft-v4-1/text-to-image](https://docs.higgsfield.ai/docs/models/recraft-v4-1/text-to-image) |
| Image | Recraft V4.1 Pro | Recraft | Text to image | `recraft/v4.1/pro/text-to-image` | text | none | `colors`: array of {rgb:[R,G,B] 0–255} (no count limit documented)<br>`resolution`: 2k only, def 2k<br>`aspect_ratio`: 1:1\|2:1\|1:2\|3:2\|2:3\|4:3\|3:4\|5:4\|4:5\|6:10\|14:10\|10:14\|16:9\|9:16, def 1:1<br>`output_format`: jpg\|png\|webp, def jpg<br>`background_color`: {rgb:[R,G,B]} 0–255<br><i>resolution single value (hide)</i> | req 1–10,000 | Console price list (pending owner access) | Live | [recraft-v4-1-pro/generate](https://docs.higgsfield.ai/docs/models/recraft-v4-1-pro/generate) |
| Image | Recraft V4.1 Utility | Recraft | Text to image | `recraft/v4.1/utility/text-to-image` | text | none | `colors`: array of {rgb:[R,G,B] 0–255} (no count limit documented)<br>`resolution`: 1k only, def 1k<br>`aspect_ratio`: 1:1\|2:1\|1:2\|3:2\|2:3\|4:3\|3:4\|5:4\|4:5\|6:10\|14:10\|10:14\|16:9\|9:16, def 1:1<br>`output_format`: jpg\|png\|webp, def jpg<br>`background_color`: {rgb:[R,G,B]} 0–255<br><i>resolution single value (hide); 2K = Utility Pro endpoint</i> | req 1–10,000 | Console price list (pending owner access) | Live | [recraft-v4-1-utility/text-to-image](https://docs.higgsfield.ai/docs/models/recraft-v4-1-utility/text-to-image) |
| Image | Recraft V4.1 Utility Pro | Recraft | Text to image | `recraft/v4.1/utility/pro/text-to-image` | text | none | `colors`: array of {rgb:[R,G,B] 0–255} (no count limit documented)<br>`resolution`: 2k only, def 2k<br>`aspect_ratio`: 1:1\|2:1\|1:2\|3:2\|2:3\|4:3\|3:4\|5:4\|4:5\|6:10\|14:10\|10:14\|16:9\|9:16, def 1:1<br>`output_format`: jpg\|png\|webp, def jpg<br>`background_color`: {rgb:[R,G,B]} 0–255<br><i>resolution single value (hide)</i> | req 1–10,000 | Console price list (pending owner access) | Live | [recraft-v4-1-utility-pro/text-to-image](https://docs.higgsfield.ai/docs/models/recraft-v4-1-utility-pro/text-to-image) |
| Image | Z-Image Turbo | Alibaba | Generate | `z-image/turbo` | text | none (additionalProperties:false) | `seed`: 0–2147483647, no default<br>`resolution`: 1k\|2k, def 1k<br>`aspect_ratio`: 1:1\|2:3\|3:2\|3:4\|4:3\|7:9\|9:7\|9:16\|16:9\|21:9, def 1:1<br>`prompt_extend`: bool, def false<br><i>prompt_extend=true is billed at the enhanced price tier</i> | req 1–800, non-whitespace | Console price list (pending owner access) · prompt_extend uses the enhanced tier (docs) | Live | [z-image-turbo/generate](https://docs.higgsfield.ai/docs/models/z-image-turbo/generate) |
| Image | Flux 2 | Black Forest Labs | Text to image (template label 'Flux 2') | `flux-2-pro` | text (+refs via mapByPaths) | reference:image_urls ×8 (template default) | aspect_ratio: auto\|1:1\|4:3\|3:4\|16:9\|9:16, def 1:1<br>resolution: 1k\|2k\|4k, def 1k<br><i>template imageModel() defaults, not from docs</i> | not enforced by template | None: not in docs or in the public console list | Template-only | template `flux-2.ts` |

### 3.2 Video

| Surface | Family | Provider | Workflow | REST path | Input mode | Media inputs (role:field ×max) | Settings (field: values/range, default) | Prompt | Price source | Status | Docs |
|---|---|---|---|---|---|---|---|---|---|---|---|
| Video | Seedance 2.5 | ByteDance | Text to video | `bytedance/seedance-2.5/text-to-video` | text | none (additionalProperties:false) | `duration`: 4–30, def 5<br>`resolution`: 480p\|720p\|1080p, def 720p<br>`aspect_ratio`: 16:9\|4:3\|1:1\|3:4\|9:16\|21:9, def 16:9<br>`bitrate_mode`: standard\|high, def high<br>`output_format`: mp4\|mov, def mp4<br>`generate_audio`: bool, def true | req, minLength 1, non-blank | Console price list (pending owner access) | Live | [seedance-2-5/text-to-video](https://docs.higgsfield.ai/docs/models/seedance-2-5/text-to-video) |
| Video | Seedance 2.5 | ByteDance | Image to video | `bytedance/seedance-2.5/image-to-video` | image (start ± end) | start:image_url ×1*<br>end:end_image_url ×1 | `duration`: 4–30, def 5<br>`resolution`: 480p\|720p\|1080p, def 720p<br>`bitrate_mode`: standard\|high, def high<br>`generate_audio`: bool, def true<br><i>No aspect_ratio: framing follows image_url</i> | opt (minLength 1 if sent; omit when blank) | Console price list (pending owner access) | Live | [seedance-2-5/image-to-video](https://docs.higgsfield.ai/docs/models/seedance-2-5/image-to-video) |
| Video | Seedance 2.5 | ByteDance | Reference to video | `bytedance/seedance-2.5/reference-to-video` | reference | reference:image_urls ×30†<br>video:video_urls ×10† (≤30 s total)<br>audio:audio_urls ×10† (≤30 s total; audio-only allowed)<br>† ≥1 non-empty array; ≤50 items total | `duration`: 4–30, def 5<br>`resolution`: 480p\|720p\|1080p, def 720p<br>`aspect_ratio`: 16:9\|4:3\|1:1\|3:4\|9:16\|21:9, def 16:9<br>`bitrate_mode`: standard\|high, def high<br>`generate_audio`: bool, def true | opt (minLength 1 if sent) | Console price list (pending owner access) | Live | [seedance-2-5/reference-to-video](https://docs.higgsfield.ai/docs/models/seedance-2-5/reference-to-video) |
| Video | Seedance 2.5 | ByteDance | Video edit | `bytedance/seedance-2.5/video-edit` | video-edit | source:video_url ×1*<br>video:video_urls ×9 (schema 10; source counts)<br>reference:image_urls ×30<br>audio:audio_urls ×10<br>≤50 items total incl. source | `resolution`: 480p\|720p\|1080p, def 720p<br>`bitrate_mode`: standard\|high, def high<br>`generate_audio`: bool, def true<br><i>No duration: length follows the processed source (≥4 s)</i> | req, minLength 1 | Console price list (pending owner access) | Live | [seedance-2-5/video-edit](https://docs.higgsfield.ai/docs/models/seedance-2-5/video-edit) |
| Video | Seedance 2.5 | ByteDance | Video extend | `bytedance/seedance-2.5/video-extend` | video-extend | source:video_url ×1*<br>video:video_urls ×9 (schema 10; source counts)<br>reference:image_urls ×30<br>audio:audio_urls ×10<br>≤50 items total incl. source | `duration`: 4–30, def 5<br>`resolution`: 480p\|720p\|1080p, def 720p<br>`bitrate_mode`: standard\|high, def high<br>`generate_audio`: bool, def true<br><i>Docs do not say whether duration is added or total length</i> | req, minLength 1 | Console price list (pending owner access) | Live | [seedance-2-5/video-extend](https://docs.higgsfield.ai/docs/models/seedance-2-5/video-extend) |
| Video | Seedance 2.0 | ByteDance | Text to video | `bytedance/seedance-2.0/text-to-video` | text | none (additionalProperties:false) | `duration`: 4–15, def 5<br>`resolution`: 480p\|720p\|1080p\|4k, def 720p<br>`aspect_ratio`: 16:9\|4:3\|1:1\|3:4\|9:16\|21:9, def 16:9<br>`generate_audio`: bool, def true | req, minLength 1, non-blank | Console price list (pending owner access) | Live | [seedance-2/text-to-video](https://docs.higgsfield.ai/docs/models/seedance-2/text-to-video) |
| Video | Seedance 2.0 | ByteDance | Image to video | `bytedance/seedance-2.0/image-to-video` | image (start ± end) | start:image_url ×1*<br>end:end_image_url ×1 | `duration`: 4–15, def 5<br>`resolution`: 480p\|720p\|1080p\|4k, def 720p<br>`generate_audio`: bool, def true<br><i>No aspect_ratio: framing follows image_url</i> | opt (minLength 1 if sent) | Console price list (pending owner access) | Live | [seedance-2/image-to-video](https://docs.higgsfield.ai/docs/models/seedance-2/image-to-video) |
| Video | Seedance 2.0 | ByteDance | Reference to video | `bytedance/seedance-2.0/reference-to-video` | reference | reference:image_urls ×9†<br>video:video_urls ×3† (each trimmed to 15 s)<br>audio:audio_urls ×3 (2–15 s each, ≤15 s total; needs image or video)<br>† image_urls or video_urls non-empty | `duration`: 4–15, def 5<br>`resolution`: 480p\|720p\|1080p\|4k, def 720p<br>`aspect_ratio`: 16:9\|4:3\|1:1\|3:4\|9:16\|21:9, def 16:9<br>`generate_audio`: bool, def true | opt (minLength 1 if sent) | Console price list (pending owner access) | Live | [seedance-2/reference-to-video](https://docs.higgsfield.ai/docs/models/seedance-2/reference-to-video) |
| Video | Kling 3.0 | Kling | Standard · Text to video | `kling-video/v3.0/std/text-to-video` | text | none | `sound`: on\|off, def on<br>`duration`: 3–15, def 5<br>`elements`: string[] (no count limit documented)<br>`cfg_scale`: 0–1 step 0.01, def 0.5<br>`multi_shots`: bool, def false<br>`aspect_ratio`: 16:9\|9:16\|1:1, def 16:9<br>`multi_prompt`: 1–6 × {prompt ≤512, duration 1–15}<br><i>multi_prompt only with multi_shots=true; summed shot durations replace duration (billing too); Standard: never send multi_prompt:[]; elements hidden in v1</i> | req (usage notes; not in schema `required`), ≤2,500 chars, truncated beyond | Console price list (pending owner access) | Live | [kling-3/standard-text-to-video](https://docs.higgsfield.ai/docs/models/kling-3/standard-text-to-video) |
| Video | Kling 3.0 | Kling | Standard · Image to video | `kling-video/v3.0/std/image-to-video` | image (start ± end) | start:image_url ×1*<br>end:last_image_url ×1 | `sound`: on\|off, def on<br>`duration`: 3–15, def 5<br>`elements`: string[] (no count limit documented)<br>`cfg_scale`: 0–1 step 0.01, def 0.5<br>`multi_shots`: bool, def false<br>`multi_prompt`: 1–6 × {prompt ≤512, duration 1–15}<br><i>No aspect_ratio; multi-shot rules as t2v; Standard: never send multi_prompt:[]; elements hidden in v1</i> | req (usage notes; not in schema `required`), ≤2,500 chars, truncated beyond | Console price list (pending owner access) | Live | [kling-3/standard-image-to-video](https://docs.higgsfield.ai/docs/models/kling-3/standard-image-to-video) |
| Video | Kling 3.0 | Kling | Pro · Text to video | `kling-video/v3.0/pro/text-to-video` | text | none | `sound`: on\|off, def on<br>`duration`: 3–15, def 5<br>`elements`: string[] (no count limit documented)<br>`cfg_scale`: 0–1 step 0.01, def 0.5<br>`multi_shots`: bool, def false<br>`aspect_ratio`: 16:9\|9:16\|1:1, def 16:9<br>`multi_prompt`: 0–6 × {prompt ≤512, duration 1–15}<br><i>Multi-shot rules as Standard; elements hidden in v1</i> | req (usage notes; not in schema `required`), ≤2,500 chars, truncated beyond | Console price list (pending owner access) | Live | [kling-3/pro-text-to-video](https://docs.higgsfield.ai/docs/models/kling-3/pro-text-to-video) |
| Video | Kling 3.0 | Kling | Pro · Image to video | `kling-video/v3.0/pro/image-to-video` | image (start ± end) | start:image_url ×1*<br>end:last_image_url ×1 | `sound`: on\|off, def on<br>`duration`: 3–15, def 5<br>`elements`: string[] (no count limit documented)<br>`cfg_scale`: 0–1 step 0.01, def 0.5<br>`multi_shots`: bool, def false<br>`multi_prompt`: 0–6 × {prompt ≤512, duration 1–15}<br><i>No aspect_ratio; elements hidden in v1</i> | req (usage notes; not in schema `required`), ≤2,500 chars, truncated beyond | Console price list (pending owner access) | Live | [kling-3/pro-image-to-video](https://docs.higgsfield.ai/docs/models/kling-3/pro-image-to-video) |
| Video | Kling 3.0 | Kling | 4K · Text to video | `kling-video/v3.0/4k/text-to-video` | text | none | `sound`: on\|off, def on<br>`duration`: 3–15, def 5<br>`elements`: string[] (no count limit documented)<br>`cfg_scale`: 0–1 step 0.01, def 0.5<br>`multi_shots`: bool, def false<br>`aspect_ratio`: 16:9\|9:16\|1:1, def 16:9<br>`multi_prompt`: 0–6 × {prompt ≤512, duration 1–15}<br><i>Multi-shot rules as Standard; elements hidden in v1</i> | req (usage notes; not in schema `required`), ≤2,500 chars, truncated beyond | Console price list (pending owner access) | Live | [kling-3/4k-text-to-video](https://docs.higgsfield.ai/docs/models/kling-3/4k-text-to-video) |
| Video | Kling 3.0 | Kling | 4K · Image to video | `kling-video/v3.0/4k/image-to-video` | image (start ± end) | start:image_url ×1*<br>end:last_image_url ×1 | `sound`: on\|off, def on<br>`duration`: 3–15, def 5<br>`elements`: string[] (no count limit documented)<br>`cfg_scale`: 0–1 step 0.01, def 0.5<br>`multi_shots`: bool, def false<br>`multi_prompt`: 0–6 × {prompt ≤512, duration 1–15}<br><i>No aspect_ratio; elements hidden in v1</i> | req (usage notes; not in schema `required`), ≤2,500 chars, truncated beyond | Console price list (pending owner access) | Live | [kling-3/4k-image-to-video](https://docs.higgsfield.ai/docs/models/kling-3/4k-image-to-video) |
| Video | Kling 3.0 | Kling | Turbo · Text to video | `kling-video/v3.0-turbo/text-to-video` | text | none | `duration`: 3–15, def 5<br>`resolution`: 720p\|1080p, def 720p<br>`aspect_ratio`: 16:9\|9:16\|1:1, def 16:9<br><i>No sound, multi-shot or elements</i> | req, ≤3,072 chars (truncated beyond) | Console price list (pending owner access) | Live | [kling-3/turbo-text-to-video](https://docs.higgsfield.ai/docs/models/kling-3/turbo-text-to-video) |
| Video | Kling 3.0 | Kling | Turbo · Image to video | `kling-video/v3.0-turbo/image-to-video` | image (start only) | start:image_url ×1* | `duration`: 3–15, def 5<br>`resolution`: 720p\|1080p, def 720p<br><i>No aspect_ratio, end frame, sound, multi-shot or elements</i> | req, ≤2,500 chars | Console price list (pending owner access) | Live | [kling-3/turbo-image-to-video](https://docs.higgsfield.ai/docs/models/kling-3/turbo-image-to-video) |
| Video | Kling 3.0 Motion Control | Kling | Standard | `kling-video/v3/motion-control/std` | motion-control | start:image_url ×1* (character image, ≤10 MB, sides 300–65,536 px)<br>source:video_url ×1* (motion clip 3–30 s; >100 MB compressed) | `keep_original_sound`: yes\|no, def yes<br>`character_orientation`: image\|video, def video<br><i>Never send duration: output length follows the reference clip</i> | opt (def "") | Console price list (pending owner access) | Live | [kling-3-motion-control/std](https://docs.higgsfield.ai/docs/models/kling-3-motion-control/std) |
| Video | Kling 3.0 Motion Control | Kling | Pro | `kling-video/v3/motion-control/pro` | motion-control | start:image_url ×1* (character image, ≤10 MB, sides 300–65,536 px)<br>source:video_url ×1* (motion clip 3–30 s; >100 MB compressed) | `keep_original_sound`: yes\|no, def yes<br>`character_orientation`: image\|video, def video<br><i>Never send duration</i> | opt (def "") | Console price list (pending owner access) | Live | [kling-3-motion-control/pro](https://docs.higgsfield.ai/docs/models/kling-3-motion-control/pro) |
| Video | Kling 2.6 | Kling | Pro text to video | `kling-video/v2.6/pro/text-to-video` | text | none | `sound`: on\|off, def on<br>`duration`: 5\|10, def 5<br>`cfg_scale`: 0–1 step 0.01, def 0.5<br>`aspect_ratio`: 16:9\|9:16\|1:1, def 16:9 | req (no documented limit) | Console price list (pending owner access) | Live | [kling-2-6/pro-text-to-video](https://docs.higgsfield.ai/docs/models/kling-2-6/pro-text-to-video) |
| Video | Kling 2.6 | Kling | Pro image to video | `kling-video/v2.6/pro/image-to-video` | image (start only) | start:image_url ×1* | `sound`: on\|off, def on<br>`duration`: 5\|10, def 5<br>`cfg_scale`: 0–1 step 0.01, def 0.5<br>`aspect_ratio`: 16:9\|9:16\|1:1, no default<br><i>aspect_ratio has no default here: offer Auto = omit</i> | req (no documented limit) | Console price list (pending owner access) | Live | [kling-2-6/pro-image-to-video](https://docs.higgsfield.ai/docs/models/kling-2-6/pro-image-to-video) |
| Video | Kling 2.6 Motion Control | Kling | Standard | `kling-video/motion-control/std` | motion-control | start:image_url ×1* (character image, ≤10 MB, sides 300–65,536 px)<br>source:video_url ×1* (motion clip 3–30 s; >100 MB compressed) | `keep_original_sound`: yes\|no, def yes<br>`character_orientation`: image\|video, def video<br><i>Never send duration; path has no version segment</i> | opt (def "") | Console price list (pending owner access) | Live | [kling-2-6-motion-control/std](https://docs.higgsfield.ai/docs/models/kling-2-6-motion-control/std) |
| Video | Kling 2.6 Motion Control | Kling | Pro | `kling-video/motion-control/pro` | motion-control | start:image_url ×1* (character image, ≤10 MB, sides 300–65,536 px)<br>source:video_url ×1* (motion clip 3–30 s; >100 MB compressed) | `keep_original_sound`: yes\|no, def yes<br>`character_orientation`: image\|video, def video<br><i>Never send duration; path has no version segment</i> | opt (def "") | Console price list (pending owner access) | Live | [kling-2-6-motion-control/pro](https://docs.higgsfield.ai/docs/models/kling-2-6-motion-control/pro) |
| Video | Kling 2.5 Turbo | Kling | Pro text to video | `kling-video/v2.5-turbo/pro/text-to-video` | text | none | `duration`: 5\|10, def 5<br>`cfg_scale`: 0–1 step 0.01, def 0.5<br>`negative_prompt`: text, def ""<br><i>No sound or aspect_ratio field</i> | req (no documented limit) | Console price list (pending owner access) | Live | [kling-2-5-turbo/pro-text-to-video](https://docs.higgsfield.ai/docs/models/kling-2-5-turbo/pro-text-to-video) |
| Video | Kling 2.5 Turbo | Kling | Pro image to video | `kling-video/v2.5-turbo/pro/image-to-video` | image (start only) | start:image_url ×1* | `duration`: 5\|10, def 5<br>`cfg_scale`: 0–1 step 0.01, def 0.5<br>`negative_prompt`: text, def ""<br><i>No sound or aspect_ratio field</i> | req (no documented limit) | Console price list (pending owner access) | Live | [kling-2-5-turbo/pro-image-to-video](https://docs.higgsfield.ai/docs/models/kling-2-5-turbo/pro-image-to-video) |
| Video | Kling 2.5 Turbo | Kling | Standard image to video | `kling-video/v2.5-turbo/standard/image-to-video` | image (start only) | start:image_url ×1* | `duration`: 5\|10, def 5<br>`cfg_scale`: 0–1 step 0.01, def 0.5<br>`negative_prompt`: text, def ""<br><i>Standard exists only as image-to-video; path spells `standard`</i> | req (no documented limit) | Console price list (pending owner access) | Live | [kling-2-5-turbo/standard-image-to-video](https://docs.higgsfield.ai/docs/models/kling-2-5-turbo/standard-image-to-video) |
| Video | Kling O3 | Kling | First last frame | `kling-video/o3/first-last-frame` | firstLast | start:first_frame_url ×1*<br>end:last_frame_url ×1 | `mode`: std\|pro\|4k, def pro<br>`sound`: on\|off, def off<br>`duration`: 3–15, def 5<br>`multi_shots`: bool, def false<br>`aspect_ratio`: 16:9\|9:16\|1:1, no default<br>`multi_prompt`: 1–6 × {prompt ≤512, duration 1–15}<br><i>multi_shots=true ⇒ multi_prompt* (1–6); summed shot durations drive generation and billing; aspect_ratio has no default (Auto = omit)</i> | req always (schema: only when multi_shots=false), ≤2,500 | Console price list (pending owner access) | Live | [kling-o3/first-last-frame](https://docs.higgsfield.ai/docs/models/kling-o3/first-last-frame) |
| Video | Kling O3 | Kling | Image reference | `kling-video/o3/image-reference` | reference (also our prompt-only path) | reference:image_urls (no documented max)<br>first_frame_url / last_frame_url: schema-only, not exposed | `mode`: std\|pro\|4k, def std<br>`sound`: on\|off, def off<br>`duration`: 3–15, def 5<br>`elements`: string[] (no count limit documented)<br>`shot_type`: customize\|intelligent, def customize<br>`multi_shots`: bool, def false<br>`aspect_ratio`: 16:9\|9:16\|1:1, no default<br>`multi_prompt`: 1–6 × {prompt ≤512, duration 0–15}<br><i>mode default is std here (pro elsewhere): always send mode; schema allows shot duration 0, docs reject it: enforce 1–15; elements hidden in v1</i> | req always (schema: only when multi_shots=false), ≤2,500 | Console price list (pending owner access) | Live | [kling-o3/image-reference](https://docs.higgsfield.ai/docs/models/kling-o3/image-reference) |
| Video | Kling O3 | Kling | Video reference | `kling-video/o3/video-reference` | video-reference | video:video_urls ×1* (array of one; no documented limits)<br>reference:image_urls ×4 | `mode`: std\|pro, def pro<br>`duration`: 3–10, def 5<br>`elements`: string[] 0–4<br>`aspect_ratio`: 16:9\|9:16\|1:1, no default<br><i>No 4k and no sound; elements hidden in v1</i> | req, ≤2,500 | Console price list (pending owner access) | Live | [kling-o3/video-reference](https://docs.higgsfield.ai/docs/models/kling-o3/video-reference) |
| Video | Kling O3 | Kling | Video edit | `kling-video/o3/video-edit` | video-edit | source:video_urls ×1* (array of one; 3–15.5 s, ≤200 MB)<br>reference:image_urls ×4 | `mode`: std\|pro\|4k, def pro<br>`elements`: string[] 0–4<br><i>No duration/aspect/sound: length follows source; elements hidden in v1</i> | req, ≤2,500 | Console price list (pending owner access) | Live | [kling-o3/video-edit](https://docs.higgsfield.ai/docs/models/kling-o3/video-edit) |
| Video | Kling Omni | Kling | First last frame | `kling-video/omni/first-last-frame` | firstLast | start:first_frame_url ×1*<br>end:last_frame_url ×1 | `mode`: std\|pro, def pro<br>`duration`: 5\|10, def 5<br>`aspect_ratio`: 16:9\|9:16\|1:1, def 16:9<br><i>No sound or multi-shot</i> | req, ≤2,500 | Console price list (pending owner access) | Live | [kling-omni/first-last-frame](https://docs.higgsfield.ai/docs/models/kling-omni/first-last-frame) |
| Video | Kling Omni | Kling | Image reference | `kling-video/omni/image-reference` | reference (also our prompt-only path) | reference:image_urls (no documented max) | `mode`: std\|pro, def pro<br>`duration`: 3–10, def 5<br>`elements`: string[] (no count limit documented)<br>`aspect_ratio`: 16:9\|9:16\|1:1, def 16:9<br><i>elements hidden in v1</i> | req, ≤2,500 | Console price list (pending owner access) | Live | [kling-omni/image-reference](https://docs.higgsfield.ai/docs/models/kling-omni/image-reference) |
| Video | Kling Omni | Kling | Video reference | `kling-video/omni/video-reference` | video-reference | video:video_urls ×1* (array of one; no documented limits)<br>reference:image_urls ×4 | `mode`: std\|pro, def pro<br>`duration`: 3–10, def 5<br>`elements`: string[] 0–4<br>`aspect_ratio`: 16:9\|9:16\|1:1, def 16:9<br><i>Schema has a stray `mode` object nested in duration: ignore; elements hidden in v1</i> | req, ≤2,500 | Console price list (pending owner access) | Live | [kling-omni/video-reference](https://docs.higgsfield.ai/docs/models/kling-omni/video-reference) |
| Video | Kling Omni | Kling | Video edit | `kling-video/omni/video-edit` | video-edit | source:video_urls ×1* (array of one; 3–10 s, ≤200 MB)<br>reference:image_urls ×4 | `mode`: std\|pro, def pro<br>`elements`: string[] 0–4<br><i>No duration/aspect: length follows source; elements hidden in v1</i> | req, ≤2,500 | Console price list (pending owner access) | Live | [kling-omni/video-edit](https://docs.higgsfield.ai/docs/models/kling-omni/video-edit) |
| Video | Wan 3.0 | Alibaba | Text to video | `alibaba/wan-3.0/text-to-video` | text | none | `seed`: 0–2147483647, no default<br>`duration`: 2–30, def 5<br>`resolution`: 480p\|720p\|1080p, def 1080p<br>`aspect_ratio`: 16:9\|4:3\|1:1\|3:4\|9:16\|adaptive, def adaptive<br>`generate_audio`: bool, def true<br>`enable_thinking`: bool, def false<br><i>seed 0 passes validation but is not forwarded (treat as random)</i> | req | Console price list (pending owner access) | Live | [wan-3/text-to-video](https://docs.higgsfield.ai/docs/models/wan-3/text-to-video) |
| Video | Wan 3.0 | Alibaba | Image to video | `alibaba/wan-3.0/image-to-video` | image (start ± end) | start:image_url ×1*<br>end:end_image_url ×1 | `seed`: 0–2147483647, no default<br>`duration`: 2–30, def 5<br>`resolution`: 480p\|720p\|1080p, def 1080p<br>`aspect_ratio`: 16:9\|4:3\|1:1\|3:4\|9:16\|adaptive, def adaptive<br>`generate_audio`: bool, def true<br>`enable_thinking`: bool, def false<br><i>seed 0 not forwarded</i> | req | Console price list (pending owner access) | Live | [wan-3/image-to-video](https://docs.higgsfield.ai/docs/models/wan-3/image-to-video) |
| Video | Wan 3.0 | Alibaba | Reference to video | `alibaba/wan-3.0/reference-to-video` | reference | reference:image_urls ×10<br>video:video_urls ×5 (1–30 s each, ≤30 s total)<br>audio:audio_urls ×5 (WAV/MP3, ≤30 s total)<br>other:document:file_url ×1 (docx/xlsx/pptx/pdf/md) | `seed`: 0–2147483647, no default<br>`duration`: 2–30, def 5<br>`link_url`: URL<br>`resolution`: 480p\|720p\|1080p, def 1080p<br>`aspect_ratio`: 16:9\|4:3\|1:1\|3:4\|9:16\|adaptive, def adaptive<br>`generate_audio`: bool, def true<br>`enable_thinking`: bool, def false<br><i>file_url and link_url mutually exclusive (file_url wins); either forces enable_thinking; seed 0 not forwarded</i> | req (all references optional) | Console price list (pending owner access) | Live | [wan-3/reference-to-video](https://docs.higgsfield.ai/docs/models/wan-3/reference-to-video) |
| Video | Wan 3.0 Prime | Alibaba | Text to video | `alibaba/wan-3.0-prime/text-to-video` | text | none | `seed`: 0–2147483647, no default<br>`duration`: 2–30, def 5<br>`resolution`: 480p\|720p\|1080p, def 1080p<br>`aspect_ratio`: 16:9\|4:3\|1:1\|3:4\|9:16\|adaptive, def adaptive<br>`generate_audio`: bool, def true<br>`enable_thinking`: bool, def false<br><i>Same schema as Wan 3.0</i> | req | Console price list (pending owner access) | Live | [wan-3-prime/text-to-video](https://docs.higgsfield.ai/docs/models/wan-3-prime/text-to-video) |
| Video | Wan 3.0 Prime | Alibaba | Image to video | `alibaba/wan-3.0-prime/image-to-video` | image (start ± end) | start:image_url ×1*<br>end:end_image_url ×1 | `seed`: 0–2147483647, no default<br>`duration`: 2–30, def 5<br>`resolution`: 480p\|720p\|1080p, def 1080p<br>`aspect_ratio`: 16:9\|4:3\|1:1\|3:4\|9:16\|adaptive, def adaptive<br>`generate_audio`: bool, def true<br>`enable_thinking`: bool, def false<br><i>Same schema as Wan 3.0</i> | req | Console price list (pending owner access) | Live | [wan-3-prime/image-to-video](https://docs.higgsfield.ai/docs/models/wan-3-prime/image-to-video) |
| Video | Wan 3.0 Prime | Alibaba | Reference to video | `alibaba/wan-3.0-prime/reference-to-video` | reference | reference:image_urls ×10<br>video:video_urls ×5 (1–30 s each, ≤30 s total)<br>audio:audio_urls ×5 (WAV/MP3, ≤30 s total)<br>other:document:file_url ×1 (docx/xlsx/pptx/pdf/md) | `seed`: 0–2147483647, no default<br>`duration`: 2–30, def 5<br>`link_url`: URL<br>`resolution`: 480p\|720p\|1080p, def 1080p<br>`aspect_ratio`: 16:9\|4:3\|1:1\|3:4\|9:16\|adaptive, def adaptive<br>`generate_audio`: bool, def true<br>`enable_thinking`: bool, def false<br><i>Same rules as Wan 3.0 reference</i> | req (all references optional) | Console price list (pending owner access) | Live | [wan-3-prime/reference-to-video](https://docs.higgsfield.ai/docs/models/wan-3-prime/reference-to-video) |
| Video | Wan 2.7 | Alibaba | Text to video | `wan/v2.7/text-to-video` | text | audio:audio_url ×1 (driving audio) | `seed`: 1–2147483646, no default<br>`duration`: 2–15, def 5<br>`resolution`: 720p\|1080p, def 720p<br>`aspect_ratio`: 16:9\|9:16\|1:1\|4:3\|3:4, def 16:9<br>`prompt_extend`: bool, def false<br>`negative_prompt`: text, def ""<br><i>Schema title says 'Wan 2.6 Playground' (copy-paste)</i> | req, must contain text | Console price list (pending owner access) | Live | [wan-2-7/text-to-video](https://docs.higgsfield.ai/docs/models/wan-2-7/text-to-video) |
| Video | Wan 2.7 | Alibaba | Image to video | `wan/v2.7/image-to-video` | image (start ± end) | start:image_url ×1*<br>end:end_image_url ×1<br>audio:audio_url ×1 (driving audio) | `seed`: 1–2147483646, no default<br>`duration`: 2–15, def 5<br>`resolution`: 720p\|1080p, def 720p<br>`prompt_extend`: bool, def false<br>`negative_prompt`: text, def ""<br><i>No aspect_ratio field</i> | opt | Console price list (pending owner access) | Live | [wan-2-7/image-to-video](https://docs.higgsfield.ai/docs/models/wan-2-7/image-to-video) |
| Video | Wan 2.7 | Alibaba | Reference to video | `wan/v2.7/reference-to-video` | reference | reference:image_urls ×5†<br>video:video_urls ×5†<br>† ≥1 non-empty; images + videos ≤5 (submit-time) | `seed`: 1–2147483646, no default<br>`duration`: 2–10, def 5<br>`resolution`: 720p\|1080p, def 720p<br>`aspect_ratio`: 16:9\|9:16, def 16:9<br>`prompt_extend`: bool, def false<br>`negative_prompt`: text, def "" | req | Console price list (pending owner access) | Live | [wan-2-7/reference-to-video](https://docs.higgsfield.ai/docs/models/wan-2-7/reference-to-video) |
| Video | Wan 2.6 | Alibaba | Text to video | `wan/v2.6/text-to-video` | text | audio:audio_url ×1 (audio reference) | `seed`: -1–10000000, no default<br>`duration`: 5\|10\|15, def 5<br>`resolution`: 720p\|1080p, def 720p<br>`multi_shots`: bool, def false<br>`prompt_extend`: bool, def false<br><i>multi_shots=true forces prompt_extend on; no aspect_ratio; meaning of seed -1 undocumented</i> | req | Console price list (pending owner access) | Live | [wan-2-6/text-to-video](https://docs.higgsfield.ai/docs/models/wan-2-6/text-to-video) |
| Video | Wan 2.6 | Alibaba | Image to video | `wan/v2.6/image-to-video` | image (start only) | start:image_url ×1* (resized to ≤1,440 px side)<br>audio:audio_url ×1 | `seed`: -1–10000000, no default<br>`duration`: 5\|10\|15, def 5<br>`resolution`: 480p\|720p\|1080p, def 720p<br>`multi_shots`: bool, def false<br>`prompt_extend`: bool, def false<br>`negative_prompt`: text, def ""<br><i>multi_shots=true forces prompt_extend on; no aspect_ratio; no end frame</i> | req | Console price list (pending owner access) | Live | [wan-2-6/image-to-video](https://docs.higgsfield.ai/docs/models/wan-2-6/image-to-video) |
| Video | Wan 2.6 | Alibaba | Reference to video | `wan/v2.6/reference-to-video` | reference | video:video_urls ×3* (min 1) | `duration`: 5\|10, def 5<br>`resolution`: 720p\|1080p, def 720p<br>`aspect_ratio`: 16:9\|9:16\|1:1\|4:3\|3:4, def 16:9<br><i>No seed, multi-shot, audio or negative prompt here</i> | req | Console price list (pending owner access) | Live | [wan-2-6/reference-to-video](https://docs.higgsfield.ai/docs/models/wan-2-6/reference-to-video) |
| Video | HappyHorse 1.1 | Alibaba | Text to video | `alibaba/happy-horse/v1.1/text-to-video` | text | none | `seed`: 1–2147483646, no default<br>`duration`: 3–15, def 5<br>`resolution`: 720p\|1080p, def 1080p<br>`aspect_ratio`: 16:9\|9:16\|1:1\|4:3\|3:4, def 16:9 | req (empty string rejected) | Console price list (pending owner access) | Live | [happy-horse-1-1/text-to-video](https://docs.higgsfield.ai/docs/models/happy-horse-1-1/text-to-video) |
| Video | HappyHorse 1.1 | Alibaba | Image to video | `alibaba/happy-horse/v1.1/image-to-video` | image (start only) | start:image_url ×1* | `seed`: 1–2147483646, no default<br>`duration`: 2–15, def 5<br>`resolution`: 720p\|1080p, def 1080p<br><i>No aspect_ratio, no end frame</i> | opt | Console price list (pending owner access) | Live | [happy-horse-1-1/image-to-video](https://docs.higgsfield.ai/docs/models/happy-horse-1-1/image-to-video) |
| Video | HappyHorse 1.1 | Alibaba | Reference to video | `alibaba/happy-horse/v1.1/reference-to-video` | reference | reference:image_urls ×9* (1–9, submit-time) | `seed`: 1–2147483646, no default<br>`duration`: 2–15, def 5<br>`resolution`: 720p\|1080p, def 1080p<br><i>No aspect_ratio; no video/audio references</i> | req | Console price list (pending owner access) | Live | [happy-horse-1-1/reference-to-video](https://docs.higgsfield.ai/docs/models/happy-horse-1-1/reference-to-video) |
| Video | Happy Horse 1.0 | Alibaba | Text to video | `alibaba/happy-horse/text-to-video` | text | none | `seed`: 1–2147483646, no default<br>`duration`: 3–15, def 5<br>`resolution`: 720p\|1080p, def 720p<br>`aspect_ratio`: 16:9\|9:16\|1:1\|4:3\|3:4, def 16:9 | req (empty string rejected) | Console price list (pending owner access) | Live | [happy-horse-1/text-to-video](https://docs.higgsfield.ai/docs/models/happy-horse-1/text-to-video) |
| Video | Happy Horse 1.0 | Alibaba | Image to video | `alibaba/happy-horse/image-to-video` | image (start only) | start:image_url ×1* | `seed`: 1–2147483646, no default<br>`duration`: 2–15, def 5<br>`resolution`: 720p\|1080p, def 720p<br><i>No aspect_ratio, no end frame</i> | opt | Console price list (pending owner access) | Live | [happy-horse-1/image-to-video](https://docs.higgsfield.ai/docs/models/happy-horse-1/image-to-video) |
| Video | Happy Horse 1.0 | Alibaba | Reference to video | `alibaba/happy-horse/reference-to-video` | reference | reference:image_urls ×9* (1–9, submit-time) | `seed`: 1–2147483646, no default<br>`duration`: 2–15, def 5<br>`resolution`: 720p\|1080p, def 720p<br><i>No aspect_ratio; no video/audio references</i> | req | Console price list (pending owner access) | Live | [happy-horse-1/reference-to-video](https://docs.higgsfield.ai/docs/models/happy-horse-1/reference-to-video) |
| Video | Genjutsu | Higgsfield | Motion transfer | `higgsfield/genjutsu/motion-transfer/v1.0` | motion-control (motion transfer) | source:video_url ×1* (≥4 s; >30 s trimmed)<br>reference:image_urls ×8* (min 1) | `resolution`: 720p\|480p\|1080p, def 720p<br><i>additionalProperties:false; never use the misspelled legacy path `higgsfiled/…`</i> | opt (≤10,000, def "") | Console price list (pending owner access) | Live | [genjutsu/motion-transfer](https://docs.higgsfield.ai/docs/models/genjutsu/motion-transfer) |
| Video | Genjutsu | Higgsfield | Object swap | `higgsfield/genjutsu/object-swap/v1.0` | object-swap | source:video_url ×1* (≥4 s; ≥409,600 px per frame; >30 s trimmed)<br>reference:image_urls ×8* (min 1) | `resolution`: 720p\|480p\|1080p, def 720p<br><i>additionalProperties:false</i> | opt (≤10,000, def "") | Console price list (pending owner access) | Live | [genjutsu/object-swap](https://docs.higgsfield.ai/docs/models/genjutsu/object-swap) |
| Video | Genjutsu | Higgsfield | Restyle | `higgsfield/genjutsu/restyle/v1.0` | restyle | source:video_url ×1* (≥4 s; ≤200 MiB; first 30 s used; audio kept)<br>reference:image_urls ×5 (character refs, ≤64 MiB each; never null) | `preset_id`*: uuid<br>`resolution`: 480p\|720p\|1080p, def 720p<br><i>preset_id* from GET /models/higgsfield/genjutsu/restyle/v1.0/presets; resolution selects the price tier</i> | opt (≤10,000, def ""; adds to the preset) | Docs: ≈$0.318 / $0.681 / $1.632 per source second (480p / 720p / 1080p) · absent from public snapshot | Live | [genjutsu/restyle](https://docs.higgsfield.ai/docs/models/genjutsu/restyle) |
| Video | Cinema Studio 4.0 | Higgsfield | Generate | `higgsfield/cinema-studio/4.0` | text \| reference (one endpoint) | reference:image_urls ×30<br>video:video_urls ×10 (≤30 s total)<br>audio:audio_urls ×10 (≤30 s total)<br>prompt tokens `<<<image_N>>>` etc. optional | `era`: 1960s\|1980s\|1990s\|2000s\|2020s, no default<br>`genre`: epic\|drama\|noir\|comedy\|horror\|action, no default<br>`light`: silhouette\|practicals\|window\|overhead-fall\|contre-jour\|soft-cross, no default<br>`pacing`: chaotic\|dynamic\|calm\|single-shot, no default<br>`duration`: 4–30, def 5<br>`resolution`: 480p\|720p, def 720p<br>`camera_lens`: clean-sharp\|anamorphic\|vintage-anamorphic\|warm-vintage\|halation-vintage, no default<br>`aspect_ratio`: 16:9\|4:3\|1:1\|3:4\|9:16\|21:9, def 16:9<br>`camera_model`: modern\|35mm-film\|8mm-film\|dv-camcorder, no default<br>`color_palette`: 50 values (listed in §4, Cinema Studio 4.0), no default<br>`generate_audio`: bool, def true<br>`camera_aperture`: f14-wide-open\|f4-moderate\|f11-deep-focus, no default<br>`camera_movement`: 33 values (listed in §4, Cinema Studio 4.0), no default<br><i>Nine creative enums have no default: Auto = omit (literal 'auto' rejected); additionalProperties:false</i> | req, minLength 1, must contain non-whitespace | Console price list (pending owner access) | Live | [cinema-studio-4/generate](https://docs.higgsfield.ai/docs/models/cinema-studio-4/generate) |
| Video | Grok Imagine Video 1.5 | xAI | Reference to video | `xai/grok-imagine-video/v1.5/reference-to-video` | text \| frame \| reference (one mode per request) | start:image_url ×1 (frame mode; not with refs)<br>reference:image_urls ×7 (refs mode)<br>audio:audio_url ×1 (string; refs mode)<br>JPEG/PNG/WebP/GIF only | `duration`: 1–15, def 5<br>`resolution`: 480p\|720p\|1080p, def 480p<br>`aspect_ratio`: auto\|1:1\|16:9\|9:16\|4:3\|3:4\|3:2\|2:3, def auto<br><i>1080p rejected when image_urls or audio_url is sent</i> | req (no documented limit) | Console price list (pending owner access) | Live | [grok-video-1-5/reference-to-video](https://docs.higgsfield.ai/docs/models/grok-video-1-5/reference-to-video) |
| Video | MiniMax H3 | MiniMax | Text to video | `minimax/h3/text-to-video` | text | none | `duration`: 5–15, def 5<br>`resolution`: 2K only, def 2K<br>`aspect_ratio`: auto\|adaptive\|21:9\|16:9\|4:3\|1:1\|3:4\|9:16, def auto<br>`aigc_watermark`: bool, def false<br><i>resolution single value "2K" (hide); auto/adaptive = 16:9 for text-only</i> | req, non-blank; first 7,000 chars used | Console price list (pending owner access) | Live | [minimax-h3/text-to-video](https://docs.higgsfield.ai/docs/models/minimax-h3/text-to-video) |
| Video | MiniMax H3 | MiniMax | Image to video | `minimax/h3/image-to-video` | image (start ± end) | start:image_url ×1*<br>end:end_image_url ×1 | `duration`: 5–15, def 5<br>`resolution`: 2K only, def 2K<br>`aspect_ratio`: auto\|adaptive\|21:9\|16:9\|4:3\|1:1\|3:4\|9:16, def auto<br>`aigc_watermark`: bool, def false<br><i>Output aspect follows the keyframe even if aspect_ratio is sent</i> | req, non-blank; first 7,000 chars used | Console price list (pending owner access) | Live | [minimax-h3/image-to-video](https://docs.higgsfield.ai/docs/models/minimax-h3/image-to-video) |
| Video | MiniMax H3 | MiniMax | Reference to video | `minimax/h3/reference-to-video` | reference | reference:image_urls ×9†<br>video:video_urls ×3† (≤15 s budget)<br>audio:audio_urls ×3 (needs image or video; ≤15 s budget)<br>† image_urls or video_urls; never send [] | `duration`: 5–15, def 5<br>`resolution`: 2K only, def 2K<br>`aspect_ratio`: auto\|adaptive\|21:9\|16:9\|4:3\|1:1\|3:4\|9:16, def auto<br>`aigc_watermark`: bool, def false | req, non-blank; first 7,000 chars used | Console price list (pending owner access) | Live | [minimax-h3/reference-to-video](https://docs.higgsfield.ai/docs/models/minimax-h3/reference-to-video) |
| Video | Hailuo 2.3 | MiniMax | Standard text to video | `minimax/hailuo-2.3/standard/text-to-video` | text | none | `duration`: 6\|10, def 6<br>`prompt_optimizer`: bool, def true<br><i>Fixed 768P output; no resolution or aspect field</i> | req (no documented limit) | Console price list (pending owner access) | Live | [hailuo-2-3/standard-text-to-video](https://docs.higgsfield.ai/docs/models/hailuo-2-3/standard-text-to-video) |
| Video | Hailuo 2.3 | MiniMax | Standard image to video | `minimax/hailuo-2.3/standard/image-to-video` | image (start only) | start:image_url ×1* | `duration`: 6\|10, def 6<br>`prompt_optimizer`: bool, def true<br><i>Fixed 768P; framing from the image; no end frame</i> | req (no documented limit) | Console price list (pending owner access) | Live | [hailuo-2-3/standard-image-to-video](https://docs.higgsfield.ai/docs/models/hailuo-2-3/standard-image-to-video) |
| Video | LTX-2.5 | Lightricks | Text to video fast | `lightricks/ltx-2.5/text-to-video/fast` | text | none (additionalProperties:false) | `fps`: 24\|25\|48\|50, def 25<br>`duration`*: 6\|8\|10, def 6<br>`resolution`: 720p\|1080p\|2k\|4k, def 720p<br>`aspect_ratio`: 16:9\|9:16, def 16:9<br>`generate_audio`: bool, def true<br>`camera_movement`: dolly_in\|dolly_out\|dolly_left\|dolly_right\|jib_up\|jib_down\|static\|focus_shift, no default<br><i>duration is required (server default 6): always send it</i> | req 2–5,000 | Console price list (pending owner access) | Live | [ltx-2-5/text-to-video-fast](https://docs.higgsfield.ai/docs/models/ltx-2-5/text-to-video-fast) |
| Video | LTX-2.5 | Lightricks | Image to video fast | `lightricks/ltx-2.5/image-to-video/fast` | image (start ± end) | start:image_url ×1*<br>end:end_image_url ×1 | `fps`: 24\|25\|48\|50, def 25<br>`duration`*: 6\|8\|10, def 6<br>`resolution`: 720p\|1080p\|2k\|4k, def 720p<br>`aspect_ratio`: 16:9\|9:16, def 16:9<br>`generate_audio`: bool, def true<br>`camera_movement`: dolly_in\|dolly_out\|dolly_left\|dolly_right\|jib_up\|jib_down\|static\|focus_shift, no default<br><i>duration required; aspect_ratio sets output size even with a frame</i> | req 2–5,000 | Console price list (pending owner access) | Live | [ltx-2-5/image-to-video-fast](https://docs.higgsfield.ai/docs/models/ltx-2-5/image-to-video-fast) |
| Video | LTX-2.5 | Lightricks | Text to video pro | `lightricks/ltx-2.5/text-to-video/pro` | text | none (additionalProperties:false) | `fps`: 24\|25\|50, def 25<br>`duration`*: 6\|8\|10, def 6<br>`resolution`: 720p\|1080p, def 720p<br>`aspect_ratio`: 16:9\|9:16, def 16:9<br>`generate_audio`: bool, def true<br>`camera_movement`: dolly_in\|dolly_out\|dolly_left\|dolly_right\|jib_up\|jib_down\|static\|focus_shift, no default<br><i>duration required; 2k/4k/48 fps are Fast-only</i> | req 2–5,000 | Console price list (pending owner access) | Live | [ltx-2-5/text-to-video-pro](https://docs.higgsfield.ai/docs/models/ltx-2-5/text-to-video-pro) |
| Video | LTX-2.5 | Lightricks | Image to video pro | `lightricks/ltx-2.5/image-to-video/pro` | image (start ± end) | start:image_url ×1*<br>end:end_image_url ×1 | `fps`: 24\|25\|50, def 25<br>`duration`*: 6\|8\|10, def 6<br>`resolution`: 720p\|1080p, def 720p<br>`aspect_ratio`: 16:9\|9:16, def 16:9<br>`generate_audio`: bool, def true<br>`camera_movement`: dolly_in\|dolly_out\|dolly_left\|dolly_right\|jib_up\|jib_down\|static\|focus_shift, no default<br><i>duration required</i> | req 2–5,000 | Console price list (pending owner access) | Live | [ltx-2-5/image-to-video-pro](https://docs.higgsfield.ai/docs/models/ltx-2-5/image-to-video-pro) |
| Video | PixVerse V6 | PixVerse | Text to video | `pixverse/v6/text-to-video` | text | none (additionalProperties:false) | `seed`: 0–2147483647, no default<br>`duration`: 1–15 (number), def 5<br>`resolution`: 360p\|540p\|720p\|1080p, def 720p<br>`aspect_ratio`: 16:9\|4:3\|1:1\|3:4\|9:16, def 16:9<br>`generate_audio`: bool, def true<br>`negative_prompt`: text 1–2048<br><i>duration is a number (fractions allowed); omit negative_prompt when empty</i> | req 1–5,000 | Console price list (pending owner access) | Live | [pixverse-v6/text-to-video](https://docs.higgsfield.ai/docs/models/pixverse-v6/text-to-video) |
| Video | PixVerse V6 | PixVerse | Image to video | `pixverse/v6/image-to-video` | image (start ± end) | start:image_url ×1*<br>end:end_image_url ×1 | `seed`: 0–2147483647, no default<br>`duration`: 1–15 (number), def 5<br>`resolution`: 360p\|540p\|720p\|1080p, def 720p<br>`generate_audio`: bool, def true<br>`negative_prompt`: text 1–2048<br><i>No aspect_ratio (sending one is rejected); framing from the image</i> | req 1–5,000 | Console price list (pending owner access) | Live | [pixverse-v6/image-to-video](https://docs.higgsfield.ai/docs/models/pixverse-v6/image-to-video) |
| Video | Seedance 2.0 Fast | ByteDance | Text to video | `bytedance/seedance-2.0/fast/text-to-video` | text | none | aspect_ratio: 16:9\|4:3\|1:1\|3:4\|9:16\|21:9, def 16:9 (t2v, r2v)<br>duration: 4–15, def 5<br>resolution: 480p\|720p, def 720p<br>generate_audio: bool, def true<br><i>all from template seedance-2.ts, not from docs</i> | trimmed, omitted when blank (mapSeedance) | None: not in docs or in the public console list | Template-only | template `seedance-2.ts` (prefix + mapSeedance suffix) |
| Video | Seedance 2.0 Fast | ByteDance | Image to video | `bytedance/seedance-2.0/fast/image-to-video` | image (start ± end) | start:image_url ×1<br>end:end_image_url ×1 | aspect_ratio: 16:9\|4:3\|1:1\|3:4\|9:16\|21:9, def 16:9 (t2v, r2v)<br>duration: 4–15, def 5<br>resolution: 480p\|720p, def 720p<br>generate_audio: bool, def true<br><i>all from template seedance-2.ts, not from docs</i> | trimmed, omitted when blank (mapSeedance) | None: not in docs or in the public console list | Template-only | template `seedance-2.ts` (prefix + mapSeedance suffix) |
| Video | Seedance 2.0 Fast | ByteDance | Reference to video | `bytedance/seedance-2.0/fast/reference-to-video` | reference | reference:image_urls ×9<br>video:video_urls ×3<br>audio:audio_urls ×3 (template requireAny) | aspect_ratio: 16:9\|4:3\|1:1\|3:4\|9:16\|21:9, def 16:9 (t2v, r2v)<br>duration: 4–15, def 5<br>resolution: 480p\|720p, def 720p<br>generate_audio: bool, def true<br><i>all from template seedance-2.ts, not from docs</i> | trimmed, omitted when blank (mapSeedance) | None: not in docs or in the public console list | Template-only | template `seedance-2.ts` (prefix + mapSeedance suffix) |
| Video | Seedance 2.0 Mini | ByteDance | Text to video | `bytedance/seedance-2.0/mini/text-to-video` | text | none | aspect_ratio: 16:9\|4:3\|1:1\|3:4\|9:16\|21:9, def 16:9 (t2v, r2v)<br>duration: 4–15, def 5<br>resolution: 480p\|720p, def 720p<br>generate_audio: bool, def true<br><i>all from template seedance-2.ts, not from docs</i> | trimmed, omitted when blank (mapSeedance) | None: not in docs or in the public console list | Template-only | template `seedance-2.ts` (prefix + mapSeedance suffix) |
| Video | Seedance 2.0 Mini | ByteDance | Image to video | `bytedance/seedance-2.0/mini/image-to-video` | image (start ± end) | start:image_url ×1<br>end:end_image_url ×1 | aspect_ratio: 16:9\|4:3\|1:1\|3:4\|9:16\|21:9, def 16:9 (t2v, r2v)<br>duration: 4–15, def 5<br>resolution: 480p\|720p, def 720p<br>generate_audio: bool, def true<br><i>all from template seedance-2.ts, not from docs</i> | trimmed, omitted when blank (mapSeedance) | None: not in docs or in the public console list | Template-only | template `seedance-2.ts` (prefix + mapSeedance suffix) |
| Video | Seedance 2.0 Mini | ByteDance | Reference to video | `bytedance/seedance-2.0/mini/reference-to-video` | reference | reference:image_urls ×9<br>video:video_urls ×3<br>audio:audio_urls ×3 (template requireAny) | aspect_ratio: 16:9\|4:3\|1:1\|3:4\|9:16\|21:9, def 16:9 (t2v, r2v)<br>duration: 4–15, def 5<br>resolution: 480p\|720p, def 720p<br>generate_audio: bool, def true<br><i>all from template seedance-2.ts, not from docs</i> | trimmed, omitted when blank (mapSeedance) | None: not in docs or in the public console list | Template-only | template `seedance-2.ts` (prefix + mapSeedance suffix) |
| Video | Flux 3 | Black Forest Labs | Text to video | `blackforestlabs/flux-3/text-to-video` | text | none | aspect_ratio: 16:9\|9:16\|1:1, def 16:9<br>resolution: 720p\|1080p, def 720p<br>duration: 4–10, def 5<br><i>template videoModel() defaults, not from docs</i> | not enforced by template | None: not in docs or in the public console list | Template-only | template `flux-3.ts` (literal) |
| Video | Flux 3 | Black Forest Labs | Image to video | `blackforestlabs/flux-3/image-to-video` | image (start only) | start:image_url ×1 | aspect_ratio: 16:9\|9:16\|1:1, def 16:9<br>resolution: 720p\|1080p, def 720p<br>duration: 4–10, def 5<br><i>template videoModel() defaults, not from docs</i> | not enforced by template | None: not in docs or in the public console list | Template-only | template `t2v()` string replace (derived, weakest evidence) |
| Video | Higgsfield DoP | Higgsfield | Lite (template label 'DoP') | `higgsfield-ai/dop/lite` | image (start only) | start:image_url ×1 (template does not require it; mapByPaths falls back to this path without one) | aspect_ratio: 16:9\|9:16\|1:1, def 16:9<br>resolution: 720p\|1080p, def 720p<br>duration: 4–10, def 5<br><i>template videoModel() defaults, not from docs</i> | not enforced by template | None: not in docs or in the public console list | Template-only | template `dop.ts` |

### 3.3 Audio

**No row exists, because no audio workflow is documented.** What is known:

- **Docs.** The model index lists 17 image and 67 video workflows and no audio ones. The response schema already defines audio output: a completed request can carry `audio.url` and `audios[]` (concepts/requests). Our status parser should accept that shape so an audio model can be added without a parser change.
- **Console.** The public catalog filters report audio = 0, and audio appears only as an *input type* (Seedance 2.5 reference-to-video, video-edit and video-extend, and Seedance 2.0 reference-to-video).
- **Live site.** The Audio page has three tabs: Text to Speech, Voice Change and Translate. Its model picker lists Seed Audio 1.0 (the default), ElevenLabs v4, ElevenLabs v4 Turbo, ElevenLabs v3, Qwen Audio 3.0 TTS, MiniMax Speech 2.8 HD and Seed Speech. None has a REST path (§6.2).
- **CLI.** Five audio job types (`seed_audio`, `text2speech_v2`, `inworld_text_to_speech`, `mirelo_text_to_audio`, `sonilo_music`), plus the `voice-change` and `dubbing` workflows. These are job-set types of a different API.
- **Sound we can produce today comes only from video models.** Native audio: `generate_audio` (Seedance 2.5 and 2.0, Wan 3.0 and 3.0 Prime, Cinema Studio 4.0, LTX-2.5, PixVerse V6) and `sound` (Kling 3.0 Std/Pro/4K, Kling 2.6, Kling O3 first-last-frame and image-reference). Kling Motion Control keeps the source clip's audio (`keep_original_sound`), and Genjutsu Restyle keeps the source audio.
- **Audio as an input:** Seedance 2.5 / 2.0, Cinema Studio 4.0, Wan 3.0 / 3.0 Prime and MiniMax H3 `audio_urls`; Wan 2.6 / 2.7 and Grok Imagine Video 1.5 `audio_url`.
- **Artifix plan** (`docs/decisions.md` 13.21, the owner's decision of 2026-10-25, which replaces 4.9): Audio is visible in the nav and at `/audio`, and its picker is driven by the catalog.
  - Until a verified audio model exists, the page shows an honest state: the audio library, a note that audio generation isn't available yet, and links to the video models with native sound. There is no fake model and no disabled Generate.
  - The `Surface` type, the status parser (`audio`, `audios[]`) and the audio UI pieces are built, so adding an audio model is a model-file change.
  - Phase 4 re-checks the docs and the console. The owner checks the signed-in console for account-specific audio models.

### 3.4 Training

| Surface | Family | Provider | Workflow | REST path | Input mode | Media inputs (role:field ×max) | Settings (field: values/range, default) | Prompt | Price source | Status | Docs |
|---|---|---|---|---|---|---|---|---|---|---|---|
| Training | Soul ID | Higgsfield | Create character | `v1/custom-references` (POST; schemas file endpointId is null, path from the page's Endpoint line) | training | other:training-images:input_images ×100* (min 1; items {type:"image_url", image_url}) | `name`*: text ≤100<br>`model_version`: v1\|v2\|cinema, def v1<br><i>Not a queued generation: returns {id,status,…}; poll GET v1/custom-references/{id}. 429 + Retry-After when too many trainings run</i> | none (no prompt field) | Console price list (pending owner access) · not in public snapshot | Live | [soul-id/create-character](https://docs.higgsfield.ai/docs/models/soul-id/create-character) |

### 3.5 Supporting documented endpoints (not model workflows)

These are not among the 84 workflows, but the picker needs them.

| Purpose | Call | Feeds | Source |
|---|---|---|---|
| Soul 2.0 style gallery | `GET /v1/text2image/soul-styles/v2` → items `id, name, description, preview_url` | `style_id` on `higgsfield-ai/soul/v2/standard` | soul-2/generate |
| Soul Standard style gallery | `GET /v1/text2image/soul-styles` (no `/v2`) | `style_id` on `higgsfield-ai/soul/standard` | soul-standard/generate |
| Marketing Studio presets | `GET /marketing-studio/image/presets?search=&size=&cursor=` (search 1–100 chars; size 1–100, def 50; cursor ≥0, def 0) → `{total, cursor, items[]}`, where cursor is `null` at the end and items have `id, type, name, cover_image, metadata.aspect_ratio, metadata.group_name, format_slugs` | `preset_id` on all three Marketing Studio Image workflows | marketing-studio-image/generate-and-edit (query and response documented only there) |
| Genjutsu Restyle presets | `GET /models/higgsfield/genjutsu/restyle/v1.0/presets` (no parameters, no pagination) → items `id, name, preview_url` | `preset_id*` on `higgsfield/genjutsu/restyle/v1.0` | genjutsu/restyle |
| Soul ID status | `GET /v1/custom-references/{id}` → `not_ready`, `queued`, `in_progress`, `completed`, `failed` | Characters page; `custom_reference_id` pickers | soul-id/create-character |
| Uploads (fallback) | `POST /files/generate-upload-url {content_type}`, then `PUT upload_url` | Server-side fallback for any media role when a model cannot fetch our R2 URL (R2 is the primary store, `docs/decisions.md` 3.10). Accepted types: image/jpeg, image/jpg, image/png, image/webp, image/gif, audio/wav, audio/x-wav, video/mp4 | concepts/file-uploads |
| Cost estimate | `POST /estimate/{REST path}` with the submit body → `{"usd": "<string>"}` | Per-job price (§7) | concepts/billing-and-retention |
| Usage analytics | `GET /models/usage` | Reconciliation reports (not a billing record) | enterprise/usage-and-billing |
| Request lifecycle | `GET /requests/{id}/status`, `POST /requests/{id}/cancel`, `DELETE /requests/{id}` | All queued workflows (not Soul ID) | api-reference/requests |

Not documented, so not used: `GET /v1/custom-references/list?page&page_size` (exists only in the JS SDK).

---

## 4. Per-family notes

### 4.1 Picker architecture

**Surfaces and tabs (live-site parity):**

- **Image**: one prompt bar and one picker. Each entry declares template-style `mediaModes`; attaching references switches an entry from create to edit (for example Qwen Image 3 text-to-image → edit). There is no separate Image Edit tab.
- **Video**: three tabs, as on higgsfield.ai/ai/video: **Create Video**, **Edit Video** and **Motion Control**. Seedance 2.5 adds an **Extend Video** sub-mode inside Create Video, as the live page does.
- **Audio**: hidden in v1, with no nav item and no `/audio` route, until a documented audio endpoint exists (§3.3; `docs/decisions.md` 4.9).
- **Dedicated pages**: **Ads Studio** (form-driven brief, as on /ads-studio) and **Characters** (Soul ID training). A dedicated Cinema Studio page (live /generate) and a Marketing Studio page can come later; for now both models live in the pickers.

**Picker entries**

| # | Entry (display name) | Tab | Workflows behind it (REST paths) | mediaModes and routing | Badges | Category | Icon |
|---|---|---|---|---|---|---|---|
| 1 | Soul 2.0 | Image | `higgsfield-ai/soul/v2/standard` | Text only | TOP | PORTRAIT | — (no Higgsfield logo, decisions 13.22) |
| 2 | Soul Cinema | Image | `higgsfield-ai/soul/cinema` | Text only | TOP | CINEMATIC | — (no Higgsfield logo, decisions 13.22) |
| 3 | Soul Standard | Image | `higgsfield-ai/soul/standard` | Text, plus 1 optional steering image | — | GENERAL | — (no Higgsfield logo, decisions 13.22) |
| 4 | Marketing Studio Image | Image | `marketing-studio/image/flare` (default), `marketing-studio/image/sunburst`, `marketing-studio/image` | Version select picks the path. Modes: Text/References (0–16) and Preset (enhance_prompt, 1–2 images) | 4K | MARKETING | — (no Higgsfield logo, decisions 13.22) |
| 5 | Grok Image 2.0 | Image | `xai/grok-imagine-image-2.0` | Text; References 1–10 = edit (same path) | — | GENERAL | grok.svg |
| 6 | Ideogram 4.0 | Image | `ideogram/v4.0` | Text; Remix with exactly 1 image (same path) | — | DESIGN | ideogram.svg |
| 7 | Qwen Image 3 | Image | `alibaba/qwen-image-3/text-to-image`, `alibaba/qwen-image-3/edit` | No refs → text-to-image; 1–3 refs → edit | — | GENERAL | qwen.svg |
| 8 | Recraft V4.1 | Image | `recraft/v4.1/text-to-image` (1K), `recraft/v4.1/pro/text-to-image` (2K) | Text only; the Resolution select picks the path | — | DESIGN | recraft.svg |
| 9 | Recraft V4.1 Utility | Image | `recraft/v4.1/utility/text-to-image` (1K), `recraft/v4.1/utility/pro/text-to-image` (2K) | Text only; the Resolution select picks the path | — | DESIGN | recraft.svg |
| 10 | Z-Image Turbo | Image | `z-image/turbo` | Text only | FAST | FAST | z-image.svg |
| 11 | Seedance 2.5 | Create Video | `bytedance/seedance-2.5/{text-to-video,image-to-video,reference-to-video,video-extend}` | Text/Frames (frames → i2v), References, Extend Video sub-mode | NEW, TOP, AUDIO | GENERAL | seedance.svg |
| 12 | Seedance 2.0 | Create Video | `bytedance/seedance-2.0/{text-to-video,image-to-video,reference-to-video}` | Text/Frames, References | 4K, AUDIO | CINEMATIC | seedance.svg |
| 13 | Kling 3.0 | Create Video | `kling-video/v3.0/{std,pro,4k}/{text-to-video,image-to-video}` | Tier select (Standard/Pro/4K) picks the segment; a start frame → image-to-video | TOP, AUDIO, 4K | GENERAL | kling.svg |
| 14 | Kling 3.0 Turbo | Create Video | `kling-video/v3.0-turbo/{text-to-video,image-to-video}` | A start frame → image-to-video | FAST | FAST | kling.svg |
| 15 | Kling 2.6 | Create Video | `kling-video/v2.6/pro/{text-to-video,image-to-video}` | A start frame → image-to-video | AUDIO | CINEMATIC | kling.svg |
| 16 | Kling 2.5 Turbo | Create Video | `kling-video/v2.5-turbo/pro/{text-to-video,image-to-video}`, `kling-video/v2.5-turbo/standard/image-to-video` | Tier select; Standard needs a start frame | FAST | FAST | kling.svg |
| 17 | Kling O3 | Create Video | `kling-video/o3/{first-last-frame,image-reference,video-reference}` | Frames → first-last-frame; reference clip → video-reference; images or prompt only → image-reference | 4K, AUDIO | CINEMATIC | kling.svg |
| 18 | Kling Omni | Create Video | `kling-video/omni/{first-last-frame,image-reference,video-reference}` | Same routing as Kling O3 | — | EDIT | kling.svg |
| 19 | Wan 3.0 | Create Video | `alibaba/wan-3.0/{text-to-video,image-to-video,reference-to-video}` | Text, Frames, References (r2v only when ≥1 reference) | AUDIO | GENERAL | wan.svg |
| 20 | Wan 3.0 Prime | Create Video | `alibaba/wan-3.0-prime/{text-to-video,image-to-video,reference-to-video}` | Same as Wan 3.0 | AUDIO | GENERAL | wan.svg |
| 21 | Wan 2.7 | Create Video | `wan/v2.7/{text-to-video,image-to-video,reference-to-video}` | Text (+audio), Frames (+audio), References | — | GENERAL | wan.svg |
| 22 | Wan 2.6 | Create Video | `wan/v2.6/{text-to-video,image-to-video,reference-to-video}` | Text (+audio), Start frame (+audio), Video references | — | GENERAL | wan.svg |
| 23 | HappyHorse 1.1 | Create Video | `alibaba/happy-horse/v1.1/{text-to-video,image-to-video,reference-to-video}` | Text, Start frame, Image references | — | GENERAL | happy-horse.svg |
| 24 | Happy Horse 1.0 | Create Video | `alibaba/happy-horse/{text-to-video,image-to-video,reference-to-video}` | Same as 1.1 | — | GENERAL | happy-horse.svg |
| 25 | Cinema Studio 4.0 | Create Video | `higgsfield/cinema-studio/4.0` | Text, References (same path) | AUDIO | CINEMATIC | — (no Higgsfield logo, decisions 13.22) |
| 26 | Grok Imagine Video 1.5 | Create Video | `xai/grok-imagine-video/v1.5/reference-to-video` | Text, First frame, References: mutually exclusive, same path | — | GENERAL | grok.svg |
| 27 | MiniMax H3 | Create Video | `minimax/h3/{text-to-video,image-to-video,reference-to-video}` | Text/Frames, References | — | GENERAL | minimax.svg |
| 28 | Hailuo 2.3 | Create Video | `minimax/hailuo-2.3/standard/{text-to-video,image-to-video}` | A start frame → image-to-video | — | GENERAL | minimax.svg |
| 29 | LTX-2.5 Fast | Create Video | `lightricks/ltx-2.5/text-to-video/fast`, `lightricks/ltx-2.5/image-to-video/fast` | A start frame (± end) → image-to-video | FAST, 4K, AUDIO | GENERAL | ltx.svg |
| 30 | LTX-2.5 Pro | Create Video | `lightricks/ltx-2.5/text-to-video/pro`, `lightricks/ltx-2.5/image-to-video/pro` | A start frame (± end) → image-to-video | AUDIO | GENERAL | ltx.svg |
| 31 | PixVerse V6 | Create Video | `pixverse/v6/{text-to-video,image-to-video}` | A start frame (± end) → image-to-video | AUDIO | GENERAL | pixverse.svg |
| 32 | Seedance 2.5 Edit | Edit Video | `bytedance/seedance-2.5/video-edit` | Source video + references | NEW, TOP, AUDIO | EDIT | seedance.svg |
| 33 | Kling O3 Edit | Edit Video | `kling-video/o3/video-edit` | Source video + up to 4 images | 4K | EDIT | kling.svg |
| 34 | Kling Omni Edit | Edit Video | `kling-video/omni/video-edit` | Source video + up to 4 images | — | EDIT | kling.svg |
| 35 | Genjutsu | Edit Video + Motion Control | `higgsfield/genjutsu/object-swap/v1.0`, `higgsfield/genjutsu/restyle/v1.0` (Edit); `higgsfield/genjutsu/motion-transfer/v1.0` (Motion Control) | Mode chips: Object swap, Restyle, Motion transfer | NEW | EDIT (MOTION in Motion Control) | — (no Higgsfield logo, decisions 13.22) |
| 36 | Kling 3.0 Motion Control | Motion Control | `kling-video/v3/motion-control/{std,pro}` | Tier select; character image + motion clip | — | MOTION | kling.svg |
| 37 | Kling 2.6 Motion Control | Motion Control | `kling-video/motion-control/{std,pro}` | Tier select; character image + motion clip | — | MOTION | kling.svg |
| P1 | Ads Studio (page) | /ads-studio | `higgsfield/ads-studio/v1.0` | Brief form, 0–10 product images, count 1–8 | — | MARKETING | — (no Higgsfield logo, decisions 13.22) |
| P2 | Characters (page) | /characters | `v1/custom-references` | Training upload (1–100 images) | — | CHARACTER | — (no Higgsfield logo, decisions 13.22) |

Order: Image follows the template's order (Soul first) with new entries slotted by family. Video starts with Seedance 2.5, the live default (preselected under GENERAL), then the remaining entries in the order above. All icon files exist in `app-templates/public/model-icons/`.

**Rules that apply to every entry:**

1. **Settings belong to the active workflow, not the family.** When the mode or tier changes, values are clamped or reset to that workflow's default, and a field the workflow lacks is never sent (for example `aspect_ratio` on most image-to-video endpoints).
2. **Optional fields with no default** are omitted until the user picks a value. Enums get a first option, Auto or None, that omits the field: Cinema Studio's nine creative enums, LTX `camera_movement`, the Kling O3 aspect ratio and Kling 2.6 image-to-video aspect. Ideogram `image_weight` (a range) is sent only once the user sets it.
3. **Seeds** are a number input with a randomize button under Advanced. An empty seed is omitted and never sent as `null`, because Soul 2.0 and Soul Cinema reject null. On Wan 3.0 / 3.0 Prime, 0 is treated as random and omitted (the docs say 0 is not forwarded). For Wan 2.6, −1 is never offered (its meaning is undocumented).
4. **Single-value enums are hidden** and sent at their documented value: Recraft `resolution`, Qwen edit `prompt_extend_mode`, MiniMax H3 `resolution: "2K"`.
5. **Integer enums are sent as JSON numbers** (Soul `batch_size` 1|4, Kling and Hailuo `duration`, LTX `duration` and `fps`).
6. **String toggles stay strings.** `sound` on|off, `keep_original_sound` yes|no: the UI draws a Switch, and the mapper sends the documented string, never a boolean.
7. **The prompt requirement is per workflow,** enforced in the UI and on the server (the template's `canGenerate` lets a media-only request through). Documented length limits get a counter and a hard stop (Z-Image 800, Ideogram 2–2,048, Kling 2,500 / 3,072, Marketing Studio 5,000, LTX 2–5,000, PixVerse 5,000, H3 7,000 used, Ads Studio 8,000, Recraft 10,000, Genjutsu 10,000). Optional prompts are omitted when blank, because several schemas set `minLength 1`.
8. **Frames:** an end frame without a start frame is a validation error everywhere. Frames and reference arrays are never mixed in one request. The end-frame field name depends on the family: `last_image_url` (Kling 3.0), `last_frame_url` (Kling O3 / Omni), `end_image_url` (Seedance, Wan 2.7 / 3.0 / 3.0 Prime, MiniMax H3, LTX-2.5, PixVerse V6).
9. **Empty arrays are omitted.** Many arrays have `minItems 1` (Seedance, MiniMax H3, Kling 3.0 Standard `multi_prompt`).
10. **Kling `elements` are hidden in v1.** The element IDs must belong to the account that owns our key, and no documented endpoint creates or lists them.
11. **Uploads** (`docs/decisions.md` 3.10): every user upload goes to R2, and models receive HTTPS URLs to R2 objects we issued. Higgsfield's presigned upload is only a server-side fallback when a model cannot fetch from R2, and it accepts only jpeg/jpg/png/webp/gif, wav and mp4. Inputs it cannot carry (Wan 3.0 MP3 audio and document references) stay R2-only. Other types are converted or rejected before upload.
12. **Outputs:** image workflows return `images[]`; we store every item, not only `images[0]` (batch sizes of 4 and Ads Studio batches of up to 8). Video workflows return `video.url`. Seedance 2.5 text-to-video can return `.mov` (`output_format: mov`), so R2 keeps `video/quicktime`.
13. **Badges** are set only where a source supports them (live tag, documented 4K field, documented native audio default). The category values are ours.

### 4.2 Image families

#### Soul 2.0 (`soul-2`) · 1 workflow · Live

- **Picker entry:** "Soul 2.0", first in the Image picker. Text only; the REST endpoint has no image input.
- **Metadata:**
  - Description: A photoreal model for styled people shots, lookbooks and social content, with a gallery of curated looks. (No Higgsfield name in user-visible copy, brief §1d.)
  - Best for: magazine-style portraits, UGC and lifestyle shots, keeping a trained Soul ID character consistent, and curated style presets.
  - Badges: **TOP**. The template orders it first (order 0), the skill names it the default for character work, the live home page has a Soul 2.0 section, and it is first under Featured models on the live picker.
  - Category: PORTRAIT. Icon: none (no Higgsfield logo, decisions 13.22).
- **Rules:**
  - `style_id` is a style gallery fed by `GET /v1/text2image/soul-styles/v2`. Its default is `3db34ab5-3439-4317-9e03-08dc30852e69`.
  - `style_strength` is in the schema but the docs say it currently has no effect, so it is hidden.
  - `custom_reference_id` is the Soul ID character picker. It lists completed references with `model_version: v2` owned by the current Artifix user (ownership is tracked in MongoDB; Higgsfield scopes every reference to our single account).
  - `custom_reference_strength` is shown only when a character is set. Its range is (0, 1]: the schema accepts 0 but the runtime fails with it.
  - `seed` 1–1,000,000; omit for random. An explicit `null` is invalid.
  - `batch_size` 1 or 4 (number). The live site shows it as a 1/4 toggle.
  - Short prompts in the general style may be enhanced even with `enhance_prompt: false`.
  - The live page and the CLI label resolution as 1.5K / 2K; REST takes `720p` / `1080p`. We show the REST values (open question §8).
- **Template:** `soul.ts` `soul-2` matches the path, aspect, resolution, batch and enhance settings. Add `style_id`, `custom_reference_*` and `seed`, and rename "Soul 2" to "Soul 2.0".

#### Soul Cinema (`soul-cinema`) · 1 workflow · Live

- **Picker entry:** "Soul Cinema", text only.
- **Metadata:**
  - Description: Soul tuned for film-still mood and cinematic lighting.
  - Best for: cinematic stills, concept frames and moody storytelling scenes, optionally starring a trained Soul ID character.
  - Badges: **TOP**. The live /image hero promotes Soul Cinema, it is second under Featured models, and the skill routes cinematic stills to it.
  - Category: CINEMATIC. Icon: none (no Higgsfield logo, decisions 13.22).
- **Rules:**
  - The style is fixed. Never send `style_id`: it is ignored rather than rejected, because the schema does not set `additionalProperties`.
  - A character (`custom_reference_id`, `model_version: cinema`) turns prompt enhancement on even when `enhance_prompt` is false. The UI shows enhancement as on and locked.
  - Seed works as on Soul 2.0 (no null). There is no style list endpoint.
  - The docs warn the model may be missing from model discovery but still works for authorized requests. It is also absent from the public console price list, so confirm access first (§8).
- **Template:** `soul.ts` `soul-cinema` matches. Add `custom_reference_*` and `seed`.

#### Soul Standard (`soul-standard`) · 1 workflow · Live

- **Picker entry:** "Soul Standard". The docs call it "SOUL"; the live picker calls it "Higgsfield Soul" (/ai/image?model=soul). Text, plus one optional steering image (`image_reference_url`, a single URL string or null, which guides prompt enhancement only).
- **Metadata:**
  - Description: First-generation Soul with a browsable style library and a dial for how strongly the style applies.
  - Best for: style-preset-driven images where you want to dial style intensity, optional single-image steering, and Soul ID v1 characters.
  - Badges: none. Category: GENERAL. Icon: none (no Higgsfield logo, decisions 13.22).
- **Rules:**
  - The default aspect ratio is **4:3** (Soul 2.0 and Cinema default to 1:1).
  - `style_id` comes from `GET /v1/text2image/soul-styles`, with default `464ea177-8d40-4940-8d9d-b438bab269c7`. `style_strength` 0–1 does take effect here.
  - `seed`, `custom_reference_id` and `image_reference_url` accept null.
  - `custom_reference_strength: 0` means the style's default character strength; it does not disable the reference.
  - Characters must have `model_version: v1`.
  - `openapi.json` describes this path differently (`num_images` 1–4, resolution 2K|4K, extra ratios). We follow the docs page.
- **Template:** no entry. Do not reuse `soulSettings` as-is, because its aspect default is wrong for this model.

#### Marketing Studio Image (`marketing-studio-image`) · 3 workflows · Live

- **Picker entry:** "Marketing Studio Image", with a **Version** select: 2.5 Flare → `marketing-studio/image/flare` (default, our judgement: widest quality range, and the renderer the Ads Studio docs name), 2.5 Sunburst → `marketing-studio/image/sunburst`, 2.0 Alpha → `marketing-studio/image`. Two modes:
  - **Text / References**: 0–16 images, no refs = text-to-image.
  - **Preset**: `enhance_prompt: true`. A preset browser plus 1–2 images, product first and an optional person or model second.
- **Metadata:**
  - Description: Makes and edits branded product visuals, with a preset mode that stages your product from one or two photos.
  - Best for: branded product and ad imagery, edits that draw on up to 16 references, preset-driven product-plus-model shots, and 4K final renders.
  - Badges: **4K** (every version accepts `resolution: 4k`). Category: MARKETING. Icon: none (no Higgsfield logo, decisions 13.22).
- **Rules:**
  - Schema `allOf`: when `enhance_prompt` is present and true, `preset_id` and `image_urls` (1–2) are required. On 2.0 Alpha, `quality` must also be `high`, so the UI locks it. Otherwise `image_urls` takes 0–16.
  - Quality is low|medium|high on 2.0 Alpha and low|medium|high|xhigh|max on Flare and Sunburst, default high.
  - With `aspect_ratio: auto`, an enhanced request uses the preset's ratio, and an unenhanced one is currently square.
  - The preset browser uses the presets lookup in §3.5. Results paginate by cursor until `cursor` is null.
  - References must be JPEG, PNG or WebP (no GIF).
  - `moderation` auto|low has no documented description, so it sits under Advanced at its default, auto.
  - Flare and Sunburst have identical schemas. The docs do not describe how their output differs.
- **Template:** no entry. No preset lookup and no conditional rules exist in the template.
- **Other sources:**
  - The CLI's `marketing_studio_image` differs: 0–14 refs, 1:1 and 1k defaults, avatar and product retrieval. None of that exists in REST.
  - The names "2.5 Flare" and "2.5 Sunburst" match the live picker's "GPT Image 2.5 Flare / Sunburst" and the CLI `gpt_image_2_5` variants, but the docs never state a relationship. We do not label this model "GPT Image".

#### Ads Studio (`ads-studio`) · 1 workflow · Live · Image picker entry (decisions 13.9)

- **Entry:** not in the generic picker. It gets its own **Ads Studio** page (live nav app /ads-studio). The form has:
  - a brief (the `prompt`, 1–8,000 chars, must contain non-whitespace)
  - niche (≤1,000)
  - target audience (≤2,000)
  - copy language (single-line free text, ≤80, not an enum)
  - aspect ratio (14 values, no `auto`)
  - a count stepper 1–8 (`batch_size`)
  - up to 10 product images
- **Metadata:**
  - Description: Writes and renders up to eight different ad concepts from a single product brief.
  - Best for: exploring several ad angles at once for social or display placements, guided by audience, niche, copy language and optional product photos.
  - Badges: none (no live tag, fixed 2K output, no speed claim). Category: MARKETING. Icon: none (no Higgsfield logo, decisions 13.22).
- **Rules:**
  - `additionalProperties: false`: only the seven documented fields (`prompt`, `niche`, `language`, `batch_size`, `image_urls`, `aspect_ratio`, `target_audience`).
  - Image URLs must be directly downloadable `http(s)` URLs that need no cookies or auth headers, and signed URLs must stay valid while the job runs.
  - One request handle covers the whole batch. The result is `images[]` of `{index, url}` (PNG) plus `errors[]` for failed slots, so we store each slot by index and surface the failed ones.
  - It renders with GPT Image 2.5 Flare at a fixed 2K / high; quality, resolution and renderer are not inputs.
  - Send a unique `Idempotency-Key` per generation. Stop polling on completed, failed, nsfw or canceled.
  - Price: the docs give ≈$0.084 per image as an illustrative estimate (§7.1).
- **Template:** no entry. The template's `mapStatus` keeps image URLs but drops `index` and ignores `errors[]`; our parser must keep both.

#### Grok Image 2.0 (`grok-image-2`) · 1 workflow · Live

- **Picker entry:** "Grok Image 2.0". Search aliases: "Grok Imagine 2.0", which is the schema title, the template label and the live label. Modes: Text, and References 1–10 (edit), on the same path.
- **Metadata:**
  - Description: xAI image model for punchy, stylized generations and multi-image edits.
  - Best for: bold, high-contrast or anime-leaning looks, and edits that combine up to ten reference images.
  - Badges: none (max 2K; the live tag is PREMIUM, which we do not use). Category: GENERAL. Icon: `grok.svg`.
- **Rules:** `quality` low|medium (default medium), resolution 1k|2k, 10 aspect ratios (default auto). One image per request. The prompt is required even when references are attached.
- **Template:** `grok-imagine-2` has the right path. Fix:
  - reference cap 8 → 10
  - aspect list and default (add 1:2, 2:1, 3:2, 2:3; default auto)
  - drop 4k
  - add `quality`
  - set `requirePrompt`

#### Ideogram 4.0 (`ideogram-4`) · 1 workflow · Live

- **Picker entry:** "Ideogram 4.0". Modes: Text, and Remix with exactly one image, sent as `image_url` (a string, not an array).
- **Metadata:**
  - Description: Ideogram generator with a speed-versus-quality dial and an optional one-image remix.
  - Best for: posters, banners and unusual canvas shapes (23 ratios, from 23:9 to 9:23), and remixing one image with adjustable preservation. Use TURBO for drafts and QUALITY for finals.
  - Badges: none. Category: DESIGN. Icon: `ideogram.svg`.
- **Rules:**
  - Full aspect list (default 1:1, no `auto`): 1:1, 1:2, 2:1, 2:3, 3:2, 4:5, 5:4, 9:16, 16:9, 5:8, 8:5, 3:4, 4:3, 9:22, 22:9, 9:23, 23:9, 3:8, 8:3, 5:12, 12:5, 1:3, 3:1.
  - `rendering_speed` TURBO|DEFAULT|QUALITY is case-sensitive.
  - `image_weight` 1–100 (no default) is shown only with an attached image and sent only once the user sets it.
  - Prompt 2–2,048 chars.
  - `additionalProperties: false`, so we never send `resolution` or `image_urls`.
- **Template:** `ideogram-4` sends `resolution` on every request and `image_urls` with references; both are rejected. Rebuild with a custom mapper.
- **Other sources:** the typography reputation is not stated in any source, so it is kept out of the copy. The live site features Ideogram 4.5 and Ideogram Vector 1.0; neither is documented (§6.2).

#### Qwen Image 3 (`qwen-image-3`) · 2 workflows · Live

- **Picker entry:** "Qwen Image 3". No references → `alibaba/qwen-image-3/text-to-image`; 1–3 references → `alibaba/qwen-image-3/edit`.
- **Metadata:**
  - Description: Alibaba's bilingual image model with reasoning-assisted prompting and edits from up to three images.
  - Best for: Chinese or English prompts, instruction-style edits on 1–3 ordered references, negative prompts, and reproducible seeds.
  - Badges: none (max 2K). Category: GENERAL. Icon: `qwen.svg`.
- **Rules:**
  - Schema `allOf`: if `enable_thinking` is sent as true, `prompt_extend` must be true. The `if` only fires when the field is present, so we always send both. Turning "Prompt extend" off also turns "Thinking" off, and disabling enhancement sends both as false.
  - `prompt_extend_mode` is direct|agent on text-to-image. On edit it can only be direct, so it is hidden there.
  - `negative_prompt` is under Advanced, omitted when empty. `seed` 0–2,147,483,647.
  - Resolution 1k|2k is a tier: 2k square is 1536×1536. Output is PNG.
  - There is no prompt maximum; about 4,500 tokens is advisory.
- **Template:** `qwen-image-3` configures only the text-to-image path and posts `image_urls` there (rejected). Fix:
  - add the edit path
  - aspect list (no auto; add 2:3, 3:2, 7:9, 9:7, 21:9)
  - drop 4k
  - add `seed`, `negative_prompt`, `prompt_extend`, `enable_thinking` and `prompt_extend_mode`
  - set `requirePrompt`

#### Recraft V4.1 family (`recraft-v4-1`, `recraft-v4-1-pro`, `recraft-v4-1-utility`, `recraft-v4-1-utility-pro`) · 4 workflows · Live

- **Picker entries:** two, as on the live picker (which has no Pro entries):
  - **Recraft V4.1**: Resolution 1K → `recraft/v4.1/text-to-image`; 2K → `recraft/v4.1/pro/text-to-image`.
  - **Recraft V4.1 Utility**: 1K → `recraft/v4.1/utility/text-to-image`; 2K → `recraft/v4.1/utility/pro/text-to-image`.

  Each endpoint's `resolution` enum has a single value, which is hidden and sent fixed. The docs say to use the other endpoint for the other tier, and the schemas are otherwise identical.
- **Metadata:**
  - Recraft V4.1:
    - Description: Recraft V4.1 for clean, palette-controlled graphic design, at 1K or 2K.
    - Best for: logos, icons, flat illustrations and brand graphics that must match exact RGB palette and background colors, in jpg, png or webp.
  - Recraft V4.1 Utility:
    - Description: Recraft V4.1's utility variant, aimed at plain, evenly lit scenes, with exact RGB color steering.
    - Best for: uncluttered compositions with soft, even illumination, such as simple product setups or clean backdrops.
  - Badges: none (max 2K). Category: DESIGN (a judgement call: the live picker pitches V4.1 as photorealistic and expressive, while the skill profiles it for graphics). Icon: `recraft.svg`.
- **Rules:**
  - `colors` is a palette picker serialized as `[{"rgb":[R,G,B]}]`, and `background_color` a single picker serialized as `{"rgb":[R,G,B]}`, each with exactly 3 integers 0–255. They are not hex strings (the CLI uses hex). No maximum color count is documented.
  - `output_format` jpg|png|webp. 14 aspect ratios.
  - Prompt 1–10,000. No image input (`additionalProperties: false`).
  - No vector or SVG endpoint exists: the CLI's `vector` / `utility_vector` model types have no REST path, so we never promise SVG output.
  - The docs never explain what "Utility" changes. The only hint is the live picker's Utility description, which we paraphrase. Verify the look in the Playground before final copy.
- **Template:** `recraft-4.1` targets only the 1K endpoint but offers 1k|2k|4k and sends `image_urls` with references (rejected). Fix:
  - roles → none
  - add `output_format`, `colors` and `background_color`
  - route 2K to Pro
  - add the two Utility endpoints
  - set `requirePrompt`
  - rename "Recraft 4.1" to "Recraft V4.1"

#### Z-Image Turbo (`z-image-turbo`) · 1 workflow · Live

- **Picker entry:** "Z-Image Turbo" (the live label is "Z-Image"). Text only.
- **Metadata:**
  - Description: Speed-first text-to-image for rapid, low-cost drafts, with an optional prompt rewrite.
  - Best for: rapid iteration, throwaway drafts and quick lifelike portraits from short prompts, with optional prompt rewriting for more polish.
  - Badges: **FAST** ("Turbo" in the name; the skill calls it the fastest model in its catalog). Category: FAST. Icon: `z-image.svg`.
- **Rules:**
  - Prompt 1–800 chars, with a counter.
  - Resolution 1k|2k, 10 aspect ratios.
  - `prompt_extend` (default false) is billed at the enhanced price tier, so the Switch shows a cost note.
  - `seed` 0–2,147,483,647.
  - The skill's "LoRA stylization" has no REST input.
- **Template:** `z-image-turbo` has the right path. Fix:
  - roles → none (refs are rejected)
  - no `auto` aspect; add 2:3, 3:2, 7:9, 9:7, 21:9
  - drop 4k
  - add `seed` and `prompt_extend`
  - enforce the 800-char limit
  - set `requirePrompt`

### 4.3 Training

#### Soul ID (`soul-id`) · 1 workflow · Live · v2 (decisions 13.9)

- **Entry:** not a picker model. A **Characters** page creates and lists characters, and completed ones feed the `custom_reference_id` picker on Soul 2.0, Soul Cinema and Soul Standard.
- **Metadata:**
  - Description: Learns one person's likeness from a photo set so the Soul models can keep them consistent.
  - Best for: keeping the same person consistent across Soul 2.0, Soul Cinema and Soul Standard generations.
  - Category: CHARACTER. Icon: none (no Higgsfield logo, decisions 13.22).
- **Call:** `POST /v1/custom-references` with `{name (required, ≤100), model_version: v1|v2|cinema (def v1), input_images: 1–100 × {"type":"image_url","image_url":"<public URL, ≤2,083 chars>"}}`. The response is a character reference `{id, name, model_version, status, thumbnail_url, created_at, in_progress_at, fail_reason}`. Poll `GET /v1/custom-references/{id}` until `completed` or `failed`.
- **Rules:**
  - This is **not** a queued generation: there is no `request_id` and no `images`. It needs its own client path, because the template's `mapQueued` throws 502 "Platform response missing request_id".
  - `model_version` is chosen by the target model. The mapping v1 → Soul Standard, v2 → Soul 2.0, cinema → Soul Cinema is inferred from the docs' "choose the matching generation family".
  - Too many concurrent trainings return 429 with `Retry-After`; the rate-limit page's example limit is 2. The rejected call is not charged. The UI shows "training queue full, retry in N s".
  - References are scoped to the API account, so with one key every user's characters live under the Artifix account. MongoDB stores ownership, and pickers filter by user.
  - Upload hint (from the skills, not the docs, which accept 1–100 images): 5–20 photos of one person (8–12 ideal), varied angles and lighting, one clear face, no sunglasses or group shots.
- **Template:** none. The template has no `/v1/custom-references` support and no `custom_reference_id` setting.

### 4.4 Video families

#### Seedance 2.5 (`seedance-2-5`) · 5 workflows · Live

- **Picker entries:**
  - "Seedance 2.5" in Create Video, the default model:
    - Text / Frames: no media → text-to-video; start (± end) → image-to-video.
    - References: images, videos, audio → reference-to-video.
    - **Extend Video** sub-mode: source clip + duration → video-extend.
  - "Seedance 2.5 Edit" in Edit Video: source clip + references → video-edit.
- **Metadata:**
  - Description: ByteDance's current flagship Seedance: 4–30 s clips with built-in sound from a prompt, a start/end frame pair, or up to 30 images, 10 videos and 10 audio clips as references, plus editing and extending existing footage.
  - Best for: the default choice for serious motion and cinematic work, with long takes up to 30 s, multimodal reference control, and editing or extending clips at up to 1080p.
  - Badges: **NEW** (live model-picker tag), **TOP** (live Video nav tag, home-page promotion, preselected under GENERAL, and the skill's default video model), **AUDIO** (`generate_audio` defaults to true on every workflow). Category: GENERAL. Icon: `seedance.svg`.
- **Rules:**
  - Frames and references are mutually exclusive. Image-to-video has `additionalProperties: false` and no reference arrays; its framing follows `image_url`, so there is no aspect field.
  - Reference-to-video needs at least one non-empty array (audio-only is allowed). Each array has `minItems 1`, so empty ones are omitted. Caps: 30 images, 10 videos, 10 audio, 50 items total. Video and audio are each normalized to a 30 s budget.
  - Edit and extend: the source `video_url` counts toward the 10-video limit, so at most 9 `video_urls`, and toward the 50-item total. Edit has no duration (length follows the processed source, at least 4 s). For extend, the docs do not say whether `duration` is added length or total length (§8).
  - Prompt: required on text-to-video, edit and extend; optional on image-to-video and reference-to-video, where we omit it when blank.
  - Resolution 480p|720p|1080p (no 4K). `bitrate_mode` standard|high (default high). `output_format` mp4|mov exists only on text-to-video.
  - `asset://` URLs are rejected; use public URLs.
  - The live UI preselects 1080p, high bitrate and duration chips 4/10/15/20/30 s. The REST default resolution is 720p; we keep the REST default (open question).
- **Template:** `seedance-2.5`, `-edit` and `-extend` have the right paths. Fix:
  - add 1080p
  - add `output_format`
  - cap edit/extend `video` refs at 9 and the total at 50
  - fold Extend into the main entry as a sub-mode

#### Seedance 2.0 (`seedance-2`) · 3 workflows · Live

- **Picker entry:** "Seedance 2.0" (Create Video). Text / Frames and References, routed as in Seedance 2.5.
- **Metadata:**
  - Description: The previous Seedance generation, kept for its native 4K tier: 4–15 s clips with built-in sound from a prompt, a start/end frame pair, or up to 9 images, 3 videos and 3 audio clips as references.
  - Best for: shots that need native 4K output, or frame-anchored and reference-guided clips up to 15 s when 2.5's 1080p ceiling is not enough.
  - Badges: **4K**, **AUDIO**. Category: CINEMATIC. Icon: `seedance.svg`.
- **Rules:**
  - Resolution 480p|720p|1080p|4k; duration 4–15.
  - Reference-to-video needs `image_urls` or `video_urls`, so **audio-only is rejected**, unlike 2.5.
  - Reference videos are trimmed to 15 s each. Reference audio is normalized to 2–15 s per file, ≤15 s total.
  - There is no `bitrate_mode`, `genre`, `mode` or `output_format` (the CLI has some of these; REST rejects them via `additionalProperties: false`).
- **Template:** `seedance-2` matches. Fix `requireAny` so audio alone is blocked. The template's Fast and Mini entries are Template-only (§6.1).

#### Kling 3.0 (`kling-3`) · 8 workflows · Live

- **Picker entries:**
  - **"Kling 3.0"** with a Tier select, Standard / Pro / 4K, which picks the `std` / `pro` / `4k` path segment. A start frame routes to `…/image-to-video`, otherwise `…/text-to-video`.
  - **"Kling 3.0 Turbo"**: `kling-video/v3.0-turbo/{text-to-video,image-to-video}`. It is a separate entry because its field set differs: a resolution field, and no sound, multi-shot, elements or end frame.
- **Metadata:**
  - Kling 3.0:
    - Description: Kling's 3.0 generator in Standard, Pro and 4K tiers. It turns text or start/end frames into 3–15 s clips with native sound and optional multi-shot storyboards.
    - Best for: low-cost storyboarded clips with synced audio, first-to-last-frame transitions, and true 4K delivery.
    - Badges: **TOP** (judgement call: the live footer lists it, and the pricing page sells "Kling 3.0 Unlimited"), **AUDIO** (`sound` default on), **4K** (dedicated 4k endpoints).
    - Category: GENERAL.
  - Kling 3.0 Turbo: the quick, simple-draft variant. Badges **FAST**, category FAST.
  - Icon: `kling.svg` for both.
- **Rules (Standard / Pro / 4K):**
  - The prompt is always required (usage notes, not the schema), ≤2,500 chars; the API truncates beyond that.
  - `sound` on|off (default on), drawn as a Switch. `cfg_scale` 0–1, step 0.01, default 0.5, under Advanced. `duration` integer 3–15.
  - `aspect_ratio` exists only on text-to-video, so it is hidden once a start frame is attached.
  - `last_image_url` is offered only with a start frame. An end-only request is blocked.
  - **Multi-shot:**
    - The `multi_shots` Switch reveals a shot editor with 1–6 rows, each a prompt (≤512) and an integer duration of 1–15 s.
    - When shots exist, the top-level duration is disabled and the summed duration is shown and priced, because generation and billing use the sum. No cap on the sum is documented, and we do not invent one.
    - `multi_prompt` is sent only with `multi_shots: true` and at least one shot, never as `[]`: Standard has `minItems 1`, while Pro and 4K have 0.
  - `elements` are hidden (rule 10).
- **Rules (Turbo):**
  - The prompt is required: 3,072 chars on text-to-video, 2,500 on image-to-video.
  - Resolution 720p|1080p. The aspect ratio exists only on text-to-video.
- **Template:** four entries (`kling-3-turbo/std/pro/4k`) on the right paths. Fix:
  - add `multi_prompt` (it sends only `multi_shots`)
  - hide the aspect pill once a start frame is attached
  - block end-only frames (currently they are silently dropped)
  - set `requirePrompt`
  - validate integer durations on the server
- **Pricing hint:** live pricing lists Kling 3.0 at 720p, 1080p and 4K. The std ≈ 720p and pro ≈ 1080p mapping is implied but not documented.

#### Kling 3.0 Motion Control (`kling-3-motion-control`) · 2 workflows · Live

- **Picker entry:** "Kling 3.0 Motion Control" in the Motion Control tab only. A Tier select, Standard / Pro, maps to `kling-video/v3/motion-control/{std,pro}`.
- **Metadata:**
  - Description: Puts the character from one still image into the movement of a 3–30 s reference clip, in Standard or Pro quality.
  - Best for: recasting dances, gestures and performances onto your own character, optionally keeping the clip's original audio.
  - Badges: none. Category: MOTION. Icon: `kling.svg`.
- **Rules:**
  - Two required slots: **Character** (role `start`, `image_url`) and **Motion clip** (role `source`, `video_url`). Both are `requiredRoles`.
  - Client checks before upload:
    - image ≤10 MB, sides 300–65,536 px (a ratio outside 0.4–2.5 is adjusted server-side)
    - clip 3–30 s, read from file metadata, mp4 for upload (clips over 100 MB are compressed by Higgsfield)
  - `keep_original_sound` yes|no (default yes), drawn as a Switch. `character_orientation` image|video (default video).
  - The prompt is optional. **Never send `duration`**: the output length follows the clip, and so does the cost.
- **Template:** `kling-3-motion-std/pro` have the right paths but no `requiredRoles`, so missing media still submits. The template's role `video` becomes our `source`. The entries move to the Motion Control tab.

#### Kling 2.6 (`kling-2-6`) · 2 workflows · Live

- **Picker entry:** "Kling 2.6" (Pro tier only). A start frame routes to `kling-video/v2.6/pro/image-to-video`, otherwise text-to-video.
- **Metadata:**
  - Description: Kling's previous Pro-tier generator: animates a single still or works from a prompt alone, giving 5 s or 10 s clips with native audio that can be switched off.
  - Best for: realistic, physics-heavy movement with audio baked in, when you want the established Kling 2.6 look.
  - Badges: **AUDIO** (`sound` default on; live pricing prices with and without sound separately). Category: CINEMATIC. Icon: `kling.svg`.
- **Rules:**
  - `duration` 5|10, a Select sent as a number. `sound` on|off. `cfg_scale` 0–1.
  - Aspect: 16:9 by default on text-to-video. On image-to-video it is optional with **no default**, so the Select offers Auto, which omits the field.
  - The prompt is required on both endpoints. There is no end frame.
- **Template:** `kling-2.6` has the right paths. Fix:
  - stop sending `resolution` (undocumented)
  - duration range 4–10 → enum 5|10
  - add `sound` and `cfg_scale`
  - set `requirePrompt`

#### Kling 2.6 Motion Control (`kling-2-6-motion-control`) · 2 workflows · Live

- **Picker entry:** "Kling 2.6 Motion Control" in the Motion Control tab, with a Tier select mapping to `kling-video/motion-control/{std,pro}`. Note that this path has no version segment.
- **Metadata:**
  - Description: Previous-generation Kling motion transfer that drives a character image with the moves from a 3–30 s reference video.
  - Best for: lower-cost motion recasting when Kling 3.0 Motion Control quality is not needed.
  - Badges: none. Category: MOTION. Icon: `kling.svg`.
- **Rules:** identical to Kling 3.0 Motion Control (same fields and limits; never send duration).
- **Template:** no entry. Reuse the Kling 3.0 motion mapper with these paths, plus `requiredRoles`.

#### Kling 2.5 Turbo (`kling-2-5-turbo`) · 3 workflows · Live

- **Picker entry:** "Kling 2.5 Turbo" (the live picker says "Kling 2.5"), with a Tier select, Standard / Pro:
  - No start image → `kling-video/v2.5-turbo/pro/text-to-video`. The Standard option is disabled, with a hint that Standard needs an image.
  - A start image → `kling-video/v2.5-turbo/{standard,pro}/image-to-video`. The path spells `standard`; Kling 3.0 uses `std`.
- **Metadata:**
  - Description: Low-cost Kling Turbo release for quick 5 or 10 s clips from text (Pro) or a start image (Standard or Pro), with negative prompt and CFG control but no sound option.
  - Best for: budget drafts and simple image animation when audio and aspect control do not matter.
  - Badges: **FAST** (the Turbo line, and the cheapest Kling text/image-to-video on the live pricing page; latency is not documented). Category: FAST. Icon: `kling.svg`.
- **Rules:**
  - `duration` 5|10. `cfg_scale` 0–1.
  - `negative_prompt` (default `""`) is under Advanced and omitted when empty.
  - There is no `sound` and no `aspect_ratio`. The prompt is required.
  - These three paths are the only Kling paths in `openapi.json`, and they match.
- **Template:** `kling-2.5` configures only Standard image-to-video, with no `requiredRoles`, so a text-only request posts there without `image_url`. Fix:
  - add both Pro paths
  - stop sending `aspect_ratio` and `resolution`
  - duration → 5|10
  - add `cfg_scale` and `negative_prompt`
  - set `requirePrompt`

#### Kling O3 (`kling-o3`) · 4 workflows · Live

- **Picker entries:**
  - "Kling O3" in Create Video. Routing:
    - start (± end) → `kling-video/o3/first-last-frame`
    - end only → blocked, because `first_frame_url` is required
    - one reference clip → `kling-video/o3/video-reference`
    - image references, or a prompt alone → `kling-video/o3/image-reference`. A prompt alone is schema-valid there because `image_urls` is optional, but live behaviour is unverified (§8).

    Mixing frames with references is blocked.
  - "Kling O3 Edit" in Edit Video: `kling-video/o3/video-edit`.
  - Search aliases: "Kling 3.0 Omni" and "Kling Omni 3" (live names).
- **Metadata:**
  - Description: Kling's O3 (3.0 Omni) model for directed video: animate from a start frame toward an optional end frame, compose a clip around reference images, follow a reference video, or rework existing footage, with optional native sound, 1–6 shot sequencing and a 4K tier.
  - Best for: multi-shot sequences of 1–6 planned shots, start-to-end-frame transitions with sound, 4K output, and text-guided rework of 3–15.5 s clips.
  - Badges: **4K** (`mode: 4k` on first-last-frame, image-reference and video-edit), **AUDIO** (`sound` on first-last-frame and image-reference). Category: CINEMATIC. Icon: `kling.svg`.
- **Rules:**
  - `mode` is labelled Quality: std|pro|4k on first-last-frame, image-reference and video-edit; std|pro on video-reference. The default is pro everywhere **except image-reference, where it is std**, so we always send `mode`.
  - `sound` on|off (default **off**), only on first-last-frame and image-reference.
  - `duration`: 3–15 on first-last-frame and image-reference; 3–10 on video-reference; none on video-edit.
  - `aspect_ratio` 16:9|9:16|1:1 has **no default** on any O3 workflow, so the Select offers Auto, which omits it.
  - **Multi-shot** (first-last-frame and image-reference only):
    - The schema `if multi_shots then required multi_prompt`; the usage notes still require a non-empty top-level prompt.
    - Shots are 1–6 × {prompt ≤512, duration}. We enforce 1–15 s, even though the image-reference schema allows 0, because the usage notes reject 0-second shots.
    - The sum drives generation and billing, and no cap on it is documented.
    - `shot_type` customize|intelligent (image-reference only) sits inside the multi-shot panel. With intelligent, shots are still required.
  - Image-reference also lists `first_frame_url` / `last_frame_url` in its schema (titled "Kling Omni Playground"). They are undocumented in the notes, so we do not expose them.
  - Video-edit: the source is `video_urls: [one]`, 3–15.5 s, ≤200 MB, plus `image_urls` ≤4. There is no duration, aspect or sound. Video-reference takes `video_urls: [one]` plus `image_urls` ≤4.
  - `elements` are hidden.
- **Template:** `kling-o3` covers only first-last-frame. Fix:
  - stop sending `resolution`
  - duration range 4–10 → 3–15
  - aspect default: none (it is 16:9)
  - add `mode`, `sound` and multi-shot
  - add `requiredRoles` for the first frame
  - set `requirePrompt`
  - add the other three workflows

#### Kling Omni (`kling-omni`) · 4 workflows · Live

- **Picker entries:** "Kling Omni" in Create Video (first-last-frame, image-reference and video-reference, routed exactly like Kling O3) and "Kling Omni Edit" in Edit Video (`kling-video/omni/video-edit`). Search aliases: "Kling O1", "Kling O1 (Omni)" and "Kling Omni 1".
- **Metadata:**
  - Description: Kling's earlier Omni (O1) model for short, reference-guided clips: animate from a start frame toward an optional end frame, steer with reference images or a reference video, or rework an existing 3–10 s video from a prompt.
  - Best for: 3–10 s clips anchored to reference images or a reference video, simple start-to-end-frame transitions, and quick prompt-driven rework of 3–10 s clips.
  - Badges: none (no audio, no 4K, no multi-shot). Category: EDIT. Its strength is reference and edit control, although three of the four workflows create new video. Icon: `kling.svg`.
- **Rules:**
  - `mode` std|pro (default pro); there is no 4k.
  - Duration: on first-last-frame an **integer enum 5|10** (a Select); on image-reference and video-reference a 3–10 slider; none on video-edit.
  - `aspect_ratio` defaults to 16:9 on first-last-frame, image-reference and video-reference.
  - Video-edit source: 3–10 s, ≤200 MB.
  - The video-reference schema is malformed: a stray `mode` object is nested inside `duration`. We ignore it and use the top-level `mode`.
  - There are no `sound` or multi-shot fields. `elements` are hidden.
- **Template:** `kling-o1` ("Kling O1 (Omni)") covers only first-last-frame. Fix:
  - duration range 4–10 → enum 5|10
  - stop sending `resolution`
  - add `mode`
  - add `requiredRoles`
  - set `requirePrompt`
  - add the other three workflows

#### Wan 3.0 (`wan-3`) and Wan 3.0 Prime (`wan-3-prime`) · 3 + 3 workflows · Live

- **Picker entries:** "Wan 3.0" and "Wan 3.0 Prime", each with three modes:
  - Text → `…/text-to-video`
  - Frames: start (± end via `end_image_url`) → `…/image-to-video`
  - References: up to 10 images, 5 clips, 5 audio files, and **one** document *or* one web link → `…/reference-to-video`. We route here only when at least one reference is attached, even though the schema allows none.
- **Metadata:**
  - Wan 3.0:
    - Description: Wan 3.0 makes 2–30 s clips with built-in sound and an optional reasoning mode. It accepts the widest reference mix in the line: images, clips, audio, a document or a web page.
    - Best for: longer shots with native audio, first/last-frame transitions, and scenes planned from mixed references or a written brief.
  - Wan 3.0 Prime:
    - Description: The premium tier of Wan 3.0 with identical controls: prompt, first/last frames, or mixed image, clip, audio and document references, native sound, and clips up to 30 s.
    - Best for: final renders on the higher Wan 3.0 tier.
    - Note (not picker copy): the docs do not describe how its output differs. The public console snapshot (§7.3) prices it at about 1.4× Wan 3.0 at every resolution (for example 1080p 0.112 vs 0.08 USD/s).
  - Badges: **AUDIO** (`generate_audio` default true) for both. No NEW: the live nav shows no badge on either. Category: GENERAL. Icon: `wan.svg`.
- **Rules (identical schemas for both):**
  - duration 2–30. Resolution 480p|720p|1080p, default **1080p**. Aspect ratio 16:9|4:3|1:1|3:4|9:16|adaptive, default adaptive; what "adaptive" means is undocumented.
  - `generate_audio` (label "Sound") and `enable_thinking` (label "Deep Thinking", default false).
  - `file_url` and `link_url` are mutually exclusive (if both are sent, `file_url` wins), and either one forces `enable_thinking` on, so the UI shows it locked on.
  - Clips are 1–30 s each and ≤30 s total. Audio is WAV or MP3, ≤30 s total.
  - MP3 files and documents (docx/xlsx/pptx/pdf/md) cannot go through Higgsfield's presigned upload, so they go to R2 public URLs.
  - Seed: 0 is not forwarded, so we omit it.
  - The prompt is required on all three workflows.
- **Template:** `wan-3` and `wan-3-prime` cover text-to-video and image-to-video on the right paths. Fix:
  - add reference-to-video
  - add an end role that sends `end_image_url` (the generic mapper would send `last_image_url`)
  - aspect, resolution and duration lists and defaults
  - add `generate_audio`, so users can actually turn sound off (the template never sends it, so it is always on)
  - add `enable_thinking` and `seed`
  - set `requirePrompt`

#### Wan 2.7 (`wan-2-7`) · 3 workflows · Live

- **Picker entry:** "Wan 2.7". Modes:
  - Text, plus an optional driving-audio file (`audio_url`)
  - Frames: start (± end via `end_image_url`), plus optional driving audio
  - References: images and/or clips, ≤5 combined → `wan/v2.7/reference-to-video`
- **Metadata:**
  - Description: Wan 2.7 adds first/last-frame control, audio-driven clips and mixed image-plus-video references (up to five) for videos of 2–15 s.
  - Best for: matching motion to a supplied voice or music track, bridging two keyframes, and keeping a subject consistent from a few references.
  - Badges: none (audio is an input, not generated). Category: GENERAL. Icon: `wan.svg`.
- **Rules:**
  - Duration: 2–15 on text and image-to-video, 2–10 on reference.
  - Aspect: text-to-video has 5 values; image-to-video has none; reference has 16:9|9:16 only.
  - Resolution 720p|1080p. `prompt_extend`, `negative_prompt` and `seed` (1–2,147,483,646) are available.
  - Reference needs at least one non-empty array, with images + clips ≤5 (enforced at submit time, not in the schema).
  - The prompt is required on text and reference, and optional on image-to-video, where we omit it when blank.
  - The text and image schemas carry a copy-pasted "Wan 2.6 Playground" title (cosmetic).
- **Template:** `wan-2.7` covers text-to-video and image-to-video. Fix:
  - add reference-to-video
  - add an end role (`end_image_url`) and an audio role
  - aspect values (add 4:3, 3:4; send none on image-to-video)
  - duration 2–15
  - add `seed`, `prompt_extend` and `negative_prompt`

#### Wan 2.6 (`wan-2-6`) · 3 workflows · Live

- **Picker entry:** "Wan 2.6". Modes:
  - Text, plus an optional audio reference (`audio_url`)
  - Start frame, plus optional audio. There is no end frame, and the image is downscaled to a 1,440 px maximum side.
  - Video references: 1–3 clips → `wan/v2.6/reference-to-video`
- **Metadata:**
  - Description: Alibaba's lower-cost Wan release: makes 5–15 s clips from text, a still image or up to three reference clips, with an optional audio input and a multi-shot mode.
  - Best for: cheap stylized or experimental clips, animating a single still, and re-staging motion from short reference videos.
  - Badges: none. Category: GENERAL. Icon: `wan.svg`.
- **Rules:**
  - Duration is a **Select**: 5|10|15 on text and image-to-video, 5|10 on reference.
  - Resolution 720p|1080p, plus 480p on image-to-video only.
  - `aspect_ratio` exists only on reference (5 values).
  - `multi_shots` (text and image-to-video) forces `prompt_extend` on, so the UI shows prompt extend locked on.
  - `negative_prompt` exists on image-to-video only.
  - `seed` −1..10,000,000 (we never offer −1). Reference has no seed, multi-shot, audio or negative prompt.
  - The prompt is required everywhere.
- **Template:** `wan-2.6` covers text-to-video and image-to-video. Fix:
  - add reference-to-video and an audio role
  - stop sending `aspect_ratio` on text and image-to-video
  - duration → enum
  - add 480p on image-to-video
  - add `seed`, `multi_shots`, `prompt_extend` and `negative_prompt`
  - set `requirePrompt`

#### HappyHorse 1.1 (`happy-horse-1-1`) and Happy Horse 1.0 (`happy-horse-1`) · 3 + 3 workflows · Live

- **Picker entries:** "HappyHorse 1.1" (listed first) and "Happy Horse 1.0" (names as in the docs). The live site shows a single unversioned "HappyHorse" entry; we keep two because the docs document two families with different defaults. Modes:
  - Text
  - Start frame: no end frame and no aspect ratio
  - Image references: 1–9 images, enforced at submit time
- **Metadata:**
  - HappyHorse 1.1:
    - Description: HappyHorse 1.1, the refreshed release: the same text, start-image and up-to-nine-reference-image workflows as 1.0, but rendering at 1080p by default.
    - Best for: simple, sharp text or image animations and multi-image subject references with minimal setup.
  - Happy Horse 1.0:
    - Description: The original HappyHorse release: turn a prompt, a single opening frame or a set of up to nine subject photos into a clip of up to 15 s, with few knobs and 720p output by default.
    - Best for: quick text or single-image animations and multi-image subject references when you do not need audio, end frames or advanced knobs.
  - Badges: none. The live nav blurb mentions video and audio, but no REST field generates or controls audio, so there is no AUDIO badge. Category: GENERAL. Icon: `happy-horse.svg`.
- **Rules:**
  - Duration: 3–15 on text, 2–15 on image and reference.
  - Resolution 720p|1080p: default **1080p on 1.1**, 720p on 1.0. This is the only schema difference between the two.
  - Aspect ratio exists on text-to-video only (5 values). `seed` 1–2,147,483,646.
  - The prompt is required on text (an empty string is rejected) and on reference; it is optional on image-to-video, where we omit it when blank.
- **Template:** `happy-horse-1` and `happy-horse-1.1` cover text and image-to-video. Fix:
  - add reference-to-video
  - add aspect 4:3 and 3:4, and send none on image-to-video
  - duration ranges
  - add `seed`
  - 1.1 default resolution 1080p

#### Genjutsu (`genjutsu`) · 3 workflows · Live

- **Picker entry:** one "Genjutsu" entry, mirroring the live single /ai/video?model=genjutsu entry, in two tabs:
  - **Motion Control:** Motion transfer → `higgsfield/genjutsu/motion-transfer/v1.0`
  - **Edit Video:** Object swap → `higgsfield/genjutsu/object-swap/v1.0`; Restyle → `higgsfield/genjutsu/restyle/v1.0`
- **Metadata:**
  - Description: Rework an existing clip: carry its motion over to your own characters, substitute props or products, or re-render it in a preset style.
  - Best for: recasting characters, trading out products or props, and stylized re-renders of footage you already have, keeping its original movement and camera work.
  - Badges: **NEW** (the live nav shows a New tag and the home hero labels it new). Category: EDIT (MOTION in the Motion Control tab). Icon: none (no Higgsfield logo, decisions 13.22).
- **Rules:**
  - Media roles: `source` = `video_url` (required on all three); `reference` = `image_urls`, 1–8 required on motion transfer and object swap, 0–5 optional character refs on restyle.
  - On restyle, `image_urls` is never null: we omit it or send `[]`.
  - Source checks:
    - at least 4 s on all three; anything over 30 s is trimmed (restyle uses the first 30 s, audio included)
    - object swap: at least 409,600 pixels per frame
    - restyle: download ≤200 MiB, each image ≤64 MiB
  - Output length follows the trimmed source.
  - **Restyle `preset_id`** (required, uuid) uses a style picker backed by a server route that proxies `GET /models/higgsfield/genjutsu/restyle/v1.0/presets` with our key. It shows `name` + `preview_url` and sends only `id`. If a saved id disappears, re-fetch the catalog. Hidden presets fail after acceptance, and no fallback style is applied.
  - Resolution 480p|720p|1080p (default 720p; the enum order differs between workflows, but the set is the same). On restyle it selects the price tier only.
  - The prompt is optional (≤10,000, default `""`). On restyle it adds guidance to the preset.
  - `additionalProperties: false` on all three.
  - **Never** use the hidden, misspelled legacy path `higgsfiled/genjutsu/…`. The console's genjutsu workflow entry point still points at it.
- **Template:** none. It needs a custom mapper (the template never sends `video_url` outside Seedance edit, and never sends `preset_id`), a custom preset control and a preset server route.
- **Other sources:** the live site and the console sell a cheaper **Genjutsu Lite / "genjutsu-light"** with no docs page (§6.2).

#### Cinema Studio 4.0 (`cinema-studio-4`) · 1 workflow · Live

- **Picker entry:** "Cinema Studio 4.0" in Create Video, with two modes on the same path:
  - **Text**: every media array empty
  - **References**: up to 30 images, 10 videos and 10 audio clips. The per-type caps already add up to the documented 50-item total.

  A dedicated Cinema Studio page (live /generate) can reuse the same entry later.
- **Metadata:**
  - Description: A shot-level video generator where you can dial in camera body, lens, aperture, movement, lighting, palette, genre, era and pacing, or leave each on automatic.
  - Best for: cinematic 4–30 s shots with native sound when you want to set the film grammar yourself, optionally guided by image, video and audio references.
  - Badges: **AUDIO** (`generate_audio` default true). Category: CINEMATIC. Icon: none (no Higgsfield logo, decisions 13.22).
- **Rules:**
  - duration 4–30. Resolution 480p|720p only. Aspect ratio 16:9|4:3|1:1|3:4|9:16|21:9 (no auto). `additionalProperties: false`.
  - Nine creative enums with **no default**. Each Select's first option, "Auto", omits the field; the literal `auto` is rejected. The long lists use a searchable Select.
    - `camera_model`: modern, 35mm-film, 8mm-film, dv-camcorder
    - `camera_lens`: clean-sharp, anamorphic, vintage-anamorphic, warm-vintage, halation-vintage
    - `camera_aperture`: f14-wide-open, f4-moderate, f11-deep-focus
    - `camera_movement` (33): snorricam, robot-arm, tilt-up, rack-focus, tilt-down, pov, pan-left, crane-up, pan-right, crane-down, side-tracking, pedestal-up, pedestal-down, handheld, tracking, drone-orbit, dolly-zoom, aerial-pullback, static-shot, bullet-time, whip-pan, slow-zoom-in, arc-left, slow-zoom-out, arc-right, truck-right, dolly-in, truck-left, dolly-out, slider-right, crush-zoom, slider-left, helicopter-shot
    - `light`: silhouette, practicals, window, overhead-fall, contre-jour, soft-cross
    - `color_palette` (50): static-noon, twilight-fable, back-row-kissing-seats, on-the-other-side-of-the-porthole, the-emerald-ambush, highway-standoff, the-faded-fresco, oil-ochre, the-mountain-convent, ghost-in-the-code, pink-velvet, two-days-to-the-horizon, industrial-fog, stairs-go-up, field-post, home-is-the-next-gas-station, glossy-flesh, the-crimson-ballet, neon-rain-at-midnight, the-morning-after-rain, the-iron-borough, the-ground, the-investigation, turquoise-mirage, a-dream-in-color, breakfast-on-schedule, favela-gold, a-hotel-for-one, after-dark, crimson-vigi, the-neighbors-saw-everything, the-grey-channel, mirage-at-noon, bubblegum-boulevard, yellow-room, the-earth-keeps-things-reluctantly, tropic-fever-dream, bioluminescent-night, dont-turn-it-off-im-watching, the-silk-curtain-falls, the-butterfly, playtime, wallpaper-romance, overtime, the-way-home-is-longer, everyone-speaks-in-whispers, runaway-summer, amber-wasteland, the-circus, gasoline-sunset. `crimson-vigi` looks truncated but is copied exactly as documented. No swatches are documented.
    - `genre`: epic, drama, noir, comedy, horror, action
    - `era`: 1960s, 1980s, 1990s, 2000s, 2020s
    - `pacing`: chaotic, dynamic, calm, single-shot
  - Prompt tokens: `<<<image_N>>>`, `<<<video_N>>>` and `<<<audio_N>>>`, numbered from 1 within each type, are optional. We offer them as insertable chips, and each token used must match an attached item.
  - There are no start/end frame fields; image guidance goes through `image_urls`. Editing and extension go through the Seedance 2.5 endpoints.
  - Video and audio are normalized to separate 30 s budgets.
  - The prompt is required and must contain non-whitespace.
- **Template:** none. It needs a custom mapper (audio, `generate_audio`, the nine enums), a convention for optional enums and `requirePrompt`.
- **Other sources:** the CLI and skill versions of Cinema Studio (3.0, 3.5, Video, V2) have other fields, such as start/end frames, `auto` aspect, 1080p and speed ramps. Those are another API; trust REST.

#### Grok Imagine Video 1.5 (`grok-video-1-5`) · 1 workflow · Live

- **Picker entry:** "Grok Imagine Video 1.5" (live: "Grok 1.5" / "Grok Imagine 1.5"). One endpoint, three mutually exclusive modes:
  - **Text**
  - **First frame**: `image_url`, role start
  - **References**: up to 7 `image_urls`, plus an optional single `audio_url` string
- **Metadata:**
  - Description: xAI's video model. It animates a prompt, one opening frame, or up to seven reference images with an optional audio cue.
  - Best for: bold, stylized or experimental clips up to 15 s, including scenes guided by several reference images.
  - Badges: none. The live nav claims synchronized audio, but REST has no audio-generation field and `audio_url` is an input. Category: GENERAL. Icon: `grok.svg`.
- **Rules:**
  - duration 1–15. Resolution 480p|720p|1080p, default **480p**; 1080p is hidden in References mode, where the API rejects it.
  - Aspect ratio: auto, 1:1, 16:9, 9:16, 4:3, 3:4, 3:2, 2:3 (default auto).
  - Images must be JPEG, PNG, WebP or GIF (no SVG).
  - Whether `audio_url` alone, without `image_urls`, is accepted is undocumented (the skill says audio needs an image), so we require at least one image in References mode.
  - The prompt is required.
- **Template:** `grok-imagine-video-1.5` has the right path. Fix:
  - reference cap 8 → 7
  - remove the `video` role (the schema has no video field)
  - add the start and audio roles
  - aspect, resolution and duration
  - set `requirePrompt`

#### MiniMax H3 (`minimax-h3`) · 3 workflows · Live

- **Picker entry:** "MiniMax H3", with two modes:
  - **Text / Frames**: text-to-video, or image-to-video with an optional `end_image_url`
  - **References**: `image_urls` 1–9 and/or `video_urls` 1–3, plus `audio_urls` 0–3
- **Metadata:**
  - Description: MiniMax's newest generator with output locked at 2K, steerable by a prompt alone, first and last frames, or mixed image, clip and sound references.
  - Best for: sharp 5–15 s clips and reference-driven scenes that combine stills, footage and sound cues.
  - Badges: none (2K is not 4K; audio is an input). Category: GENERAL. Icon: `minimax.svg`.
- **Rules:**
  - `resolution` is the single, case-sensitive value `"2K"`. It is hidden and shown as info text.
  - duration 5–15.
  - Aspect ratio: auto, adaptive, 21:9, 16:9, 4:3, 1:1, 3:4, 9:16 (default auto). For text-only requests both auto and adaptive mean 16:9. With a keyframe the output follows the image, so the aspect control is hidden in frame mode.
  - `aigc_watermark` (default false) is under Advanced; the docs give only the title.
  - Reference: schema `if image_urls else required video_urls`. Audio cannot be the only reference. Never send empty arrays.
  - Reference videos and audio are normalized to the provider's 15 s budget; whether that budget is shared is undocumented.
  - The prompt must be non-blank; only the first 7,000 chars are used, so the counter stops there. `additionalProperties: false`.
- **Template:** `minimax-h3` always sends `resolution: 720p`, so **every template request is invalid**. Fix:
  - duration 5–15
  - aspect list
  - add `aigc_watermark`
  - add an end role (`end_image_url`)
  - add reference-to-video
  - set `requirePrompt`

#### Hailuo 2.3 (`hailuo-2-3`) · 2 workflows · Live

- **Picker entry:** "Hailuo 2.3" (template: "MiniMax Hailuo 2.3"; live: "Minimax Hailuo"), Standard tier only. A start frame → `minimax/hailuo-2.3/standard/image-to-video`, otherwise text-to-video.
- **Metadata:**
  - Description: MiniMax's Standard-tier clip model at a fixed 768p. It starts from text or one image, with an optional prompt optimizer switch.
  - Best for: low-cost 6 or 10 s clips that need believable, physics-driven motion.
  - Badges: none (no audio field). Category: GENERAL. Icon: `minimax.svg`.
- **Rules:**
  - `duration` 6|10 (Select, number, default 6).
  - `prompt_optimizer` (default true); the docs give only the title.
  - Output is a fixed 768P, shown as info text. There is no aspect or resolution field and no end frame.
  - The prompt is required on both workflows.
- **Template:** `minimax-hailuo-2.3` has the right paths. Fix:
  - the default duration is 5, which is invalid
  - stop sending `aspect_ratio` and `resolution`
  - add `prompt_optimizer`
  - set `requirePrompt`

#### LTX-2.5 (`ltx-2-5`) · 4 workflows · Live

- **Picker entries:** "LTX-2.5 Fast" and "LTX-2.5 Pro", kept as two entries as in the template, because their fps and resolution sets differ. Each routes by start frame: text-to-video, or image-to-video with an optional `end_image_url`.
- **Metadata:**
  - Description: Lightricks video model in Fast and Pro tiers, with preset camera moves, a selectable frame rate and generated sound.
  - Best for: the Fast tier for quick drafts up to 4K or 50 fps; the Pro tier for higher-quality 720p or 1080p renders. Both take text or start/end frames at 6, 8 or 10 s.
  - Badges: Fast **FAST, 4K, AUDIO**; Pro **AUDIO**. Category: GENERAL. Icon: `ltx.svg`.
- **Rules:**
  - `duration` 6|8|10 is **required**. The server fills 6, but we always send it.
  - `fps`: Fast 24|25|48|50, Pro 24|25|50, default 25 (numbers).
  - Resolution: Fast 720p|1080p|2k|4k, Pro 720p|1080p.
  - `aspect_ratio` 16:9|9:16. It also sets the output size when a frame is attached.
  - `generate_audio` default true.
  - `camera_movement` has 8 values and no default: dolly_in, dolly_out, dolly_left, dolly_right, jib_up, jib_down, static, focus_shift. Offer None, which omits it.
  - Prompt 2–5,000. `additionalProperties: false`.
- **Template:** `ltx-2.5-fast` and `ltx-2.5-pro` call `t2v()` on paths ending in `/fast` and `/pro`, so the image-to-video paths are never derived and **an attached start frame is silently dropped**. Fix:
  - duration → 6|8|10 (5 is invalid)
  - remove the 1:1 aspect
  - add 2k and 4k on Fast
  - add `fps`, `generate_audio` and `camera_movement`
  - add an end role (`end_image_url`)
  - set `requirePrompt` with a 2-char minimum

#### PixVerse V6 (`pixverse-v6`) · 2 workflows · Live

- **Picker entry:** "PixVerse V6" (template "PixVerse 6"). A start frame (± `end_image_url`) → image-to-video, otherwise text-to-video.
- **Metadata:**
  - Description: PixVerse's sixth-generation model for text-driven or frame-anchored clips, with an audio toggle, a negative prompt and an optional seed for repeatable results.
  - Best for: flexible 1–15 s social clips from 360p to 1080p, including start-to-end-frame transitions.
  - Badges: **AUDIO** (`generate_audio` default true). Category: GENERAL. Icon: `pixverse.svg`.
- **Rules:**
  - `duration` is a *number* 1–15. We use a 1 s slider step as a UI choice; fractions are allowed.
  - Resolution 360p|540p|720p|1080p (default 720p).
  - The aspect ratio exists on text-to-video only. Image-to-video has none and **rejects** it (`additionalProperties: false`).
  - `negative_prompt` 1–2,048, omitted when empty. `seed` 0–2,147,483,647.
  - Prompt 1–5,000.
- **Template:** `pixverse-6` sends `aspect_ratio` to image-to-video, which is rejected. Fix:
  - add 4:3 and 3:4
  - add 360p and 540p
  - duration 1–15
  - add `generate_audio`, `negative_prompt` and `seed`
  - add an end role
  - set `requirePrompt`

---

## 5. Template catalog reconciliation

Template: `_reference/app-templates/generation/catalog/models/*.ts` (Studio template, Next 16.3.8), 28 model files (plus `registry.json`, which only lists them) exporting 38 entries. "Docs match" compares the paths the template actually submits with the `endpointId`s in `docs/higgsfield-model-schemas.json`.

### 5.1 Entry → docs endpoint table

| Template id | Label | File | Order | Paths the template submits | Docs endpoint(s) | Verdict | Docs workflows of the family it misses |
|---|---|---|---|---|---|---|---|
| `soul-2` | Soul 2 | soul.ts | 0 | `higgsfield-ai/soul/v2/standard` | same | Path and body match; settings incomplete | — |
| `soul-cinema` | Soul Cinema | soul.ts | 1 | `higgsfield-ai/soul/cinema` | same | Path and body match; settings incomplete | — |
| `seedance-2.5` | Seedance 2.5 | seedance-2.5.ts | 10 | `bytedance/seedance-2.5/{text-to-video,image-to-video,reference-to-video}` | same | Match, but resolution is missing 1080p | — |
| `seedance-2.5-edit` | Seedance 2.5 Edit | seedance-2.5.ts | 11 | `bytedance/seedance-2.5/video-edit` | same | Match, but the caps are too high | — |
| `seedance-2.5-extend` | Seedance 2.5 Extend | seedance-2.5.ts | 12 | `bytedance/seedance-2.5/video-extend` | same | Match, but the caps are too high | — |
| `seedance-2` | Seedance 2.0 | seedance-2.ts | 20 | `bytedance/seedance-2.0/{text-to-video,image-to-video,reference-to-video}` | same | Match, but audio-only references are allowed | — |
| `seedance-2-fast` | Seedance 2.0 Fast | seedance-2.ts | 21 | `bytedance/seedance-2.0/fast/{text-to-video,image-to-video,reference-to-video}` | **not in docs** | Template-only | — |
| `seedance-2-mini` | Seedance 2.0 Mini | seedance-2.ts | 22 | `bytedance/seedance-2.0/mini/{text-to-video,image-to-video,reference-to-video}` | **not in docs** | Template-only | — |
| `kling-3-turbo` | Kling 3.0 Turbo | kling-3.ts | 30 | `kling-video/v3.0-turbo/{text-to-video,image-to-video}` | same | Match | — |
| `kling-3-std` | Kling 3.0 Standard | kling-3.ts | 31 | `kling-video/v3.0/std/{text-to-video,image-to-video}` | same | Match; multi-shot and elements incomplete | — |
| `kling-3-pro` | Kling 3.0 Pro | kling-3.ts | 32 | `kling-video/v3.0/pro/{text-to-video,image-to-video}` | same | as above | — |
| `kling-3-4k` | Kling 3.0 4K | kling-3.ts | 33 | `kling-video/v3.0/4k/{text-to-video,image-to-video}` | same | as above | — |
| `kling-3-motion-std` | Kling 3.0 Motion Control | kling-3.ts | 34 | `kling-video/v3/motion-control/std` | same | Path matches; required media not enforced | — |
| `kling-3-motion-pro` | Kling 3.0 Motion Control Pro | kling-3.ts | 35 | `kling-video/v3/motion-control/pro` | same | as above | — |
| `flux-2` | Flux 2 | flux-2.ts | 40 | `flux-2-pro` | **not in docs** | Template-only | — |
| `grok-imagine-2` | Grok Imagine 2.0 | grok-imagine-2.ts | 41 | `xai/grok-imagine-image-2.0` | same | Path matches; values wrong | — |
| `ideogram-4` | Ideogram 4.0 | ideogram-4.ts | 42 | `ideogram/v4.0` | same | Path matches; **every body rejected** | — |
| `recraft-4.1` | Recraft 4.1 | recraft-4.1.ts | 43 | `recraft/v4.1/text-to-image` | same | Path matches; values wrong | `recraft/v4.1/pro/text-to-image`, `recraft/v4.1/utility/text-to-image`, `recraft/v4.1/utility/pro/text-to-image` |
| `qwen-image-3` | Qwen Image 3 | qwen-image-3.ts | 44 | `alibaba/qwen-image-3/text-to-image` | same | Path matches; refs rejected | `alibaba/qwen-image-3/edit` |
| `z-image-turbo` | Z-Image Turbo | z-image-turbo.ts | 45 | `z-image/turbo` | same | Path matches; refs rejected | — |
| `wan-3` | Wan 3.0 | wan-3.ts | 50 | `alibaba/wan-3.0/{text-to-video,image-to-video}` | same | Paths match; values wrong | `alibaba/wan-3.0/reference-to-video` |
| `wan-3-prime` | Wan 3.0 Prime | wan-3-prime.ts | 51 | `alibaba/wan-3.0-prime/{text-to-video,image-to-video}` | same | as above | `alibaba/wan-3.0-prime/reference-to-video` |
| `wan-2.7` | Wan 2.7 | wan-2.7.ts | 52 | `wan/v2.7/{text-to-video,image-to-video}` | same | as above | `wan/v2.7/reference-to-video` |
| `wan-2.6` | Wan 2.6 | wan-2.6.ts | 53 | `wan/v2.6/{text-to-video,image-to-video}` | same | as above | `wan/v2.6/reference-to-video` |
| `flux-3` | Flux 3 | flux-3.ts | 54 | `blackforestlabs/flux-3/text-to-video`, `blackforestlabs/flux-3/image-to-video` (derived by `t2v()`) | **not in docs** | Template-only | — |
| `minimax-h3` | MiniMax H3 | minimax-h3.ts | 55 | `minimax/h3/{text-to-video,image-to-video}` | same | Paths match; **every body invalid** (resolution) | `minimax/h3/reference-to-video` |
| `minimax-hailuo-2.3` | MiniMax Hailuo 2.3 | minimax-hailuo-2.3.ts | 56 | `minimax/hailuo-2.3/standard/{text-to-video,image-to-video}` | same | Paths match; default duration invalid | — |
| `happy-horse-1` | Happy Horse 1.0 | happy-horse-1.ts | 57 | `alibaba/happy-horse/{text-to-video,image-to-video}` | same | Paths match; values wrong | `alibaba/happy-horse/reference-to-video` |
| `happy-horse-1.1` | Happy Horse 1.1 | happy-horse-1.1.ts | 58 | `alibaba/happy-horse/v1.1/{text-to-video,image-to-video}` | same | as above | `alibaba/happy-horse/v1.1/reference-to-video` |
| `kling-2.6` | Kling 2.6 | kling-2.6.ts | 59 | `kling-video/v2.6/pro/{text-to-video,image-to-video}` | same | Paths match; values wrong | — |
| `kling-2.5` | Kling 2.5 | kling-2.5.ts | 60 | `kling-video/v2.5-turbo/standard/image-to-video` (also used for text-only) | same | Path matches; text-only requests invalid | `kling-video/v2.5-turbo/pro/text-to-video`, `kling-video/v2.5-turbo/pro/image-to-video` |
| `kling-o3` | Kling O3 | kling-o3.ts | 61 | `kling-video/o3/first-last-frame` | same | Path matches; values wrong | `kling-video/o3/{image-reference,video-edit,video-reference}` |
| `kling-o1` | Kling O1 (Omni) | kling-o1.ts | 62 | `kling-video/omni/first-last-frame` | same | Path matches; values wrong | `kling-video/omni/{image-reference,video-edit,video-reference}` |
| `ltx-2.5-fast` | LTX 2.5 Fast | ltx-2.5-fast.ts | 63 | `lightricks/ltx-2.5/text-to-video/fast` | same | Path matches; start frames dropped | `lightricks/ltx-2.5/image-to-video/fast` |
| `ltx-2.5-pro` | LTX 2.5 Pro | ltx-2.5-pro.ts | 64 | `lightricks/ltx-2.5/text-to-video/pro` | same | as above | `lightricks/ltx-2.5/image-to-video/pro` |
| `grok-imagine-video-1.5` | Grok Imagine Video 1.5 | grok-imagine-video-1.5.ts | 65 | `xai/grok-imagine-video/v1.5/reference-to-video` | same | Path matches; sends an undeclared `video_urls` | — |
| `pixverse-6` | PixVerse 6 | pixverse-6.ts | 66 | `pixverse/v6/{text-to-video,image-to-video}` | same | Paths match; image-to-video body rejected | — |
| `dop` | DoP | dop.ts | 67 | `higgsfield-ai/dop/lite` | **not in docs** | Template-only | — |

**Docs families with no template entry at all:** Ads Studio (`higgsfield/ads-studio/v1.0`), Cinema Studio 4.0 (`higgsfield/cinema-studio/4.0`), Genjutsu (3), Marketing Studio Image (3), Soul Standard (`higgsfield-ai/soul/standard`), Soul ID (`v1/custom-references`), Kling 2.6 Motion Control (2), and the Recraft Pro / Utility / Utility Pro families (3, also listed above).

**Coverage:** 51 of the 84 documented workflows are reachable from template paths and 33 are not. The template also submits to 10 paths that are not documented.

### 5.2 Every difference, by template entry

`imageModel()` defaults: roles `{reference: 8}`, aspect `auto|1:1|4:3|3:4|16:9|9:16` (default 1:1), resolution `1k|2k|4k` (default 1k). `videoModel()` defaults: aspect `16:9|9:16|1:1` (default 16:9), resolution `720p|1080p` (default 720p), duration range 4–10 (default 5). `mapByPaths` always sends `aspect_ratio`, `resolution` and `duration` when those settings exist, sends references as `image_urls`, and sends an end frame as `last_image_url` (image path) or `last_frame_url` (firstLast path).

**`soul-2`**
- Label "Soul 2" (docs "SOUL V2"; live "Higgsfield Soul 2.0"). Path, aspect (7 values, default 1:1), resolution 720p|1080p, batch 1|4 (sent via `Number()`) and `enhance_prompt` all match.
- Missing: `style_id` (+ style lookup), `style_strength` (no effect, fine to omit), `custom_reference_id`, `custom_reference_strength`, `seed`.

**`soul-cinema`**
- Matches: path, shared Soul settings, and it correctly omits `style_id`.
- Missing: `custom_reference_id`, `custom_reference_strength`, `seed`. Label "Soul Cinema" (docs "SOUL Cinema").

**`seedance-2.5`, `seedance-2.5-edit`, `seedance-2.5-extend`**
- Resolution offers 480p|720p and is missing 1080p (all five docs workflows allow it).
- `output_format` mp4|mov (text-to-video) is not exposed.
- Edit and extend allow 10 extra videos, but the source counts toward 10, so the maximum is 9. Total capacity is 1 + 10 + 30 + 10 = 51 against the documented 50, with no total check.
- Match: paths; duration 4–30; aspect; bitrate; `generate_audio`; edit omits duration; image-to-video omits aspect; blank prompt omitted; frames/refs mixing throws.
- Grouping differs from ours: Extend is a separate entry in the template, a sub-mode for us.

**`seedance-2`**
- `requireAny: true` lets an audio-only reference request through, which the docs reject.
- Match: roles 9/3/3, duration 4–15, resolution incl. 4k, aspect, audio, no `bitrate_mode`, aspect only on text and reference-to-video, mixing throws.
- Reference audio limits (2–15 s each, 15 s total) and the 15 s video trim are not validated (the server normalizes them).

**`seedance-2-fast`, `seedance-2-mini`**
- Submit to undocumented `bytedance/seedance-2.0/{fast,mini}/{text-to-video,image-to-video,reference-to-video}` with resolution 480p|720p, which echoes the CLI. See §6.1.

**`kling-3-turbo`, `kling-3-std`, `kling-3-pro`, `kling-3-4k`**
- One docs family split into four entries; we use two (Kling 3.0 with a tier select, and Turbo).
- `elements` and `multi_prompt` are not supported. Only `multi_shots` is sent (on every request, false by default), so custom shots are impossible.
- `sound` is a boolean mapped to on/off and `cfg_scale` matches; both are equivalent to the docs.
- Duration 3–15 (default 5) matches, but the range has no step and the template's `parseSettings` checks only min/max, so a non-integer duration reaches the API, whose schema requires an integer.
- `aspectRatio` is the prompt-bar headline pill even when a start frame routes to image-to-video, where it is silently dropped.
- Turbo resolution matches and Turbo roles `{start:1}` match.
- No `requirePrompt`, so with a start frame an empty prompt reaches the API. No prompt length checks (2,500 / 3,072).
- Std/Pro/4K: an end frame without a start frame is silently dropped and the request goes to text-to-video.

**`kling-3-motion-std`, `kling-3-motion-pro`**
- No `requiredRoles`; the docs require both `image_url` and `video_url`.
- The motion video is in role `video` (we use `source`).
- `keepOriginalSound` boolean → yes/no and `characterOrientation` match the docs (different order).
- The prompt is always sent, which is fine. There is no duration, which is correct.
- Media limits are not validated, and there is no Motion Control tab.

**`flux-2`**
- Path `flux-2-pro` is undocumented and has no vendor namespace, unlike every documented id.
- Generic image defaults with no schema backing. See §6.1.

**`grok-imagine-2`**
- Reference cap 8 (docs 10).
- Aspect `auto,1:1,4:3,3:4,16:9,9:16`, default 1:1; the docs add 1:2, 2:1, 3:2, 2:3 and default to auto.
- Resolution offers 4k (docs 1k|2k).
- Missing `quality` low|medium.
- No `requirePrompt`.
- Label "Grok Imagine 2.0" vs docs family "Grok Image 2.0".

**`ideogram-4`**
- `image_urls[]` (cap 8) vs docs `image_url` string (max 1).
- Always sends `resolution`, which the schema lacks (`additionalProperties: false`): **every request is rejected**.
- Aspect includes `auto` and is missing 18 documented ratios.
- Missing `rendering_speed` and `image_weight`.
- No `requirePrompt` and no 2–2,048 check.

**`recraft-4.1`**
- Label "Recraft 4.1" vs "Recraft V4.1".
- Sends `image_urls` with references (no image input; rejected).
- Resolution 1k|2k|4k on a 1k-only endpoint: 2k must route to Pro, and 4k exists nowhere.
- Aspect includes `auto` and is missing 9 ratios.
- Missing `output_format`, `colors` and `background_color`.
- Pro, Utility and Utility Pro are absent.
- No `requirePrompt`.

**`qwen-image-3`**
- Only the text-to-image path; references are posted there and rejected.
- The edit endpoint (1–3 refs, required) is missing.
- Aspect includes `auto` and is missing 2:3, 3:2, 7:9, 9:7, 21:9. Resolution includes 4k.
- Missing `seed`, `negative_prompt`, `prompt_extend`, `enable_thinking` and `prompt_extend_mode`.
- The thinking ⇒ extend rule is not modelled (harmless while both are omitted).
- No `requirePrompt`.

**`z-image-turbo`**
- Sends `image_urls` with references (rejected).
- Aspect includes `auto` and is missing 5 ratios. Resolution includes 4k.
- Missing `seed` and `prompt_extend`.
- No 800-char check and no `requirePrompt`.

**`wan-3`, `wan-3-prime`**
- Missing reference-to-video and the end role (and the mapper would send `last_image_url` instead of `end_image_url`).
- Aspect `16:9,9:16,1:1` vs the docs' 6 values with default adaptive.
- Resolution 720p|1080p (default 720p) vs 480p|720p|1080p (default 1080p).
- Duration 4–10 vs 2–30.
- Missing `generate_audio`, so sound is always on; also missing `enable_thinking` and `seed`.
- No `requirePrompt`.

**`wan-2.7`**
- Missing reference-to-video, the end role (`end_image_url`) and the audio role.
- Aspect is missing 4:3 and 3:4, and is sent to image-to-video, which has no aspect field.
- Duration 4–10 vs 2–15.
- Missing `seed`, `prompt_extend` and `negative_prompt`.
- No `requirePrompt`. A `prompt: ""` key is always sent on image-to-video; whether `""` is accepted there is undocumented.

**`wan-2.6`**
- Missing reference-to-video and the audio role.
- `aspect_ratio` is sent to text and image-to-video, which have no such field.
- Duration range 4–10 vs enum 5|10|15 (and 5|10 on reference).
- 480p is missing on image-to-video.
- Missing `seed`, `multi_shots`, `prompt_extend` and `negative_prompt`.
- No `requirePrompt`.

**`flux-3`**
- Undocumented paths; the image-to-video path is only derived by string replace. See §6.1.

**`minimax-h3`**
- Resolution 720p|1080p vs docs `"2K"` only (`additionalProperties: false`): **every request is invalid**.
- Duration 4–10 vs 5–15. Aspect 3 values vs 8, default auto.
- Missing `aigc_watermark`, the end role and reference-to-video.
- No `requirePrompt`.

**`minimax-hailuo-2.3`**
- Duration range 4–10 with default 5 vs enum 6|10 with default 6.
- Sends `aspect_ratio` and `resolution`, which do not exist (fixed 768P).
- Missing `prompt_optimizer`.
- Label "MiniMax Hailuo 2.3" vs docs "Hailuo 2.3".
- No `requirePrompt`.

**`happy-horse-1`, `happy-horse-1.1`**
- Missing reference-to-video.
- Aspect is missing 4:3 and 3:4, and is sent to image-to-video (no aspect field).
- Duration 4–10 vs 3–15 (text) and 2–15 (image and reference).
- Missing `seed`.
- 1.1: default resolution 720p vs docs 1080p. The template always sends it, so it renders 720p unless changed.
- Label "Happy Horse 1.1" vs docs "HappyHorse 1.1".

**`kling-2.6`**
- Sends `resolution` (undocumented).
- Duration range 4–10 vs enum 5|10.
- Missing `sound` and `cfg_scale`.
- `aspect_ratio` is always sent to image-to-video, which has no default there.
- No `requirePrompt`. Label has no tier hint.

**`kling-2.5`**
- Label "Kling 2.5" vs docs "Kling 2.5 Turbo".
- Only `kling-video/v2.5-turbo/standard/image-to-video`, with no `requiredRoles`, so text-only falls back to it without `image_url`.
- Sends `aspect_ratio` and `resolution`, which are not declared.
- Duration range vs enum 5|10.
- Missing `cfg_scale` and `negative_prompt`. Missing both Pro paths.
- No `requirePrompt`.

**`kling-o3`**
- Only first-last-frame.
- Duration 4–10 vs 3–15.
- Sends `resolution`, which is not declared.
- Aspect default 16:9 vs no documented default.
- Missing `mode`, `sound`, `multi_shots` and `multi_prompt`.
- No `requiredRoles` for `first_frame_url`, so end-only and no-media requests are invalid.
- No `requirePrompt`. No roles for `image_urls`, `video_urls` or `elements`.
- Field names `first_frame_url` / `last_frame_url` match.

**`kling-o1`**
- Id and label "Kling O1 (Omni)" vs docs "Kling Omni".
- Only first-last-frame.
- Duration range 4–10 vs enum 5|10.
- Sends `resolution`. Missing `mode`.
- No `requiredRoles` and no `requirePrompt`. Correctly has no sound or multi-shot.

**`ltx-2.5-fast`, `ltx-2.5-pro`**
- `t2v()` cannot derive image-to-video from `/fast` and `/pro` paths, so a start frame is dropped.
- No end role (it would send `last_image_url`, which is rejected).
- Duration range 4–10 vs required enum 6|8|10.
- Aspect includes the invalid 1:1.
- Fast resolution is missing 2k and 4k.
- Missing `fps`, `generate_audio` and `camera_movement`.
- No `requirePrompt` and no 2-char minimum.

**`grok-imagine-video-1.5`**
- Reference cap 8 vs 7.
- Role `video: 3` sends `video_urls`, a field the docs do not have.
- No start role (`image_url`) and no audio role (`audio_url`).
- Aspect 3 values vs 8 with default auto. Resolution 720p|1080p vs 480p|720p|1080p with default 480p (1080p is rejected with refs). Duration 4–10 vs 1–15.
- No `requirePrompt`.

**`pixverse-6`**
- Aspect is missing 4:3 and 3:4, and is sent to image-to-video, which **rejects** it.
- Resolution is missing 360p and 540p. Duration 4–10 vs 1–15 (number).
- Missing `generate_audio`, `negative_prompt` and `seed`. No end role.
- Label "PixVerse 6" vs "PixVerse V6". No `requirePrompt`.

**`dop`**
- Undocumented path. `mapByPaths` falls back to it even without a start image. See §6.1.

### 5.3 Template-wide defects to fix in Artifix's catalog layer

1. **Generic defaults are not docs values.** `imageModel()` / `videoModel()` defaults are wrong for most models (see above). Every Artifix model entry declares per-workflow settings from the schemas.
2. **`mapByPaths` always sends `aspect_ratio`, `resolution` and `duration`, and names end frames `last_image_url`.** Families with `additionalProperties: false` reject the extra fields (Ideogram, Recraft, Qwen, Z-Image, MiniMax H3, LTX, PixVerse, Seedance, Ads Studio, Marketing Studio, Genjutsu, Cinema Studio). On the others, whether extra fields are ignored is unverified. We use per-family mappers that send only declared fields.
3. **`requirePrompt` is unset on almost every entry.** `layouts/studio.tsx` `canGenerate` accepts media without a prompt.
4. **`generation/platform.ts` `mapStatus`** keeps `images[].url` but drops `index` and ignores `errors[]`. **`mapQueued`** requires `request_id`, which breaks Soul ID.
5. **`SettingField`** supports only enum (with a required default), range and boolean. We need text inputs, optional enums (Auto = omit), arrays (shots, colors), lookups (style, preset, character) and hidden fixed values.
6. **`t2v()`** derives an image path only for paths ending in `/text-to-video`. That is why LTX loses its image-to-video endpoints and why Flux 3's image path is a guess.
7. **`validateMedia`** has no total-count, duration, size or dimension checks. We add the documented ones.

---

## 6. Template-only, Unverified and Not-in-API items

### 6.1 Template-only (kept out of the picker until confirmed in the console)

| Item | Paths (template) | Evidence | Missing evidence | What to confirm |
|---|---|---|---|---|
| **Flux 2 (FLUX.2 Pro)** | `flux-2-pro` | Template `flux-2.ts` (imageModel, order 40, icon flux). Live image picker lists FLUX.2 Pro, Flex and Max. CLI `flux_2` (variant pro/flex/max, res 1k/2k). | No docs page; 0 docs matches for "flux". Not in the public console catalog or price list. The path has no vendor namespace, unlike every documented id. Flex and Max have no path anywhere. | That the path exists for our key, and its real schema (the template's body is the generic imageModel guess) |
| **Flux 3 (video)** | `blackforestlabs/flux-3/text-to-video` (literal); `blackforestlabs/flux-3/image-to-video` (derived by `t2v()`) | Template `flux-3.ts` (order 54). Live video picker lists FLUX.3 Video; the live image picker also lists FLUX 3 Image (no path). Skill id `flux_3_video`. | No docs page, not in the console. The image path is a string-replace guess. | Both paths and their schemas |
| **Higgsfield DoP (Lite)** | `higgsfield-ai/dop/lite` | Template `dop.ts` (order 67, icon higgsfield). Live video picker lists Higgsfield DoP; live pricing lists DoP Lite, Standard and Turbo. | No docs page, no CLI job type, not in the console list. | Path, schema, and whether a start image is required (the template falls back to this path without one) |
| **Seedance 2.0 Fast** | `bytedance/seedance-2.0/fast/{text-to-video,image-to-video,reference-to-video}` | Template `seedance-2.ts` (prefix + `mapSeedance` suffixes, order 21, 480p/720p). Live picker lists Seedance 2.0 Fast; live pricing; CLI `seedance_2_0 --mode fast` (480p/720p only). | No docs page. The documented 2.0 endpoints have no speed field. Not in the console list (which prices only base 2.0). | All three paths and their limits |
| **Seedance 2.0 Mini** | `bytedance/seedance-2.0/mini/{text-to-video,image-to-video,reference-to-video}` | Template `seedance-2.ts` (order 22). Live picker lists Exclusive Seedance 2.0 Mini; live pricing; CLI `seedance_2_0_mini` (480p/720p). | No docs page, not in the console list | All three paths and their limits |

### 6.2 Unverified (no REST path from the docs or the template; kept out of the picker)

"Console id" means a model id published by the public console.

**Lead review (decisions 13.10):** U17, U18, U27 and U28 have official console model pages, so they are reclassified **Console-documented**. Phase 4 imports their schemas from those pages. The other rows stay Unverified.

| # | Item | Surface | Named by | Evidence and notes |
|---|---|---|---|---|
| U1 | Nano Banana | Image | CLI `nano_banana` (0–8 refs); skills; live picker (All models); live pricing; footer | 0 docs matches for "nano banana"; no template file |
| U2 | Nano Banana 2 | Image | CLI `nano_banana_flash` (display "Nano Banana 2", 1k/2k/4k); skill default for cartoons; live picker; pricing | **Naming trap:** the CLI id `nano_banana_2` is Nano Banana *Pro*. No path |
| U3 | Nano Banana 2 Lite | Image | CLI `nano_banana_2_lite` (1k only, thinking MINIMAL/HIGH, 0–14 refs); live picker | No path |
| U4 | Nano Banana Pro | Image | CLI `nano_banana_2` (display "Nano Banana Pro", 1k/2k/4k); skill alias `nano_banana_pro`; the live home and pricing headline model | The site's headline image model has no REST endpoint. Never map `nano_banana_2` to a path |
| U5 | Nano Banana 2.1 | Image | Live image picker, Featured, tagged NEW | Site only |
| U6 | GPT Image 2 | Image | The live image page default (`/ai/image?model=gpt_image_2`, controls Auto/High/2K/1-4); home; CLI `gpt_image_2` (quality, background, inpaint + mask); product-photoshoot skill | No docs, template or openapi entry. The site's default image model has no REST equivalent |
| U7 | GPT Image 2.5 (Flare / Sunburst) | Image | CLI `gpt_image_2_5` (variant flare/sunburst, quality low…max, ≤16 refs); skill default image model; live Featured | No standalone path. Marketing Studio Image 2.5 Flare / Sunburst share the names and the quality ladder, and Ads Studio renders with "GPT Image 2.5 Flare", but the docs never equate them. Treating MSI 2.5 as GPT Image 2.5 is an inference (§8) |
| U8 | GPT Image 1.5 / "GPT Image" | Image | Skill catalog; live picker (All models); pricing | No path |
| U9 | OpenAI Hazel | Image | CLI `openai_hazel` (0–16 refs) | No path |
| U10 | Seedream 4.0, 4.5, 5.0 Lite, 5.0 Pro, 5.0 Flash | Image | CLI `seedream_v4_5`, `seedream_v5_lite`; skills `seedream_v5_pro`, `seedream_5_0_flash`; live picker (all five); pricing | 0 docs matches for "seedream". The Python SDK README's `bytedance/seedream/v4/text-to-image` is an example string, not a confirmed path |
| U11 | Flux Kontext (Max) | Image | CLI `flux_kontext` (0–4 refs); skills; live picker "Flux Kontext Max" | No path. The JS SDK README's `flux-pro/kontext/max/text-to-image` is an example string, not a confirmed path |
| U12 | FLUX.2 Flex / Max, FLUX 3 Image | Image | Live picker; CLI `flux_2` variants | Only `flux-2-pro` exists (Template-only, §6.1) |
| U13 | Kling O1 Image | Image | CLI `kling_omni_image` (0–10 refs, 1k/2k); live image picker "Kling O1" | Every documented Kling Omni/O3 endpoint is video |
| U14 | Soul Cast | Image | CLI `soul_cast` (16:9 only, budget); skills | Only three Soul paths are documented |
| U15 | Soul Location | Image | CLI `soul_location`; skills | No path |
| U16 | Soul Cinema Studio / Soul Cinematic | Image | Skill `soul_cinema_studio` (style_id + enhance); CLI `soul_cinematic` (quality 1.5k/2k, ≤1 image ref, Soul ID) | REST Soul Cinema (`higgsfield-ai/soul/cinema`) ignores style_id; this is a different job type |
| U17 | Soul 2.0 image-to-image | Image | **Console id** `higgsfield-ai/soul/v2/image-to-image` (pricing and comparison APIs, family soul-2, same price as Soul 2.0) | Not in the docs or the template |
| U18 | AI Influencer | Image | **Console id** `higgsfield/ai-influencer` (explore/image, $0.05 per sheet); live nav app /ai-influencer-studio | Not in the docs or the template |
| U19 | Cinema Studio image (Cinematic Studio 2.5) | Image | CLI `cinematic_studio_2_5` (1k/2k/4k, 0–14 refs); skill "Cinema Studio Image 2.5" | The only documented Cinema Studio endpoint is the video one |
| U20 | Ideogram 4.5, Ideogram Vector 1.0 | Image | Live picker (both NEW); home footer; `/ideogram-4-5-intro` | Only Ideogram 4.0 (`ideogram/v4.0`) is documented |
| U21 | Recraft V4.1 Vector / Utility Vector; Recraft V4 Styles | Image | CLI `recraft_v4_1 --model_type vector\|utility_vector`; brandkit skill (SVG logos); live picker "Recraft V4 Styles" | Documented Recraft output is jpg/png/webp only |
| U22 | Grok Imagine (image v1) | Image | CLI `grok_image` (mode std/quality); live picker "Grok Imagine" | Only `xai/grok-imagine-image-2.0` is documented, and its params differ from the CLI |
| U23 | Reve; Wan 2.2 Image | Image | Live pricing; footer; live picker "WAN 2.2" | No path |
| U24 | Upscale (image and video; incl. Topaz, Sora 2 Upscale) | Utility | CLI `bytedance_image_upscale`, `bytedance_video_upscale`, `topaz_image`, `topaz_video`, `video_upscale`; footer | 0 docs matches for "upscale" |
| U25 | Outpaint | Image | CLI `outpaint` (exactly 1 ref, default 21:9) | No path |
| U26 | Image background removal | Image | CLI `image_background_remover`; websites skill | No path |
| U27 | **Kling 4.0** | Video | **Console ids** `kling-video/v4.0/{text-to-video,image-to-video,reference-to-video,video-edit}` (explore, pricing, an app-models record with an input schema of prompt, duration 3–30, 720p/1080p, 4 ratios); live home hero and picker | No docs page and no template file. Stays out until documented, even though the console shows a schema |
| U28 | **Genjutsu Lite** | Video | **Console ids** `higgsfield/genjutsu-light/motion-transfer/v1.0`, `higgsfield/genjutsu-light/object-swap/v1.0`; live home hero (cheaper tier), `/ai/video?model=genjutsu-lite`, pricing | 0 docs matches for "genjutsu-light" or "Genjutsu Lite" (no docs page names a Lite or light tier of Genjutsu). Build Genjutsu on the documented v1.0 paths |
| U29 | Google Veo 3, Veo 3.1, Veo 3.1 Fast, Veo 3.1 Lite | Video | CLI `veo3`, `veo3_1` (variants `veo-3-1-preview`, `veo-3-1-fast`), `veo3_1_lite`; skills; live picker "Google Veo 3.1", "Google Veo 3.1 Fast", "Google Veo 3.1 Lite"; pricing | 0 docs matches for "veo" |
| U30 | Gemini Omni Flash (1.1), incl. its Extend variant | Video | CLI `gemini_omni` (16:9/9:16, 4–10 s, 720p, ≤7 image + ≤1 video refs); skill `gemini_omni_flash_1_1`; live picker "Gemini Omni Flash 1.1" and "Gemini Omni Flash 1.1 Extend" | 0 docs matches for "gemini" |
| U31 | Seedance 1.5 Pro; Seedance 2.5 Draft | Video | Seedance 1.5 Pro: CLI `seedance1_5` (4/8/12 s, start/end); live picker; pricing. Seedance 2.5 Draft: live video picker only (Featured, NEW, 480p, 4–30 s) | Only Seedance 2.0 and 2.5 are documented, and none of the five Seedance 2.5 schemas has a draft tier or mode field. Draft is a live-only tier, like Seedance 2.0 Fast / Mini |
| U32 | Marketing Studio video | Video | CLI `marketing_studio_video` (UGC / TV spot / try-on modes; avatar, product, hook, setting and storyboard ids); skills; live /marketing-studio | Not among the docs' 22 video families. Its inputs reference Higgsfield-side avatar and product objects that have no REST API. For ads today: Ads Studio, Marketing Studio Image, Seedance 2.5, Cinema Studio 4.0 |
| U33 | Cinema Studio video 3.0, 3.5, Video, Video V2 | Video | CLI `cinematic_studio_3_0`, `cinematic_studio_video_3_5`, `cinematic_studio_video`, `cinematic_studio_video_v2` | Only 4.0 is documented (Live) |
| U34 | Higgsfield DoP Standard / Turbo | Video | Live pricing only | The template has only `higgsfield-ai/dop/lite`. We do not extrapolate paths |
| U35 | Higgsfield Katana | Video | Live video picker (NEW); live nav | No docs, template, CLI or console path. The gap analysis filed Katana with the platform features, but the live video picker lists it as a model, so it is recorded here |
| U36 | Grok Video (v1), Grok Video Edit, Grok Imagine 1.5 Lite | Video | CLI `grok_video`; live pricing; live picker "Grok", "Grok 1.5 Lite" (NEW, 1080p) | Only `xai/grok-imagine-video/v1.5/reference-to-video` is documented |
| U37 | MiniMax Hailuo 02, Hailuo 2.3 Fast, MiniMax H3 Max | Video | CLI `minimax_hailuo` variants; skill `minimax_h3_max`; live picker "MiniMax H3 Max" (768p); pricing | Only Hailuo 2.3 Standard and H3 are documented |
| U38 | Flux 3 video edit | Video | Skill `flux_3_video_edit` | No path |
| U39 | Kling video edit (CLI id) | Video | Skill `kling_video_edit`; live Edit Video tab | Ambiguous between `kling-video/o3/video-edit` and `kling-video/omni/video-edit`, both Live. Use those, never the CLI id |
| U40 | Kling Elements (create / list) | Video | Live "Elements On" and @-mentions; the docs' `elements` field; CLI `--kling_element_ids` | The docs accept account-owned element ids but document no endpoint to create or list them, so `elements` is hidden in v1 |
| U41 | Legacy site video models: Kling 2.1 / 2.1 Master, Wan 2.2 / 2.2 Fast, Wan 2.5 / 2.5 Fast, Seedance Pro / Pro Fast | Video | Live pricing; footer; live picker ("Wan 2.5", "Wan 2.2", "Seedance Pro") | No paths |
| U42 | Sora 2 (+ Presets, Upscale) | Video | Home footer | Site only |
| U43 | Lipsync Studio and avatar models (Higgsfield Speak 2.0, Kling Speak, Kling Lipsync, Infinite Talk, Sync Lipsync 3, Wan 2.5 Speak, Veo 3 w/audio, Kling Avatars 2.0) | Video | Live pricing; footer | Site only |
| U44 | Video background removal | Video | CLI `video_background_remover` | No path |
| U45 | Seed Audio 1.0 | Audio | Live Audio page default (Text to Speech, up to 3 voices/audios or an image, batch 1/4); CLI `seed_audio`; skill default audio | No audio endpoint in the docs or the console |
| U46 | ElevenLabs v4, v4 Turbo (both NEW), v3; Qwen Audio 3.0 TTS; MiniMax Speech 2.8 HD; Seed Speech | Audio | Live Audio model picker | Site only |
| U47 | Text to Speech engines (ElevenLabs, MiniMax, Seed Speech, Vibe Voice, Cozy Voice); Qwen audio TTS | Audio | CLI `text2speech_v2` (needs voice_id from `voices list`); skill `qwen_audio_tts` | No path; no voices API either |
| U48 | Inworld text-to-speech | Audio | CLI `inworld_text_to_speech` (113 voices) | 0 docs matches |
| U49 | Mirelo text-to-audio (SFX) | Audio | CLI `mirelo_text_to_audio` | 0 docs matches |
| U50 | Sonilo music | Audio | CLI `sonilo_music` | 0 docs matches |
| U51 | 3D generation (Image to 3D, Multi-Image to 3D, Text to 3D, 3D Objects, 3D Rigging) | 3D | CLI `image_to_3d`, `multi_image_to_3d`, `tripo_3d`, `sam_3_3d`, `3d_rigging` | The docs cover image and video only |
| U52 | Other CLI utility job types (autosprite, clipify, color_grading_lut, llm_text, sam_3_video, speech2text, video_deflicker) | Utility | CLI MODELS.md footer | Named only, with no schemas or paths |

### 6.3 Not in API (web-app, agent or CLI features with no public REST endpoint)

| # | Item | Surface | Named by | Why it is not an API model | Artifix approach |
|---|---|---|---|---|---|
| N1 | Image Auto (smart routing) | Image | CLI `image_auto`; skill; the live "Auto" selector | A router that picks a model from the prompt | Our own router over Live models, later |
| N2 | Voice Change, Translate (dubbing) | Audio | Live Audio tabs; CLI workflows `voice-change`, `dubbing` | CLI workflow chains, not catalog models | None in v1 |
| N3 | Reframe, Draw-to-Video | Video | CLI workflows `reframe`, `draw_to_video` | Workflow chains | None in v1 |
| N4 | Voices catalog and voice cloning | Audio | Live "Pick or clone a voice"; CLI `voices list/get` | No voices endpoint | None |
| N5 | Virality Predictor | Video (analysis) | CLI `brain_activity`; skill | Returns a text report, not media | None |
| N6 | Video Explainer | Video | CLI `video_explainer`, `explainer_video`; skill | CLI orchestration over Seed Audio and Gemini Omni (both Unverified) | None |
| N7 | Skill / CLI pipelines (product photoshoot, marketplace cards, brandkit, YouTube thumbnail, websites and games deploy, marketing-studio products and avatars) | App | Skills; CLI commands | Agent flows over CLI job sets (mostly GPT Image 2 and Recraft) | Presets over Live models, later |
| N8 | Web-app image tools: Edit Image, Inpaint, Soul Inpaint, Product Placement, Banana Placement, Multi Reference, Face Swap, Character Swap, Popcorn, Mixed Media | Image | Home footer; live picker (Face Swap, Character Swap, Multi Reference) | Named tools with no docs, template or CLI path | Approximate with Qwen Image 3 edit, Grok Image 2.0, Marketing Studio Image or Genjutsu object swap |
| N9 | Effects / viral presets | Video | Live /effects (Character / Location / Products slots) | No effect endpoints exist; Genjutsu Restyle presets are the only documented presets | Possibly Genjutsu restyle and object swap later |
| N10 | Supercomputer (agent) | App | Live nav | Agent product | None |
| N11 | Canvas, Edit (layers) | App | Live nav | Workspace features | Build ourselves later |
| N12 | Content Factory, AI Influencer studio, Photodump, Fashion Factory, AI Motion Designer | App | Live nav and footer | Web-app studios. The console's `higgsfield/ai-influencer` id is tracked separately as U18 | None in v1 |
| N13 | MCP, CLI, ChatGPT plugin, After Effects plugin, Reference Extension | App | Live nav and footer | Integrations over the job-set API | None |
| N14 | Community, Contests, Originals, Academy, Collab, Games | App | Live nav and footer | Platform and social features | Our own community feed later |
| N15 | Console workflow entries: `workflows/ads-studio`, `genjutsu`, `graphic-ads`, `marketplace-design`, `product-shots`, `cinema-studio-4-0` | App | Console catalog | Catalog cards whose `entry_points` are documented ids (`marketing-studio/image`, `higgsfield/ads-studio/v1.0`, `higgsfield/cinema-studio/4.0`, and the misspelled `higgsfiled/genjutsu/motion-transfer/v1.0`). They are not extra endpoints | Covered by the Live entries |

### 6.4 Build-plan checklist

| Build-plan item | Status | Evidence (short) | Artifix decision |
|---|---|---|---|
| Nano Banana family (Nano Banana, 2, 2 Lite, Pro, 2.1) | Unverified (U1–U5) | CLI and site only; CLI `nano_banana_2` = Pro | Out of the picker. For cartoon or illustration briefs, point users at Grok Image 2.0 or Recraft V4.1 |
| GPT Image (2, 2.5 Flare / Sunburst, 1.5) | Unverified (U6–U8) | Site default and skill default, but no REST path | Out. Marketing Studio Image 2.5 Flare / Sunburst are the closest Live models, under their own name |
| Seedream (4.0–5.0) | Unverified (U10) | CLI, skills and site only; the SDK example id is unconfirmed | Out |
| Flux Kontext | Unverified (U11) | CLI and site; the SDK example id is unconfirmed | Out (Flux 2 and Flux 3 are Template-only, §6.1) |
| Kling O1 Image | Unverified (U13) | CLI `kling_omni_image`; Kling Omni REST is video only | Out |
| Soul Cast / Soul Location | Unverified (U14, U15) | CLI only | Out |
| Cinema Studio image | Unverified (U19) | CLI `cinematic_studio_2_5` | Out |
| Cinema Studio video | **4.0 Live**; 3.0 / 3.5 / Video / V2 Unverified (U33) | `higgsfield/cinema-studio/4.0` documented | Ship 4.0 (entry 25) |
| Marketing Studio video | Unverified (U32) | CLI only; needs avatar and product asset APIs | Out; ads via Ads Studio and Marketing Studio Image |
| Veo | Unverified (U29) | CLI and site | Out |
| Gemini Omni Flash | Unverified (U30) | CLI and site | Out |
| Seedance 1.5 Pro (and the live-only Seedance 2.5 Draft) | Unverified (U31) | CLI and site; Draft is site-only | Out (2.0 and 2.5 are Live) |
| Upscale | Unverified (U24) | CLI utility names only | Out |
| Outpaint | Unverified (U25) | CLI only | Out |
| Background removal (image, video) | Unverified (U26, U44) | CLI only | Out |
| Audio models | Unverified (U45–U50) and Not in API (N2, N4) | No audio endpoint anywhere in the docs or the console | The Audio surface is visible (`docs/decisions.md` 13.21). Models appear once a verified audio endpoint exists, and native video sound ships now |
| Soul ID | **Live** (training) | `POST v1/custom-references` documented | v2 (brief §13; decisions 13.9) |
| Kling 4.0 | **Console-documented** (U27) | Official console model pages with a schema; no docs-site page | Import in Phase 4 and ship (decisions 13.10) |
| Genjutsu Lite | **Unverified** (U28) | Console ids `higgsfield/genjutsu-light/{motion-transfer,object-swap}/v1.0`; their console records carry `docs_enabled: false` (Phase 4 import, `docs/console-model-schemas.json` `unavailable`) | Not imported. Re-check with `pnpm schemas:console` before launch |

---

## 7. Pricing

### 7.1 What the docs publish

| Model | Documented price | Notes |
|---|---|---|
| Ads Studio (`higgsfield/ads-studio/v1.0`) | Illustrative ≈ **$0.084 per image**, plus token rates in USD per 1M tokens: text input 5.00, cached text input 1.25, text output 10.00, image input 8.00, cached image input 2.00, image output 30.00 | The initial charge is an estimate reconciled to actual rendering on completion. A batch costs the sum of its images (three images ≈ $0.252 at the illustrative rate). Concept preparation is not billed separately |
| Genjutsu Restyle (`higgsfield/genjutsu/restyle/v1.0`) | Approximate per **source-video second**: 480p **$0.318**, 720p **$0.681**, 1080p **$1.632** | Source length is rounded up to whole seconds after the 30 s trim (8.1 s bills as 9 s) |
| Z-Image Turbo (`z-image/turbo`) | No figure | `prompt_extend: true` uses the enhanced price tier |
| All models | No figure | `POST /estimate/{path}` with the same body returns `{"usd": "<string>"}` for the authenticated account (the docs' `0.094` is illustrative). Failed, nsfw and canceled-while-queued requests are not charged or are refunded. `GET /models/usage` returns unit, quantity, unit_price, cost and currency as analytics, not a billing record |

### 7.2 Price source per model

Every row in §3 says **"Console price list (pending owner access)"**, except Ads Studio and Genjutsu Restyle, which cite the docs figures above, and the Template-only rows, which have no price anywhere. "Pending owner access" means the account-specific price list. The public signed-out list below is not account-specific.

### 7.3 Public console snapshot (signed out, 2026-10-24)

- **Source:** `GET https://dash.higgsfield.ai/api/v2/pricing/models/?page=1&page_size=50`, an undocumented internal route used by open.higgsfield.ai/pricing (33 families, 89 modes).
- **Format:** USD, "current sale / list". These are sample configuration points the API returns, not a full price matrix.
- **Signed-in accounts may pay less:** the pricing FAQ mentions 15% off sale models after sign-up and up to 75% off on 3 picked models.
- **Seeds `model_pricing`** from the current (sale) column (decisions 13.13). `/estimate` guards each submit.
- **Raw files:** `docs/research/console-2026-10-24/`. It holds `pricing-p1.json`, `analysis.txt`, the catalog, filter and comparison pages, and the Kling 4.0 model record.

**Video, per output second** (Genjutsu: per source second):

| REST path(s) | Public rates |
|---|---|
| `higgsfield/genjutsu/{motion-transfer,object-swap}/v1.0` | 480p 0.159/0.318 · 720p 0.3405/0.681 · 1080p 0.816/1.632. The list prices equal the docs' Restyle figures |
| `bytedance/seedance-2.5/{text-to-video,image-to-video}` | 480p 0.144/0.2057 · 1080p 0.7961/1.1373 |
| `bytedance/seedance-2.5/{reference-to-video,video-edit,video-extend}` | 480p 0.1728/0.2468 · 1080p 0.9553/1.3647 |
| `bytedance/seedance-2.0/{text-to-video,image-to-video}` | 480p 0.0985/0.1407 · 4k 1.0887/1.5552 |
| `bytedance/seedance-2.0/reference-to-video` | 480p 0.1182/0.1688 · 4k 1.3064/1.8663 |
| `alibaba/wan-3.0-prime/{text-to-video,image-to-video,reference-to-video}` | 480p 0.0272/0.068 · 720p 0.056/0.14 · 1080p 0.112/0.28 |
| `alibaba/wan-3.0/{text-to-video,image-to-video,reference-to-video}` | 480p 0.02/0.05 · 720p 0.04/0.1 · 1080p 0.08/0.2 |
| `kling-video/v3.0/4k/{text-to-video,image-to-video}` | 0.21/0.42 (exact) |
| `kling-video/v3.0/pro/{text-to-video,image-to-video}` | 0.056/0.112 up to 0.084/0.168 |
| `kling-video/v3.0/std/text-to-video` | 0.042/0.084 (exact) |
| `kling-video/v3.0/std/image-to-video` | 0.042/0.084 up to 0.063/0.126 |
| `kling-video/v3.0-turbo/{text-to-video,image-to-video}` | 720p 0.056/0.112 · 1080p 0.07/0.14 |
| `kling-video/v3/motion-control/std` / `pro` | 0.063/0.126 / 0.084/0.168 |
| `kling-video/v2.6/pro/{text-to-video,image-to-video}` | 0.035/0.07 up to 0.07/0.14 |
| `kling-video/motion-control/std` / `pro` | 0.035/0.07 / 0.056/0.112 |
| `kling-video/v2.5-turbo/standard/image-to-video` | 720p 0.021/0.042 |
| `kling-video/v2.5-turbo/pro/{image-to-video,text-to-video}` | 1080p 0.035/0.07 |
| `kling-video/omni/{image-reference,first-last-frame}` | 0.042/0.084 up to 0.056/0.112 |
| `kling-video/omni/video-reference` | 0.063/0.126 up to 0.084/0.168 |
| `kling-video/omni/video-edit` | 0.063/0.126 |
| `kling-video/o3/first-last-frame` | 0.042/0.084 up to 0.056/0.112 |
| `kling-video/o3/image-reference` | 0.042/0.084 |
| `kling-video/o3/video-reference` | 0.063/0.126 up to 0.084/0.168 |
| `kling-video/o3/video-edit` | 0.063/0.126 |
| `higgsfield/cinema-studio/4.0` | 480p 0.2057 · 720p 0.4623 (no discount) |
| `minimax/hailuo-2.3/standard/{image-to-video,text-to-video}` | 0.0117/0.0467 (6 s) up to 0.014/0.056 (10 s) |
| `alibaba/happy-horse/{text-to-video,image-to-video,reference-to-video}` | 720p 0.07/0.14 · 1080p 0.14/0.28 |
| `alibaba/happy-horse/v1.1/{text-to-video,image-to-video,reference-to-video}` | 720p 0.07/0.14 · 1080p 0.09/0.18 |
| `minimax/h3/{text-to-video,image-to-video,reference-to-video}` | 2K 0.065/0.13 (exact) |
| `wan/v2.6/{text-to-video,image-to-video,reference-to-video}` | 720p 0.05/0.1 (i2v also 480p 0.05) · 1080p 0.075/0.15 |
| `wan/v2.7/{text-to-video,image-to-video,reference-to-video}` | 720p 0.05/0.1 · 1080p 0.075/0.15 |
| `pixverse/v6/{text-to-video,image-to-video}` | 1080p 0.0978/0.115 (exact) |
| `lightricks/ltx-2.5/{text-to-video,image-to-video}/fast` | 720p 0.09 · 1080p 0.13 · 2k 0.19 · 4k 0.30 |
| `lightricks/ltx-2.5/{text-to-video,image-to-video}/pro` | 720p 0.12 · 1080p 0.17 |
| `xai/grok-imagine-video/v1.5/reference-to-video` | 480p 0.08 up to 1080p 0.25 |

**Image, per image:**

| REST path(s) | Public rates |
|---|---|
| `marketing-studio/image` | 1k 0.0138/0.0162 · 4k 0.6136/0.7219 |
| `marketing-studio/image/{flare,sunburst}` | 1k 0.0107/0.0126 · 4k 0.6136/0.7219 |
| `xai/grok-imagine-image-2.0` | 1k 0.04 · 2k 0.08 |
| `higgsfield-ai/soul/standard` | 720p 0.0938 · 1080p 0.1875 |
| `higgsfield-ai/soul/v2/standard` | 720p 0.0032 · 1080p 0.0057 |
| `higgsfield/ads-studio/v1.0` | 2k 0.084 (matches the docs) |
| `ideogram/v4.0` | 0.03 |
| `alibaba/qwen-image-3/{text-to-image,edit}` | 1k 0.04 · 2k 0.075 |
| `recraft/v4.1/text-to-image`, `recraft/v4.1/utility/text-to-image` | 1k 0.035 |
| `recraft/v4.1/pro/text-to-image`, `recraft/v4.1/utility/pro/text-to-image` | 2k 0.21 |
| `z-image/turbo` | 0.015 (1k and 2k) |

- **Absent from the public list:** `higgsfield/genjutsu/restyle/v1.0`, `higgsfield-ai/soul/cinema`, Soul ID training and every Template-only path.
- **Present and Console-documented:** Kling 4.0, AI Influencer and Soul 2.0 image-to-image (§6.2, decisions 13.10), imported from `docs/console-model-schemas.json`. Genjutsu Lite has console records, but they are not docs-enabled, so it stays Unverified (U28).
- **Seedance billing formula** (console playground `pricing_description` for Seedance 2.5 text-to-video): billable tokens = ceil(height × width × (input video duration + generated duration) × 24 / 1024), at $0.0214 per 1,000 tokens (480p/720p) and $0.0234 (1080p). For 16:9 output with no input video that is ≈ $0.2056/s (480p), $0.4622 (720p) and $1.1372 (1080p) before discounts. These are close to Cinema Studio 4.0's public rates. Input video length counts, which matters for edit and extend.
- The pricing-comparison API's rates differ slightly from the pricing API (Seedance 2.5 text-to-video 0.1448 vs 0.144).

### 7.4 How Artifix charges

Decided in `docs/decisions.md` 13.13, which supersedes the earlier estimate-first plan.

**The price.** The brief's pure `priceFor(modelId, settings, media)` returns `credits = ceil(hfUsdCost × CREDIT_MARKUP / CREDIT_USD_VALUE)`.
- `hfUsdCost` comes from `model_pricing` rules, seeded from the current (sale) column of the public snapshot in §7.3. A rule can be per output second, per image, per source second (Genjutsu), or Seedance's video-token formula.
- The same function prices the Generate button, the picker's "from" prices and `submitGeneration`. The server recomputes the price and never trusts the client.

**The submit flow.**
1. Debit the credits and insert the generation in one MongoDB transaction (brief §7).
2. Guard with `POST /estimate/{REST path}`, using the exact body. If the estimate converts to more than `priceFor` plus 2%, refuse with `PRICE_CHANGED`, debit nothing, and alert the operator. If `/estimate` errors, `priceFor` stands.
3. Submit.
4. Refund through the ledger on `failed`, `nsfw` or `canceled`.
5. Reconcile monthly against invoices, not `/models/usage`.

**Overrides and refresh.** The owner can override rules in `/admin`. The snapshot is re-pulled before launch and whenever the guard fires.

### 7.5 What we need from the owner

1. **Account price list (optional since decisions 13.13):** the public list already seeds prices. If the account has special discounts, the owner can share the signed-in numbers to tighten margins: either the response of `/api/v2/pricing/models/?page=1&page_size=50` from the browser's network tab, or a CSV with endpointId, unit, resolution, duration or batch, and USD.
2. **Markup policy:** the credit-to-USD conversion, margin per surface, minimum charge, and rounding.
3. **Account access:** which of the 84 documented endpoints our key can call. One `POST /estimate/{path}` per endpoint with a minimal body answers this without generating anything. Priority checks: Soul Cinema and Genjutsu Restyle (both missing from the public list), Soul ID, Ads Studio.
4. **Template-only paths:** no owner action is needed. We check `flux-2-pro`, `blackforestlabs/flux-3/{text-to-video,image-to-video}`, `higgsfield-ai/dop/lite` and `bytedance/seedance-2.0/{fast,mini}/{text-to-video,image-to-video,reference-to-video}` ourselves in Phase 4, with `/estimate` and a schema source (decisions 13.11).
5. **Soul ID training cost** and the account's concurrent-training limit.
6. **Discounts:** whether the account has "pick 3 models" discounts or enterprise invoicing, and which models they apply to.

---

## 8. Open questions

**Access and availability**

1. Can our key call all 84 Live workflows? Especially Soul Cinema (the docs say it may be missing from model discovery) and Genjutsu Restyle (missing from the public list).
2. Do the five Template-only entries (10 paths) exist, and what are their real schemas?
3. When will the console-only ids be documented: Kling 4.0 (4 paths), Genjutsu Lite (2), AI Influencer and Soul 2.0 image-to-image? Until then they stay out, even though the console exposes an input schema for Kling 4.0.
4. Will Higgsfield document any audio endpoint (Seed Audio, TTS)? The response shape already allows `audio` / `audios[]`.

**Semantics the docs leave open**

5. Are Marketing Studio Image 2.5 Flare / Sunburst the same renderers as "GPT Image 2.5 Flare / Sunburst"? If so, can we market them that way?
6. How do Flare and Sunburst differ visually? What does Recraft "Utility" change? How does Wan 3.0 Prime differ from Wan 3.0? What does `adaptive` aspect mean on Wan 3.0?
7. Is there a cap on the summed multi-shot duration for Kling 3.0 and Kling O3? It is billed on the sum, and 6 × 15 s is schema-valid.
8. Do Kling tiers map to output resolution (std ≈ 720p, pro ≈ 1080p), as live pricing implies?
9. Kling O3 / Omni image-reference with no images (our prompt-only route): is it accepted, and what does it produce? What do the schema-only `first_frame_url` / `last_frame_url` on O3 image-reference do?
10. The live "Kling 3.0 Omni Edit" links to `model=kling-video-reference-o3`. Should our Kling O3 Edit entry use `video-reference` as well as, or instead of, `video-edit`?
11. Seedance 2.5 video-extend: is `duration` the added length or the total?
12. Grok Imagine Video 1.5: is `audio_url` accepted without `image_urls`?
13. MiniMax H3 reference: do video and audio share one 15 s budget?
14. Undocumented toggles: Hailuo `prompt_optimizer`, H3 `aigc_watermark`, Marketing Studio `moderation`, Kling O3 `shot_type`. What exactly do they do?
15. For schemas without `additionalProperties: false` (Kling, Wan 2.x/3.0, HappyHorse, Grok, Hailuo, Soul), are undeclared fields ignored or rejected? It decides whether template-style bodies would ever have worked.

**Product calls to confirm**

16. Soul 2.0 / Cinema / Standard resolution: should we label 720p / 1080p as "1.5K / 2K" like the live site and CLI?
17. Seedance 2.5 default resolution: REST 720p (our current default) or the live UI's 1080p?
18. Badges: is Kling 3.0's TOP badge (a judgement call) acceptable? Should Marketing Studio Image default to 2.5 Flare?
19. HappyHorse: the live blurb claims audio, but REST has no audio field. Is there sound in the output?
20. Ideogram: should the 4.0 entry carry a "4.5 on higgsfield.ai" caveat, or none?

**Soul ID and assets**

21. What photo guidance should we enforce? The docs accept 1–100 images; the skills recommend 5–20 face photos.
22. Is the concurrent-training limit for our account 2? Will `GET /v1/custom-references/list` (JS SDK only) be documented?
23. Kling elements: is there a documented way to create or list element ids for our account? Without one, `elements` stays hidden.
24. Uploads: does Higgsfield fetch Wan 3.0 MP3 and document references from our public R2 URLs without issue? They cannot go through the presigned upload.

---

## 9. Direct providers (decision 13.33)

Models Higgsfield's API does not offer, called directly with each provider's own optional server-side key. Ground truth: `docs/provider-model-schemas.json` (one record per workflow path, transcribed on **2026-10-25** from the official references listed in its `sources`). An unset key hides that provider's models everywhere.

### 9.1 Shipped (status Live)

| Catalog id | Surface / tabs | Provider model id | Workflow path → REST call | Docs |
|---|---|---|---|---|
| `nano-banana-2.1` | Image / Create, Edit | `gemini-nano-banana-2.1` | `google/gemini-nano-banana-2.1/interactions` → `POST /v1beta/interactions` (synchronous) | https://ai.google.dev/gemini-api/docs/image-generation, https://ai.google.dev/api/interactions-api |
| `nano-banana-pro` | Image / Create, Edit | `gemini-3-pro-image` | `google/gemini-3-pro-image/interactions` → `POST /v1beta/interactions` | same |
| `gpt-image-2` | Image / Create, Edit | `gpt-image-2` | `openai/gpt-image-2/images/generations` → `POST /v1/images/generations`; `…/images/edits` → `POST /v1/images/edits` (JSON `images[].image_url`) | https://developers.openai.com/api/reference/resources/images/methods/generate, …/edit |
| `elevenlabs-tts` | Audio / Create | `eleven_v4`, `eleven_v4_turbo`, `eleven_multilingual_v2`, `eleven_flash_v2_5` (setting) | `elevenlabs/text-to-speech` → `POST /v1/text-to-speech/{voice_id}`; voices from `GET /v2/voices` | https://api.elevenlabs.io/openapi.json, https://elevenlabs.io/docs/overview/models |
| `elevenlabs-sound-effects` | Audio / Create | `eleven_text_to_sound_v2` | `elevenlabs/sound-generation` → `POST /v1/sound-generation` | same |
| `seedream-5-pro` | Image / Create, Edit | `dola-seedream-5-0-pro-260628` | `byteplus/dola-seedream-5-0-pro-260628/images/generations` → `POST {BYTEPLUS_API_BASE_URL}/images/generations` (BytePlus ModelArk, synchronous, `b64_json`) | https://docs.byteplus.com/en/docs/ModelArk/1541523, https://docs.byteplus.com/en/docs/modelark/model-list |
| `seedream-5-flash` | Image / Create, Edit | `dola-seedream-5-0-flash-260915` | `byteplus/dola-seedream-5-0-flash-260915/images/generations` → same | same |
| `elevenlabs-music` | Audio / Create | `music_v2_5` | `elevenlabs/music` → `POST /v1/music?output_format=mp3_44100_128` | same, plus https://elevenlabs.io/docs/eleven-api/guides/cookbooks/music |

Settings (only documented fields and values; narrowings are ours and named):

- **Nano Banana 2.1 / Pro:** aspect ratio (unset = the model chooses; 10 of the reference enum's 14 values, without 1:8, 8:1, 1:4, 4:1), size 1K / 2K / 4K (no 512px on 2.1). References 10 (2.1, object-image cap) and 6 (Pro). Prompt capped at 4,000 characters (none documented). Sent with `store: false`.
- **GPT Image 2:** quality low / medium / high and the sizes 1024×1024, 1536×1024, 1024×1536 (the per-image price table's configurations; `auto` cannot be priced), and `moderation` auto / low, where low is mature-only like Marketing Studio Image's (lib/mature/gate.ts). Edits take 4 references (docs: 16). Prompt capped at 4,000 (docs: 32,000).
- **Seedream 5.0 Pro / Flash:** resolution 1K / 1.5K / 2K (default 2K; the docs' first method, with the aspect ratio described in the prompt; no aspect setting), up to 10 references, and the AI watermark (documented default on; ours off unless chosen). Pro routes references to an `edit` workflow (each reference after the first is billed $0.003). Prompt capped at 4,000 characters. Not offered: sequential generation, layer decomposition, transparent backgrounds.
- **ElevenLabs Speech:** voice (required, from the account's voice list), model, stability and similarity (omitted until set, so the voice's saved settings apply), seed. Text capped at 5,000 characters (docs: 10,000 for v4 and Multilingual v2, 40,000 for Flash v2.5).
- **Sound Effects:** duration 0.5–30 s (always sent: the price is per second), loop, prompt influence.
- **Music:** length 3–300 s (docs: 3 s–10 min), instrumental only. `seed` is left out (the reference says it cannot be combined with a prompt).

Refusals: Gemini HTTP 400 with code `safety` / `jailbreak` / `prohibited_content` / `blocklist`, OpenAI `moderation_blocked`, BytePlus 400 `InputTextSensitiveContentDetected` / `InputImageSensitiveContentDetected` / `OutputImageSensitiveContentDetected` (and variants) / `SensitiveContentDetected`, ElevenLabs Music `bad_prompt` / `bad_composition_plan` → our `nsfw` (free, refunded). ElevenLabs documents no moderation code for speech or sound effects.

### 9.2 Not shipped

| Model | Why |
|---|---|
| Veo 3.1 (`veo-3.1-generate-preview`, `-fast-`, `-lite-`) | Shut down on the Gemini API on 2026-10-22 (https://ai.google.dev/gemini-api/docs/video). The GA models (`veo-3.1-generate-001`, `veo-3.1-fast-generate-001`) are on the Gemini Enterprise Agent Platform, which needs a Google Cloud project, region and Cloud credentials, not a Gemini API key. |
| Gemini Omni Flash (`gemini-omni-1.1-flash`) | The Gemini API's recommended video model, but no duration control or clip length is documented and only 720p is priced (about $0.10/s), so a run cannot be priced up front. |
| Seedream 5.0 lite (`seedream-5-0-260128`; the pricing page says `seedream-5-0-lite-260128`), 4.5, 4.0 | Older or lighter Seedream models with other size rules (2K–4K); 5.0 Pro and Flash cover quality and speed. |
| Gemini 3.1 Flash Image ("Nano Banana 2"), 3.1 Flash Lite Image, 2.5 Flash Image | The guide recommends 2.1 over 3.1 Flash; 2.5 Flash Image is deprecated (shutdown 2026-10-02 on the pricing page). |

GPT Image 2.5 (`gpt-image-2.5-flare`, `gpt-image-2.5-sunburst`) ships since decision 13.36 as one entry with a Variant setting, priced with a token reserve: the guide's output-token calculator gives the output tokens exactly, the prompt and reference images are bounded, and the unused part is refunded from the reported `usage`. It needs OpenAI Organization Verification on the owner's account.

### 9.3 Verified against the docs vs needing a real key

- **BytePlus:** its docs pages render client-side; the content was read from the data embedded in https://docs.byteplus.com/en/docs/ModelArk/1541523 and the model-list, model-pricing and error-codes pages. Needs a real key: an activated model (ModelArk activates each model separately) and the lite model id (the two pages disagree).
- **From the docs:** endpoints, auth headers, request fields and enums, synchronous response shapes, refusal codes, prices.
- **Needs a real key:** the exact HTTP status of an OpenAI `moderation_blocked` (the guide gives the code, not the status); whether Gemini returns refusals as 400 for image models as the safety page says; the real token usage behind the allowances; ElevenLabs output content types (`audio/mpeg` per the reference); GPT Image needs a verified organization.
