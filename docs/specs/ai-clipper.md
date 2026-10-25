# Build spec: AI editor / clipper

Source: docs/status.md "Next, in order" item 3, plus the owner's context from 2026-10-26. **Spec only, not built.** Verify each vendor detail (Shotstack, faster-whisper, OpenAI) against the current docs before coding, as was done for Paddle (13.39).

## Use cases
- **Whop "content rewards" clipping:** creators authorize clipping of their content and usually share the source files. The goal is one long video turned into many short vertical clips that are ready to post.
- **The owner's video-editing job:** the same pipeline, run locally for free.

## Inputs (hard rules)
- **Accepted sources:**
  - an upload (the existing presigned flow);
  - a direct video-file URL;
  - Google Drive and Dropbox share links, converted to their direct-download form: Drive `uc?export=download&id=…` with the confirm-token step for large files; Dropbox `?dl=1`.
- **Checks:** `https:` only; HEAD (or a ranged GET) must return `video/*`; the size and duration are checked; the SSRF guard blocks private IPs and redirects to them.
- **Never download from YouTube, TikTok, Instagram** or any page URL. Those hosts are refused by name, with the message "Upload the file or paste a direct link to a video file you have rights to."
- **Rights:** sources must come from the creator. A required checkbox ("I own this content or the creator authorized clipping") is stored with a timestamp.

## Features, in priority order
1. **Long video → many short clips:**
   - transcribe with word timestamps;
   - detect hooks and highlights (strong openers, questions, punchlines, topic changes, energy from the audio RMS);
   - propose clips of 15–90 s, each cut on sentence boundaries;
   - rank the clips with a score and a one-line reason ("strong hook: …").
   - The user picks, trims and reorders them.
2. **9:16 vertical reframe:**
   - v1 is a center crop, or speaker tracking from audio-active segments with a fixed crop per segment;
   - face tracking with per-frame crop smoothing comes later;
   - other formats: 1:1 and 16:9.
3. **Styled burned-in captions:**
   - word-by-word highlight (the active word in an accent color, optional pop scale);
   - presets: Bold, Minimal, Karaoke, Boxed;
   - max 2 lines and about 32 characters per line;
   - safe zones per platform: TikTok, Reels and Shorts keep captions out of the bottom ~20% and the right-side UI column;
   - an SRT/VTT export as well.
4. **Batch export:**
   - render all selected clips in one job;
   - per clip, a suggested title, description and 3–8 hashtags;
   - download everything as a ZIP.
5. **Brand-safe audio:**
   - background music and SFX (whoosh, pop, riser) from the existing ElevenLabs music and sound-effect models;
   - auto-ducking under speech;
   - priced like the existing ElevenLabs generations.
6. **Polish:**
   - transitions: cut, fade, slide or zoom between segments;
   - a punch-in zoom on emphasis;
   - silence and filler-word trimming.

## Edit plan
- An `EditPlanner` interface with two implementations:
  - **LLM:** the existing OpenAI provider (`OPENAI_API_KEY`, when configured). The input is the transcript with timestamps plus the target count, length and platform. It returns zod-validated JSON: `clips[{start, end, score, reason, title, hashtags[], hookLine, zooms[], broll?: null}]`. Times outside the source and overlaps are rejected; one retry, then the heuristic.
  - **Heuristic fallback (always available, also used without an API key):** sentence segmentation; scores from hook phrases, question marks, sentiment and loudness peaks; windows packed to 15–90 s; captions from the transcript; titles from the first strong sentence.

## Two render paths (build order)
### A. Admin local path: build first (free, most useful to the owner)
- **Scope:**
  - admin + verified 2FA, dev only, like Local GPU mode (13.41);
  - it reuses `.data/local-gpu/` storage, the JSON job queue (retry and cancel) and the in-process worker.
- **Transcription:** **faster-whisper** on the RTX 4060.
  - Model `large-v3` with int8_float16 (≈ 3–4 GB VRAM), or `medium` for speed; word timestamps on; VAD filter on.
  - Run as a small local Python sidecar (`scripts/clipper-whisper/`, a CLI that prints JSON), detected like ffmpeg (`CLIPPER_WHISPER_CMD`).
- **Rendering:** local ffmpeg.
  - Cuts use `-ss`/`-to` with re-encoding.
  - The reframe uses `crop=ih*9/16:ih:x:0` with a per-segment x, then `scale=1080:1920`.
  - Captions are generated ASS subtitles (word highlight via karaoke `\k` tags or per-word events) burned in with `subtitles=`.
  - Transitions use `xfade`; music and SFX are mixed with `amix` + `sidechaincompress` for ducking; loudness is normalized with `loudnorm` (-14 LUFS).
- **Cost:** 0 credits, no API cost.
- **Labels:** none required (real footage). Captions and metadata carry the creator's attribution if they supply it.

### B. Site users: Shotstack (credits)
- **Shotstack Edit API:**
  - `POST https://api.shotstack.io/edit/{stage|v1}/render` with header `x-api-key: SHOTSTACK_API_KEY`;
  - the body is a timeline: video assets with `trim`/`length`, a crop/scale for 9:16, caption or HTML/title tracks for the styled captions (verify Shotstack's rich-caption support), transitions, effects, soundtrack;
  - plus `output {format: mp4, resolution, aspectRatio: "9:16"}` and a `callback`;
  - poll with `GET /render/{id}` (queued → fetching → rendering → saving → done | failed);
  - copy the result into R2, because Shotstack URLs expire.
- **Transcription:** ElevenLabs Speech-to-Text (word timestamps), or a hosted Whisper. Never the owner's GPU for users.
- **Pricing:** credits per rendered output minute (rounded up to 15 s), plus transcription per source minute, plus music/SFX at their existing prices.
  - Rates are at least cost × the pricing policy (never at a loss): new `clipper.render` and `clipper.transcribe` pricing rows.
  - Reserve at submit, settle to the actual length, refund failures (the 13.36 pattern).
  - Admins pay 0.
- **Plan limits (provisional, in `lib/billing/plans.ts`):**

  | Plan | Source length | Clips per job | Output | Parallel jobs |
  |---|---|---|---|---|
  | Free | 5 min | 3 | 720p, watermark | 1 |
  | Starter | 30 min | 10 | 1080p | 1 |
  | Plus | 90 min | 25 | 1080p | 2 |
  | Ultra | 180 min | 50 | 1080p | 3 |

- **Env:** `SHOTSTACK_API_KEY` (in `SECRET_KEYS` and the bundle check), `SHOTSTACK_ENV` (stage | v1), `CLIPPER_ENABLED`. The feature group hides the clipper when it is not configured.

## Data
`clipper_jobs` (Mongo for path B; `.data/local-gpu/clipper.json` for path A) holds:
- the source (storage key or normalized URL), the rights confirmation and timestamp, the transcript (words), the plan JSON;
- the selected clips with caption preset, reframe and audio choices;
- per-clip render ids, statuses and outputs;
- the credit reservation (B), timestamps and the error.

## UI
- **`/studio/clipper` (users) and `/admin/clipper` (local path):**
  - a source field (upload or link, with the blocked-host message and the rights checkbox);
  - the platform (TikTok, Reels, Shorts), clip count and length range, caption preset, music and SFX toggles;
  - a cost preview (B) or "local, free" (A).
- **`/…/clipper/[id]`:**
  - progress: transcribing → planning → rendering k/N;
  - a ranked clip list with score and reason;
  - a timeline trim of in/out points, editable caption text with a live preview inside the safe zones, and a re-render per clip;
  - batch export (ZIP) with titles and hashtags.

## Tests
- **URL policy:** YouTube, TikTok and Instagram refused; page URLs refused; Drive and Dropbox links converted; non-video Content-Type refused; private IPs refused.
- **Heuristic planner:** 15–90 s bounds, sentence-boundary cuts, ranking deterministic on a fixture transcript. The LLM plan's zod validation rejects out-of-range and overlapping clips, and the fallback is used on failure.
- **Caption builder:** ASS output with word timings, line limits, and safe-zone margins per platform.
- **ffmpeg argument builders:** cut, reframe crop (center or speaker), subtitles burn, xfade, ducking. These are snapshot tests; no ffmpeg needed.
- **faster-whisper sidecar:** parsing tested against a fixture JSON.
- **Shotstack adapter:** against `scripts/mock-providers` (`/edit/stage/render`): request shape, `x-api-key`, status mapping, the callback, copying the expired URL.
- **Pricing and caps:** rounding, reserve and settle, refund, admin at 0, plan caps.
- **Access:** admin + 2FA-only and the production refusal for path A.
- **E2E (path B with mocks):** upload → plan → render → library.
