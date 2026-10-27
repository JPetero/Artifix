# Direct providers vs Higgsfield's API: where Artifix should buy each model

**Checked 2026-10-27** from official pricing pages (decision 13.72). "Higgsfield" is Artifix's current cost: Higgsfield's API **sale** prices of 2026-10-24. A minus sign means buying direct is cheaper.

## The answer in one paragraph

Higgsfield's sale price is **half** of the makers' own list price for Kling, Wan and MiniMax H3, and a quarter of it for Hailuo 2.3. For those, Higgsfield is the cheapest source by far: stay. The one large saving is **Seedance through BytePlus ModelArk: 28–64% cheaper**, and Artifix already has a BytePlus account (Seedream). Small savings: Qwen Image 3 (non-pro) at Alibaba, PixVerse V6 without audio, Grok image at 2K Low. LTX, Ideogram, Recraft and Grok video cost the same direct.

## Risk to watch

Higgsfield's prices are a **sale**. If they go back to list (double for Kling and Wan), runs priced at the floor would cost more than they bring in. Artifix's estimate guard (13.13) checks Higgsfield's live price before every run and refuses a run that would cost more than its price (+2%) instead of losing money; the fix is then to re-seed prices (`pnpm db:seed:pricing` with a new snapshot). Check Higgsfield's prices monthly.

## Per model

| Model | Higgsfield (now) | Direct | Cheapest | Notes |
|---|---|---|---|---|
| Seedance 2.5 | $14.99 / M tokens | $10.70 / M (BytePlus) | **BytePlus, −29%** | 5 s 720p: $1.16 direct vs ≈$1.62 |
| Seedance 2.5 edit | $17.99 / M | $6.40 / M (with video input) | **BytePlus, −64%** | |
| Seedance 2.0 720p | $0.221 / s | $0.15 / s ($7 / M) | **BytePlus, −32%** | |
| Kling 2.5 / 2.6 / 3.0 / O3 / Omni / motion / edit | $0.035–0.07 / s | $0.07–0.168 / s | Higgsfield (direct +80–100%) | Kling sells prepaid packs only |
| Kling 4.0 | $0.1175 / s | $0.14 / s (preview) | Higgsfield | Early access by inquiry |
| Wan 2.6 / 2.7 / 3.0 / 3.0 Prime | $0.05–0.112 / s | $0.086–0.28 / s | Higgsfield (+44% to +150%) | |
| MiniMax H3 2K | $0.065 / s | $0.13 / s | Higgsfield | |
| Hailuo 2.3 768p | $0.0117 / s | $0.0467 / s | Higgsfield | |
| Qwen Image 3 (1K) | $0.04 | $0.025–0.04 | Alibaba (0 to −38%) | Non-pro model is the cheaper one |
| Z-Image Turbo | $0.015 | $0.0143–0.015 | ≈ equal | Or self-host free (open model) |
| PixVerse V6 1080p | $0.0978 / s | $0.080 (no audio) / $0.102 (audio) | Direct if no audio | |
| Grok image 2.0 2K | $0.08 | $0.06 Low / $0.08 Medium | Direct at Low | |
| LTX 2.5, Grok video 1.5, Ideogram 4, Recraft 4.1 | — | same price | Equal | |

## How to contact each provider

| Provider | Sign up / buy | Business and volume contact | Terms that matter |
|---|---|---|---|
| **BytePlus ModelArk** (Seedance) | BytePlus console (existing account). To activate Seedance: ≥ $30 credits as a verified Credits user, a ≥ $30 AI Savings Plan, or a ≥ $30 Seedance pack | "Contact sales" and live chat on docs.byteplus.com | Failed or moderated runs are free. Pricing: docs.byteplus.com/en/docs/modelark/model-pricing |
| **Kling** | kling.ai/dev, prepaid packs (trial $9.80–$98; standard from $700, 180 days) | Business Inquiry form on kling.ai/dev/pricing; enterprise@kling.ai | No sublicensing; your app must name Kling in its privacy policy; packs non-refundable |
| **Alibaba Model Studio** (Wan, Qwen, Z-Image) | Alibaba Cloud international account + real-name verification, activate Model Studio | alibabacloud.com/contact-sales; contact.us@alibabacloud.com | Free trial quota in Singapore (90 days) |
| **MiniMax** | platform.minimax.io, Recharge | contact@minimax.io | Credits may not be bought for resale; fees non-refundable |
| **Lightricks LTX** | Developer console, prepaid, no minimum | ltx.io/forms/ltx-contact-sales | Use inside your own service; no sublicensing |
| **PixVerse** | platform.pixverse.ai | api_business@pixverse.ai | Terms not reviewed |
| **xAI (Grok Imagine)** | Console billing, prepaid (auto top-up min $5) | sales@x.ai (invoicing) | Terms not reviewed |
| **Ideogram** | Stripe prepaid $1–300 | partnership@ideogram.ai | §2.3.3 forbids giving third parties access to the model; output must be credited to Ideogram |
| **Recraft** | Prepaid units (never expire) | help@recraft.ai | §8.5(viii) forbids reselling without written permission |

## What to say when you contact sales

> We run Artifix (artifix-studio.vercel.app), a creator studio that serves [model] to paying users through your API. We expect around [N] generations a month and growing. We'd like volume pricing or a partner rate, and confirmation that serving end users through our app is allowed under your terms. What do you need from us to start?

Ask every provider in writing whether **serving your users through Artifix** is allowed (Kling, MiniMax, Ideogram and Recraft have resale or sublicensing limits). Keep the answers.

## Plan

1. **Now:** move Seedance 2.0, 2.5 and 2.5 edit to BytePlus direct. You already have the account: top up ≥ $30 and activate Seedance, then Artifix adds the BytePlus route (needs BytePlus's Seedance API spec verified first: never invented parameters).
2. **Optional small wins:** Qwen Image 3 non-pro (Alibaba), PixVerse without audio, Grok image Low.
3. **Keep Higgsfield** for Kling, Wan, MiniMax and Hailuo while its sale lasts; re-check monthly.
4. **Biggest long-term lever:** run the open models (Z-Image, Qwen Image Edit, Wan 2.2, Qwen3-TTS) on Artifix's own GPUs for website customers.

Sources: the official pages named above, all read 2026-10-27; fal.ai prices recorded for comparison only.
