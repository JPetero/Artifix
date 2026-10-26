# Pricing vs Higgsfield (consumer site)

**Date:** 2026-10-25. **Decision:** docs/decisions.md 13.31. **Data:** `docs/research/higgsfield-consumer-prices.json` (Higgsfield's consumer prices, with sources), `docs/research/console-2026-10-24/pricing-p1.json` (our API cost). Generated from the code that prices runs (`lib/billing/price.ts`, `lib/billing/pricing-policy.ts`), with today's provisional plans (`lib/billing/plans.ts`).

> **Update 2026-10-26 (decision 13.63):** the floor now uses Paddle's real fee (5% + 50¢ per payment, checked on every offer) and a 15% minimum margin: about 199 credits per API dollar instead of 178.7. The tables below predate it; floor-bound prices are about 9% higher now, and 16 of the 21 referenced configurations cost more than Higgsfield's consumer price.

## The rule

- **Target:** our price is 70% of Higgsfield's consumer price for the same model and configuration: `ceil(0.7 × hfUsd / $0.01)` credits.
  - Higgsfield credits are converted at **$0.048333 per credit**: their mid-tier plan (Pro) billed monthly, $29 for 600 credits.
- **Floor:** never below `ceil(apiUsd × 1.05 / worstNetUsdPerCredit)`.
  - The worst net is the cheapest credit we sell: Ultra annual, $720 for 95,400 credits, so $0.0075472.
  - Then minus the 10% affiliate discount and the 10% commission, minus 3.5% card fees: $0.0075472 × 0.9 × (1 − 0.10 − 0.035) = **$0.0058755** per credit.
  - With the 5% minimum margin, that is **178.71 credits per API dollar**: $1.79 of list price per $1 of API cost.
- **Price:** `max(target, floor)`. A configuration without a Higgsfield price uses `CREDIT_MARKUP` (1.5) instead of the target, and the floor (always higher today) applies.

## Summary

- **Referenced models (16 of the 40 sold):** 36 reference configurations. Soul Cinema stays hidden (no API price).
  - **5 of 36 configurations are at the target.** They are in 3 models:
    - Wan 3.0 Prime 480p, 720p and 1080p. 720p and 1080p are exactly 30% under; 480p is 28% under after rounding up.
    - Hailuo 2.3, 28% under.
    - Soul 2.0 hits the target only nominally: 1 credit ($0.01) is our smallest price, and Higgsfield charges $0.0058.
  - **31 configurations are floor-bound.** At the floor we are between 2% under (Kling 2.5 Turbo Standard) and 13× above (Soul Standard) Higgsfield's consumer price. Most video models sit 30–110% above.
- **No reference (24 models):** priced at the floor (above the 1.5 markup). The site's public price table does not list them.
- **Why so few:** for most video models (Seedance 2.5 and 2.0, Kling 3.0 / O3 / Omni, Grok Video, Wan 2.6), Higgsfield's consumer price is at or below its own API price. Their consumer credits are subsidized; the API sale prices are not. Being 30% under them means selling below our API cost, which the floor forbids. To hit the target, a configuration needs a consumer price of at least 2.55× its API cost today.

## What would let more models hit the target

The floor falls when the cheapest credit we sell is worth more, or when less of it goes to discounts. `plans.ts` is unchanged; these are recommendations.

| Change | Floor (credits per API $) | Configurations at target |
| - | - | - |
| Today (annual 20% off, volume bonus up to 6%, affiliate 10% + 10%) | 178.7 | 5 / 36 |
| Annual discount 10% instead of 20% | 158.9 | 6 / 36 (+ Wan 3.0 480p) |
| Annual 10% and no volume bonus (every plan $1 = 100 credits) | 149.9 | 8 / 36 (+ all of Wan 3.0) |
| No annual discount and no bonus (every credit sells at $0.01), affiliates as today | 134.9 | 8 / 36 |
| Every credit at $0.01 and no affiliate cut (card fees only) | 108.8 | 12 / 36 (+ Kling 2.5 Turbo, Kling O3 Pro, Kling Omni Pro) |

Recommendations, in order of effect:

1. **Smaller annual and volume discounts.** Annual 10% off with no volume bonus brings Wan 3.0 to the target, with no change elsewhere. Today the annual Ultra plan, not the monthly plans, sets the floor for every model.
2. **Fund the affiliate program from one cut, not two.** For example, 10% commission with no customer discount, or 5% + 5%. The stacked 10% + 10% alone raises the floor by about 24%.
3. **Lower API cost.** No plan change gets Seedance, Kling 3.0, Grok Video or Wan 2.6 under Higgsfield, because their consumer prices are below the API list price. Account (volume) prices from Higgsfield, which the console hints at, are the only route. Every API discount lowers the floor one for one.
4. **Keep the floor.** Without it, Seedance 2.5 1080p 5 s would sell at 271 credits ($2.71) against a $3.98 API cost.

## Referenced configurations

API cost is for the first matching workflow (image-to-video where a model has both: Kling 3.0 Standard text-to-video costs $0.21, floor 38). "vs Higgsfield" compares our price in USD with theirs.

| Model | Configuration | Higgsfield consumer | 70% target (credits) | API cost | Floor (credits) | Our price (credits) | vs Higgsfield | Status |
| - | - | - | - | - | - | - | - | - |
| Soul 2.0 | resolution 720p | 0.12 cr = $0.0058 | 1 | $0.0032 | 1 | 1 ($0.0100) | 72% above | at target, but 1 credit is the minimum: above Higgsfield |
| Soul Standard | resolution 720p | 0.25 cr = $0.0121 | 1 | $0.0938 | 17 | 17 ($0.170) | 1307% above | floor-bound |
| Seedance 2.5 | resolution 480p, 5 s (text-to-video, image-to-video) | 15 cr = $0.725 | 51 | $0.720 | 129 | 129 ($1.290) | 78% above | floor-bound |
| Seedance 2.5 | resolution 720p, 5 s (text-to-video, image-to-video) | 35 cr = $1.692 | 119 | $1.619 | 290 | 290 ($2.900) | 71% above | floor-bound |
| Seedance 2.5 | resolution 1080p, 5 s (text-to-video, image-to-video) | 80 cr = $3.867 | 271 | $3.981 | 712 | 712 ($7.120) | 84% above | floor-bound |
| Seedance 2.0 | resolution 720p, 5 s (text-to-video, image-to-video) | 22 cr = $1.063 | 75 | $1.107 | 198 | 198 ($1.980) | 86% above | floor-bound |
| Seedance 2.0 | resolution 1080p, 5 s (text-to-video, image-to-video) | 60 cr = $2.900 | 203 | $2.491 | 446 | 446 ($4.460) | 54% above | floor-bound |
| Seedance 2.0 | resolution 4k, 5 s (text-to-video, image-to-video) | 110 cr = $5.317 | 373 | $5.444 | 973 | 973 ($9.730) | 83% above | floor-bound |
| Kling 3.0 | tier std, 5 s | 7 cr = $0.338 | 24 | $0.315 | 57 | 57 ($0.570) | 68% above | floor-bound |
| Kling 3.0 | tier pro, 5 s | 8 cr = $0.387 | 28 | $0.420 | 76 | 76 ($0.760) | 97% above | floor-bound |
| Kling 3.0 | tier 4k, 5 s | 30 cr = $1.450 | 102 | $1.050 | 188 | 188 ($1.880) | 30% above | floor-bound |
| Kling 2.6 | sound true, 5 s | 10 cr = $0.483 | 34 | $0.350 | 63 | 63 ($0.630) | 30% above | floor-bound |
| Kling 2.6 | sound false, 5 s | 5 cr = $0.242 | 17 | $0.350 | 63 | 63 ($0.630) | 161% above | floor-bound |
| Kling 2.5 Turbo | tier standard, 5 s | 4 cr = $0.193 | 14 | $0.105 | 19 | 19 ($0.190) | 2% under | floor-bound |
| Kling 2.5 Turbo | tier pro, 5 s | 6 cr = $0.290 | 21 | $0.175 | 32 | 32 ($0.320) | 10% above | floor-bound |
| Kling 3.0 Motion Control | tier std, 5 s | 7 cr = $0.338 | 24 | $0.315 | 57 | 57 ($0.570) | 68% above | floor-bound |
| Kling 3.0 Motion Control | tier pro, 5 s | 12 cr = $0.580 | 41 | $0.420 | 76 | 76 ($0.760) | 31% above | floor-bound |
| Kling 2.6 Motion Control | tier std, 5 s | 5 cr = $0.242 | 17 | $0.175 | 32 | 32 ($0.320) | 32% above | floor-bound |
| Kling 2.6 Motion Control | tier pro, 5 s | 7 cr = $0.338 | 24 | $0.280 | 51 | 51 ($0.510) | 51% above | floor-bound |
| Kling O3 | quality std, 5 s (image-reference, prompt-only) | 5 cr = $0.242 | 17 | $0.210 | 38 | 38 ($0.380) | 57% above | floor-bound |
| Kling O3 | quality pro, 5 s (image-reference, prompt-only) | 7 cr = $0.338 | 24 | $0.210 | 38 | 38 ($0.380) | 12% above | floor-bound |
| Kling O3 | quality std, 5 s (first-last-frame) | 5 cr = $0.242 | 17 | $0.280 | 51 | 51 ($0.510) | 111% above | floor-bound |
| Kling O3 | quality pro, 5 s (first-last-frame) | 6 cr = $0.290 | 21 | $0.280 | 51 | 51 ($0.510) | 76% above | floor-bound |
| Kling Omni | quality std, 5 s (first-last-frame, image-reference, prompt-only) | 7 cr = $0.338 | 24 | $0.280 | 51 | 51 ($0.510) | 51% above | floor-bound |
| Kling Omni | quality pro, 5 s (first-last-frame, image-reference, prompt-only) | 10 cr = $0.483 | 34 | $0.280 | 51 | 51 ($0.510) | 6% above | floor-bound |
| Wan 3.0 | resolution 480p, 5 s | 5 cr = $0.242 | 17 | $0.100 | 18 | 18 ($0.180) | 26% under | floor-bound |
| Wan 3.0 | resolution 720p, 5 s | 8.75 cr = $0.423 | 30 | $0.200 | 36 | 36 ($0.360) | 15% under | floor-bound |
| Wan 3.0 | resolution 1080p, 5 s | 17.5 cr = $0.846 | 60 | $0.400 | 72 | 72 ($0.720) | 15% under | floor-bound |
| Wan 3.0 Prime | resolution 480p, 5 s | 7.5 cr = $0.362 | 26 | $0.136 | 25 | 26 ($0.260) | 28% under | at target (rounding up costs 2 points) |
| Wan 3.0 Prime | resolution 720p, 5 s | 15 cr = $0.725 | 51 | $0.280 | 51 | 51 ($0.510) | 30% under | **30% under** |
| Wan 3.0 Prime | resolution 1080p, 5 s | 30 cr = $1.450 | 102 | $0.560 | 101 | 102 ($1.020) | 30% under | **30% under** |
| Wan 2.6 | resolution 480p, 5 s | 5 cr = $0.242 | 17 | $0.250 | 45 | 45 ($0.450) | 86% above | floor-bound |
| Wan 2.6 | resolution 720p, 5 s | 7 cr = $0.338 | 24 | $0.250 | 45 | 45 ($0.450) | 33% above | floor-bound |
| Wan 2.6 | resolution 1080p, 5 s | 10 cr = $0.483 | 34 | $0.375 | 68 | 68 ($0.680) | 41% above | floor-bound |
| Grok Imagine Video 1.5 | resolution 480p, 5 s | 7 cr = $0.338 | 24 | $0.400 | 72 | 72 ($0.720) | 113% above | floor-bound |
| Hailuo 2.3 | default, 6 s | 6 cr = $0.290 | 21 | $0.0702 | 13 | 21 ($0.210) | 28% under | at target (rounding up costs 2 points) |
Not referenced: Seedance 2.5 reference-to-video and extend, Seedance 2.0 480p and reference-to-video, Kling O3 4K and video-reference, Kling Omni video-reference, Soul 2.0 and Soul Standard 1080p, and Grok Imagine Video 720p and 1080p. These are priced at the floor.

## Models with no Higgsfield reference (priced at the floor)

The cheapest configuration of each ("from" in the picker). The markup price, `ceil(apiUsd × 150)`, is always below the floor.

| Model | API cost | Floor (credits) | Our price (credits) |
| - | - | - | - |
| Soul 2.0 Image to Image | $0.0032 | 1 | 1 ($0.0100) |
| AI Influencer | $0.0500 | 9 | 9 ($0.0900) |
| Marketing Studio Image | $0.0107 | 2 | 2 ($0.0200) |
| Ads Studio | $0.0840 | 16 | 16 ($0.160) |
| Grok Image 2.0 | $0.0400 | 8 | 8 ($0.0800) |
| Ideogram 4.0 | $0.0300 | 6 | 6 ($0.0600) |
| Qwen Image 3 | $0.0400 | 8 | 8 ($0.0800) |
| Recraft V4.1 | $0.0350 | 7 | 7 ($0.0700) |
| Recraft V4.1 Utility | $0.0350 | 7 | 7 ($0.0700) |
| Seedance 2.5 Edit | $1.382 | 248 | 248 ($2.480) |
| Kling O3 Edit | $0.189 | 34 | 34 ($0.340) |
| Z-Image Turbo | $0.0150 | 3 | 3 ($0.0300) |
| Kling Omni Edit | $0.189 | 34 | 34 ($0.340) |
| Kling 4.0 | $0.141 | 26 | 26 ($0.260) |
| Kling 3.0 Turbo | $0.168 | 31 | 31 ($0.310) |
| Wan 2.7 | $0.100 | 18 | 18 ($0.180) |
| HappyHorse 1.1 | $0.140 | 26 | 26 ($0.260) |
| Happy Horse 1.0 | $0.140 | 26 | 26 ($0.260) |
| Cinema Studio 4.0 | $0.823 | 148 | 148 ($1.480) |
| MiniMax H3 | $0.325 | 59 | 59 ($0.590) |
| LTX-2.5 Fast | $0.540 | 97 | 97 ($0.970) |
| LTX-2.5 Pro | $0.720 | 129 | 129 ($1.290) |
| PixVerse V6 | $0.0978 | 18 | 18 ($0.180) |
| Genjutsu | $0.636 | 114 | 114 ($1.140) |

## Direct providers (decision 13.33)

Google (Nano Banana), OpenAI (GPT Image), ElevenLabs and BytePlus ModelArk (Seedream) are priced from their own pricing pages (2026-10-25; rates, allowances and URLs in `docs/provider-model-schemas.json`, rules in `lib/billing/provider-pricing.ts`), under the same policy: 70% of Higgsfield's consumer price where its table lists the model (Nano Banana Pro, GPT Image, Seedream), else `CREDIT_MARKUP`, and never below the floor (178.71 credits per API dollar). "API cost" is the provider's list price plus our per-run allowance for token-billed parts the pages do not tie to one request (prompt, references, thinking). Every configuration is floor-bound except Seedream 5.0 Flash (at the target) and a 5 s sound effect (markup). Higgsfield sells Nano Banana Pro and GPT Image below the provider's own API price, so the 30%-under target is out of reach for them, as for most video models.

| Model | Configuration | Higgsfield consumer | 70% target (credits) | API cost | Floor (credits) | Our price (credits) | Status |
| - | - | - | - | - | - | - | - |
| Nano Banana 2.1 | 1K | not listed | 9 (markup) | $0.0536 | 10 | 10 | floor-bound |
| Nano Banana 2.1 | 2K | not listed | 11 (markup) | $0.0704 | 13 | 13 | floor-bound |
| Nano Banana 2.1 | 4K | not listed | 20 (markup) | $0.133 | 24 | 24 | floor-bound |
| Nano Banana Pro | 1K or 2K | 2 cr = $0.0967 | 7 | $0.174 | 32 | 32 | floor-bound (Higgsfield charges 28% less than Google's own $0.134 list price) |
| Nano Banana Pro | 4K | 4 cr = $0.193 | 14 | $0.28 | 51 | 51 | floor-bound |
| GPT Image 2 | generate low, any size | 1 cr = $0.0483 | 4 | $0.025–0.026 | 5 | 5 | floor-bound |
| GPT Image 2 | generate medium 1024×1024 / 1536×1024 | 1 cr = $0.0483 | 4 | $0.073 / $0.061 | 14 / 11 | 14 / 11 | floor-bound |
| GPT Image 2 | generate high 1024×1024 / 1536×1024 | 1 cr = $0.0483 | 4 | $0.231 / $0.185 | 42 / 34 | 42 / 34 | floor-bound |
| GPT Image 2 | edit low / medium / high, 1024×1024 | 1 cr = $0.0483 | 4 | $0.066 / $0.113 / $0.271 | 12 / 21 / 49 | 12 / 21 / 49 | floor-bound |
| GPT Image 2.5 (token reserve, decision 13.36) | generate 1024×1024 low / medium / high / xhigh / max, 100-character prompt: reserve → typical settled | 1 cr = $0.0483 (no 2.5 row; the version-less GPT Image row) | 4 | reserve $0.0115 / $0.0188 / $0.0583 / $0.0993 / $0.2164; settled $0.0061 / $0.0133 / $0.0529 / $0.0938 / $0.2109 | 4 / 4 / 11 / 18 / 39 reserved → 4 / 4 / 10 / 17 / 38 charged | 4 / 4 / 11 / 18 / 39 | low and medium at the target; high and above floor-bound. The unused reserve is refunded on completion; a reference image reserves 8,000 tokens ($0.064) and typically uses far less |
| ElevenLabs Speech | v4 or Multilingual v2, per 1,000 characters | not listed | 12 (markup) | $0.08 | 15 | 15 | floor-bound |
| ElevenLabs Speech | v4 Turbo or Flash v2.5, per 1,000 characters | not listed | 6 (markup) | $0.04 | 8 | 8 | floor-bound |
| ElevenLabs Sound Effects | 5 s / 30 s | not listed | 2 / 9 (markup) | $0.01 / $0.06 | 2 / 11 | 2 / 11 | markup / floor-bound |
| ElevenLabs Music | 30 s / 3 min | not listed | 12 / 68 (markup) | $0.075 / $0.45 | 14 / 81 | 14 / 81 | floor-bound |
| Seedream 5.0 Pro | generate 1K or 1.5K / 2K | 1 cr = $0.0483 | 4 | $0.045 / $0.09 | 9 / 17 | 9 / 17 | floor-bound |
| Seedream 5.0 Pro | edit 1K or 1.5K / 2K | 1 cr = $0.0483 | 4 | $0.072 / $0.117 | 13 / 21 | 13 / 21 | floor-bound |
| Seedream 5.0 Flash | any size, with or without references | 1 cr = $0.0483 | 4 | $0.018 | 4 | 4 | at target (30% under Higgsfield) |

Notes:

- Higgsfield's "Seedream 1 credit/image" names no version or size either; it is applied to both Seedream 5.0 entries. Seedream 5.0 Pro bills $0.003 for each reference after the first, so its edit workflow carries a $0.027 allowance (up to 9 billable references).
- Higgsfield's "GPT Image 1 credit/image" names no version, quality or size; it is applied to every GPT Image 2 configuration. Its "Nano Banana 2" row is gemini-3.1-flash-image, not 2.1, so Nano Banana 2.1 has no reference.
- Speech is billed per character of the prompt (a new `per_character` rule): the Generate button prices the text as typed, and the server charges the trimmed prompt's length.
- The allowances (Nano Banana 2.1 $0.02, Pro $0.04, GPT Image generate $0.02, edit $0.06 per run) are assumptions to check against the usage a real key reports; an owner override in `/admin` replaces any rule.
