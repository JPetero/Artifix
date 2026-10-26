# Artifix: build status and open work

## Free-tier launch (2026-10-26)

**Live:** https://artifix-studio.vercel.app builds with full production validation (commit 654df18). Verified: pages 200, Google is the sign-in provider, `/media/u/…` answers 302 to a signed B2 URL, the Paddle webhook refuses unsigned posts (400), the cron refuses calls without its secret (401), `/admin` redirects signed-out visitors to /login. Database: the production build (048bbce) created 51 indexes, 50 model prices and 13 effects (decision 13.51). Admin 2FA: done 2026-10-26 (peterojosh@gmail.com is admin with an authenticator on the live site; the bootstrap used a 6-hour temporary Atlas login, deleted right after). Sandbox purchase: verified 2026-10-26 (Starter yearly, txn_01m5v89h5m93sm5k5mkd3c6npf with test card 4242; subscription.created, subscription.activated and transaction.completed delivered to /api/webhooks/paddle on the first attempt; the owner saw the credits on the live site).

**Local engine on the live site:** not possible as built. Local GPU mode is off in production and keeps jobs and outputs on local disk (13.41). Options: (a) private remote access to the PC's own Artifix (Tailscale, free) for the owner; (b) a PC worker that pulls jobs from the live database and uploads results to B2 (the same piece the customer installer needs).

The owner created accounts for Vercel, Backblaze B2 and Google Cloud (signed in, in the browser pane); MongoDB Atlas is not added yet. Vercel project `artifix-studio` (team `artifix2`) deploys `main`; 20 non-secret settings are in, including `SKIP_ENV_VALIDATION=1` and `ENABLE_EXPERIMENTAL_COREPACK=1`. Check the latest deployment's build first (commit `571f9b8` fixed the Hobby cron limit).

1. **MongoDB:** done. Atlas `Artifix-Database` is connected to the project and `MONGODB_URI` is set.
2. **Storage (Backblaze B2):** done. Private bucket `artifix-studio-media` (us-east-005), key `artifix-vercel` limited to it (read/write), CORS set by S3 PutBucketCors (GET/PUT/HEAD from artifix-studio.vercel.app and localhost:3000). Verified: preflight, presigned PUT, signed GET, unsigned GET refused (401). Values are in `.env.vercel`.
3. **Google sign-in:** done. Project `artifix-studio`, consent screen published (In production, basic scopes, no logo so no verification), web client "Artifix web" with redirect URIs for artifix-studio.vercel.app and localhost:3000. ID and secret are in the gitignored `.env.vercel`.
4. **Secrets:** done. All of `.env.vercel` is in Vercel Production (imported with the Vercel CLI; NEXT_PUBLIC_* and storage locations as config, the rest as secrets). `SKIP_ENV_VALIDATION` is removed from Production (Preview keeps it, without production secrets).
5. **Paddle sandbox:** done except the test purchase. Domain `artifix-studio.vercel.app` is "Checkout approved" (Apple Pay file optional); default payment link is `https://artifix-studio.vercel.app/account/billing`; notification destination `ntfset_01m5tszqyp9n4mn3q6pmwc4zg3` (11 events, created via the API) with its secret in `.env.vercel`. After deploy: buy the small pack with a test card.
6. **Admin:** `pnpm admin:2fa-bootstrap peterojosh@gmail.com` against the Atlas URI, then enroll Google Authenticator on the live site.

## Open for business: what is left (2026-10-26)

The site is live in **test mode**: sign-in, admin 2FA, storage and the Paddle sandbox work; no real money moves, and generation needs a provider balance.

1. **Paddle live account (owner only):** sign up at vendors.paddle.com and pass business verification (identity, business details, website review of the pricing, terms, privacy and refund pages). Then `pnpm paddle:catalog --live`, a live notification destination, and swap `PADDLE_ENV=production`, `PADDLE_API_KEY`, `NEXT_PUBLIC_PADDLE_CLIENT_TOKEN`, `PADDLE_WEBHOOK_SECRET` and the nine `PADDLE_PRICE_*` in Vercel Production.
2. **Generation provider balance:** the site's /image, /video and /audio call Higgsfield (`HF_CREDENTIALS`, balance 0 today). Without a balance every generation fails, so paying customers would get nothing.
3. **Sandbox test purchase:** done 2026-10-26; checkout, webhooks and credits work on the live site.
3a. **Pricing:** approved and final (decision 13.63): Paddle's 5% + 50¢ modelled, 15% minimum margin, purchasing-power country prices pushed to the sandbox. `pnpm paddle:catalog --live` copies the same prices and country prices to the live account in one run.
4. **Optional:** the domain artifixstudio.com (APP_URL, Google redirect URI, Paddle domain, B2 CORS), email sign-in (Resend), the Discord icon upload.

## MiniMax H3 (owner request, keep on the list)

- **What:** MiniMax H3 video (the owner rates it near Seedance 2.5). Open weights: a 33B dense model plus a Qwen3-VL-32B encoder; 4–15 s at 24 fps, 768 px short side.
- **Local (built, decision 13.53):** the studio has H3 text-to-video, image-to-video and H3 long-form, using ComfyUI's official local workflow, with sound and the 1080p upscale. Not run yet: the four model files (about 40 GB, docs/local-gpu.md) are not downloaded. On the RTX 4060 + 16 GB RAM the weights stream from disk (hours per clip); 64 GB RAM or a 24–32 GB GPU makes it practical.
- **License (MiniMax H3 Community License):** commercial use is allowed **except in the EU, UK, US and South Korea**; products must show "MiniMax H3" prominently; companies over $20M yearly revenue need permission; hosted services must bind users to its acceptable-use terms.
- **Plan:** a paid "MiniMax H3" video option on the site through fal.ai (`minimax/h3/image-to-video`, `minimax/h3-max/text-to-video`; about $0.05–0.16 per second by resolution), priced in credits with margin, hidden for visitors from the excluded countries (Vercel's IP-country header) and labelled "MiniMax H3". Needs a funded fal.ai account and its key (`FAL_KEY`), plus fal's request schema verified from its docs before any code (AGENTS.md: never invent parameters).

## Local quality (2026-10-26)
- RealVisXL V5 with the new defaults gives photographic portraits (32 s at 832×1216 on the RTX 4060). Wan 2.2 5B (720p) is installed and checksum-verified; the test clip is in Downloads ("video-WAN22-720p-after.mp4") once rendered.
- **Owner ask still open:** "Doll Factory-level" consistent AI models and 1080p videos of 10–15+ minutes. Plan:
  - **Consistency:** train one character LoRA per AI model (OneTrainer or kohya_ss, SDXL LoRA fits 8 GB), use it in images and as start frames for Wan 2.2 image-to-video. IP-Adapter FaceID / InstantID depend on InsightFace (non-commercial), so a LoRA is the commercial route.
  - **1080p:** render 720p, then upscale each clip (Real-ESRGAN x4 via ComfyUI's built-in `ImageUpscaleWithModel` and ffmpeg, or ComfyUI-VideoHelperSuite batches), with optional RIFE interpolation.
  - **Length:** long-form already chains 5 s clips from the last frame. A 15-minute video is ~180 clips, about 60 h on the 4060 (overnight batches), or a rented 24–48 GB GPU via `LOCAL_GPU_URL`.

Last updated 2026-10-26. Decisions live in `docs/decisions.md` (§13 wins). This file tracks what is done and what is next.

## Done
- **Phases 0–7.** Research; scaffold; magic-link auth; generation core (webhooks, reconciler, storage); full catalog incl. direct providers (Google Nano Banana, OpenAI GPT Image 2, BytePlus Seedream 5, ElevenLabs speech, sound effects and music); credits/billing (Paddle Billing since 2026-10-26, decision 13.39); admin; affiliates and payouts; studios; mature-content permission; pricing policy (30% under Higgsfield, never at a loss); accessibility at 100.
- **Git.** Private repo `github.com/JPetero/Artifix`, branch `main`.
- **Hosting (2026-10-26).** Vercel Hobby project `artifix-studio` (team `artifix2`), imported from `main` with the non-secret settings; target address `https://artifix-studio.vercel.app`. Still to connect: MongoDB Atlas, S3-compatible storage, Google sign-in, the Paddle webhook (decision 13.48).
- **Local-only owner tools (2026-10-26, decision 13.44).** The AI OFM engine, clipper and movie creator use no paid API unless `LOCAL_TOOLS_PAID_APIS=1`. Installed on the owner's PC under `C:\Users\josia\AI`: ComfyUI v0.42.1 (`start-comfyui.bat`, dynamic VRAM + RAM cache), SDXL base 1.0, ffmpeg 9.0.2 (winget), Python 3.12 + `clipper-venv` (faster-whisper 1.2.1 with CUDA wheels, PyAV 14.2 pinned, piper-tts 1.8) and 4 commercial-safe Piper voices. **Verified for real:** an SDXL image in 39.5 s with the visible AI label; the clipper on a 2-minute talk (14 s transcription on CUDA, 3 ranked clips, 9:16 with word-by-word captions sized to the safe zone). A local movie (2 Wan 2.1 1.3B shots at 480p, last-frame continuation, Piper narration, burned captions) rendered end to end in about 20 minutes (~20 s per sampling step on the 4060); it needs the ComfyUI-VideoHelperSuite custom node (installed 2026-10-26).
- **Paddle catalog command.** `pnpm paddle:catalog --write` creates the 9 prices with their country prices (`lib/billing/regional.ts`) in the sandbox and writes the ids; waiting on the owner's sandbox API key and client token.
- **Prices (decision 13.45, provisional):** Starter $8.99 / 900 credits, Plus $26.99 / 2,780, Ultra $71.99 / 7,630 (yearly 20% off), the same price per credit as before. Philippines Starter USD 8.49 ≈ ₱500; UK/EU/AU/CA in local currency; India/Brazil/Türkiye discounts only where the no-loss guard allows. Proposed, not built: a "Local Studio" license for the local tools (owner to decide the model and price).
- **Hardware tiers (13.45):** the AI OFM engine, clipper and movie creator detect the PC (GPU, VRAM, RAM, CPU) and adapt; CPU-only PCs work with a plain speed note.
- **Visual pass (2026-10-26).** A full-bleed Explore hero over a drawn night scene: static SVG, with the motion on separate transform/opacity layers (SVG blur filters made scrolling repaint). Also the hero card row, model ticker, hover glow cards, coloured tool cards, the Generate shine and animated stand-in art. The `explore.hero.backdrop` slot (a 16:9 video in `pnpm media:showcase`) replaces the scene once real media exists. Reduced motion stops every loop.

## In progress
- **Phase 8:** security audit, Playwright E2E, deploy docs (`docs/deploy.md`, `docs/runbook.md`).
- **Phase 8 additions:**
  - admin 2FA gating the whole sign-in (Google Authenticator, bootstrap code, recovery codes);
  - SMS lockout recovery via Twilio with a 24 h delay (phones only in env `ADMIN_RECOVERY_PHONES`);
  - support role (`SUPPORT_EMAILS`, 2FA, limited admin);
  - `OWNER_RECOVERY_EMAIL`;
  - /support page;
  - GPT Image 2.5 with reserve-then-settle token pricing.

## Owner priority (2026-10-25: about 12% of budget left, plan ends in 2 days)
1. Phase 8.
2. Paddle.
3. AI clipper.
4. Local GPU mode with long-form (stitched clips).

**Updated 2026-10-26 by the owner:** Paddle → WaveSpeed (mature provider, verify its terms first) → AI clipper → Local GPU.

The movie generator is a future update (an admin-lean version is done, decision 13.43). Anything that doesn't fit gets a full build spec.

## Next, in order
1. **Done 2026-10-26: Paddle replaces Stripe** (decision 13.39). Checkout (server-made transactions opened with Paddle.js), plan switches, the customer portal, the signed webhook `/api/webhooks/paddle`, affiliate discounts and commissions, refunds and chargebacks are on Paddle Billing; Stripe and the Stripe Connect payout method are removed (payouts: PayPal / Wise / GCash via Xendit). Ledger, buckets and plans unchanged. Verified with unit tests and signed test events only: **the first sandbox run-through (docs/deploy.md "Paddle checklist" step 8) is still to do**, and the mature feature stays off (`MATURE_CONTENT_ENABLED` unset) for Paddle's review. Still open from the original item: ID and age verification (below).
2. **Commit, push, launch.** The owner creates accounts and keys per `docs/deploy.md` and imports the repo into Vercel. We E2E-test a preview, then promote.
3. **AI editor/clipper.** Admin-local path **done 2026-10-26 (decision 13.42)**: `/admin/clipper` (upload or Drive/Dropbox/direct link, faster-whisper, OpenAI or heuristic highlights, 9:16 + word-by-word ASS captions, batch render + ZIP). Owner: install Python + faster-whisper per docs/local-gpu.md §10. Still to build: path B (Shotstack for site users, credits) per docs/specs/ai-clipper.md.
   - Inputs: upload or a direct video-file link. Never download from YouTube, TikTok or Instagram.
   - Pipeline: transcription for captions/subtitles, an AI edit plan (cuts, highlights, transitions, effects), rendering via the Shotstack API (`SHOTSTACK_API_KEY`), with rendered minutes priced into credits.
4. **Long video mode** (replaces the movie creator).
   - **Movie creator: admin-lean done 2026-10-26 (decision 13.43).** `/admin/movies` (admin nav "Movies"): idea → OpenAI or heuristic scene plan (editable: reorder, edit, delete) → cost preview (list price per shot via priceFor, waived for admins) + required disclaimer → shots one at a time through the normal generation pipeline (any enabled cloud video model, or Local GPU Wan), library reference images and last-frame continuation where the catalog has a start-frame role → ElevenLabs narration per scene and music (ducked) → local ffmpeg assembly (cuts/crossfades, burned captions) → MP4. Stop keeps finished shots; Resume continues from the unfinished ones. Unverified: a real end-to-end run (keys, ffmpeg, a live provider). **Still future:** the user-facing version, the plan caps below, and the Ultra consistency tier.
   - Pipeline: prompt → AI scene plan → sequential clips (extend/last-frame continuation where supported) → stitch, music/voice (ElevenLabs), captions → render.
   - Cost preview plus a required disclaimer (high credit use, charged per clip, consistency not guaranteed, stopping keeps finished clips).
   - Plan caps: Free 30 s, Starter 2 min, Plus 10 min, Ultra 30+ min.
   - Ultra-only "consistency mode": shared references, last-frame continuation, fixed style/seed, continuity check. Market it as "much better consistency", never "guaranteed".
5. **Honest credit-growth features.** Low-balance alerts + one-tap top-up; opt-in auto top-up; streak and loyalty bonus credits; bigger plan perks (bonus credits, priority queue, early model access, more parallel runs). **No hidden-cost or dark-pattern designs.**
6. **Chargeback hygiene.** A clear statement descriptor, an easy refund path via /support, and dispute evidence (sign-in, terms acceptance, generation history, receipts). Paddle as merchant of record handles disputes itself.

## Mature content (owner decision, 2026-10-25)
- **Hidden and off by default** (`MATURE_CONTENT_ENABLED` unset), so it stays out of Paddle's review.
- **When enabled:** available only after 6 straight months of use, or by owner/admin grant.
- **Never advertised** in plans or marketing.
- **Still only** the provider-documented "Relaxed" moderation setting.
- **To build with the Paddle step: ID and age verification (18+).**
  - Users verify through a KYC provider (e.g. Veriff or Persona): government ID plus a live selfie, with the provider confirming age ≥ 18.
  - We store only the result: status, over-18 flag, verified date and provider reference. **Never ID images or selfies.**
  - Provider-agnostic interface, one adapter plus a mock, and the provider's webhook updates the status.
  - Mature eligibility = verified 18+ AND (6 straight months OR admin grant). An admin grant cannot skip verification.
  - Hidden when not configured.

## Local GPU mode (owner project) — DONE 2026-10-26 (decision 13.41)
- **Built:** /admin/local-gpu (admin + verified 2FA, dev only, `LOCAL_GPU_URL` / `LOCAL_GPU_TOKEN`), ComfyUI client, 7 bundled workflows (SDXL t2i/i2i/FaceID, Flux GGUF, Wan 1.3B t2v/i2v, tiled upscale), LoRA/model selectors from `/object_info`, a local JSON job queue with cancel/retry, long-form clips stitched with ffmpeg, the minor filter, per-upload attestation, AI-generated labels, mock ComfyUI (`pnpm comfy:mock`). Setup: `docs/local-gpu.md`.
- **Still to do by the owner:** install ComfyUI, the custom nodes, the models and ffmpeg; run each workflow once on the RTX 4060 (templates are unverified against real node versions).

### Original brief
- **Scope:**
  - admin-only;
  - works only when Artifix runs on the owner's machine;
  - drives a local ComfyUI install on the owner's RTX 4060 (8 GB VRAM);
  - prompts, uploads and outputs stay on local disk and never reach Vercel, R2, Paddle or any cloud provider.
- **Models for 8 GB:**
  - SDXL-class images;
  - Flux in quantized (GGUF) form;
  - small open video models (e.g. Wan 2.1 1.3B, ~5 s at 480p per clip);
  - character LoRA training for consistency.
- **Licenses:** check each model's license for commercial use.
- **8 GB VRAM optimization (RTX 4060):**
  - GGUF-quantized Flux (Q4/Q5) and fp8 SDXL;
  - tiled VAE and sequential CPU offload;
  - generate at native resolution, then tiled upscale to 2K/4K;
  - Wan 2.1 1.3B at 480p for 5 s clips, stitched into long-form locally (ffmpeg);
  - a job queue for overnight runs;
  - LoRA training presets for 8 GB.
  - Recommended: 32 GB system RAM and models on NVMe.
- **Face and reference uploads:** allowed with a per-upload attestation that the face is AI-generated or that written consent exists.
- **Hard blocks:** real people without consent, public figures, anything suggesting minors.
- **Labeling:** outputs are labeled as AI-generated.
- **GPU target is configurable:** the owner's PC, or a rented GPU server (RunPod, Vast.ai, etc.) running ComfyUI, reached at a URL with a secret token. Admin runs cost 0 credits; the GPU rental is billed by the provider to the owner. Choose a provider whose terms permit the content. Free notebook services (Colab, Kaggle) don't.
- **Cloud providers (Higgsfield/Seedance etc.):** only for content within their rules (character design, SFW media). Never route adult content through them, and never use them as a step in an adult pipeline.
- **Legal:** the owner accepts responsibility for legality in their jurisdiction (Philippine obscenity law noted). The tool includes nothing designed to evade law or platform rules.

## Mature-content provider: WaveSpeed — REJECTED 2026-10-26
- WaveSpeed's Acceptable Use Policy (wavespeed.ai/static/acceptable-use, updated 2026-09-28) and Terms §8.3 (wavespeed.ai/static/terms, updated 2026-10-16) prohibit "pornographic or sexually explicit content … whether of real or fictional persons", via the API too. They enforce with automated classification and manual review.
- Not integrated. The adult route is Local GPU (own or rented GPU running open-weight models).

### Original idea (kept for history)
- **Add WaveSpeed AI as a direct provider (lib/providers adapter)**, only for models whose own docs and terms permit adult content (e.g. a documented safety-checker toggle on open models). Verify the terms and API docs first.
- **Availability:**
  - only via the mature feature (`MATURE_CONTENT_ENABLED`);
  - admin (0 credits, billed to the owner's WaveSpeed account);
  - users with verified 18+ ID plus (6 months of use or an owner grant).
- **Never** route Higgsfield/Google/OpenAI/ElevenLabs/BytePlus requests around their moderation.
- **Priority:** together with the Local GPU step (reuses the provider system).

## Owner decisions still open
- Plan amounts (provisional in `lib/billing/plans.ts`).
- Affiliates on annual plans lose money (10% + 10% > annual margin): exclude annual plans, lower the percentages, or raise prices.
- Only 5 of 36 priced configurations reach "30% under Higgsfield"; the rest sit at the no-loss floor (`docs/research/pricing-vs-higgsfield.md`).
- Veo: needs a Google Cloud project (the Gemini API Veo models were shut down 2026-10-22).
- Legal texts (drafts at /legal/*).

## Owner accounts and keys needed
- **Hosting and core services:** Vercel, MongoDB Atlas, Resend (verify artifix.ai), Cloudflare R2.
- **Payments:** Paddle (replaces Stripe).
- **Generation:** Higgsfield API key; optional Google (Gemini API), OpenAI, ElevenLabs, BytePlus.
- **Security and media:** Twilio Verify (SMS recovery), Shotstack (editor).
- **Payout providers:** PayPal, Wise, Xendit.
- **Mailbox:** `support@artifix.ai` must exist (forwarding to Gmail is fine).
- **Admin setup:** `ADMIN_EMAILS=peterojosh@gmail.com`, `OWNER_RECOVERY_EMAIL=peterojosh@gmail.com`, `SUPPORT_EMAILS=support@artifix.ai`, `ADMIN_RECOVERY_PHONES` (owner's numbers, env only).
- **After deploy:** run `pnpm admin:2fa-bootstrap peterojosh@gmail.com` and enroll Google Authenticator.
- **Security:** passwords shared in chat on 2026-10-25 must be treated as compromised and never used. The app uses no passwords.
