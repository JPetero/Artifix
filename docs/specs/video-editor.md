# Video Studio editor plan (CapCut-class, our own build)

Decision 13.93. The study behind it: the owner's CapCut desktop install was examined by its file list only (component names, no code). It showed a native app built from public building blocks: Qt/QML UI, an embedded browser for store pages, FFmpeg 7, AV1 (dav1d, SVT-AV1), hardware encode (Intel VPL, NVIDIA), GPU effects through ANGLE/DirectX/Vulkan with software fallbacks, on-device AI through OpenVINO (CPU/GPU/NPU), downloadable effect packs, Lottie text animation, and C2PA content credentials on exports. Artifix builds the same kinds of features from open tools and its own code; nothing is decompiled or copied.

Principle: **a film is a description, never a rendered file.** Every edit changes JSON; one compositor draws it for the preview and for the export, so what plays is what exports.

## Phase A: timeline (built, 13.93)

- Clip edits: trim start/end, transition into the next clip (dip to black, crossfade, cut).
- Text track: captions and titles in film time, three positions, three looks.
- Audio mix: music volume, ducking under narration.
- Split at the playhead, undo/redo (Ctrl+Z / Ctrl+Shift+Z).
- `lib/films/timeline.ts` (pure layout and rules), `components/films/compositor.ts` (canvas + Web Audio renderer), `components/films/timeline-editor.tsx` (UI). The export records the same compositor.

## Phase B: faster, smoother preview

- Decode with **WebCodecs** (`VideoDecoder`) instead of one `<video>` per clip: frame-accurate seeking, no drift, lower memory.
- Draw with **WebGL2** (WebGPU where present): effects as shaders, the canvas 2D path as fallback for weak devices.
- Proxies: a 540p copy of each clip made once in the browser, used while editing; the export uses the originals.
- Thumbnails strip and audio waveforms on the tracks (cached in IndexedDB per viewer).
- Drag to trim and drag to reorder on the tracks themselves.

## Phase C: effects, color, text animation

- Color: exposure, contrast, saturation, temperature, a few looks (our LUTs), as shaders.
- Transitions: add slide, zoom, whip on top of dip/crossfade.
- Ken Burns (slow zoom/pan) for still frames, so a frame can be a clip without a video run.
- Text animation with **Lottie** templates (open format), word-by-word captions (the clipper's bold/karaoke styles, 13.42).
- Effect packs: a JSON config + shader + images, downloadable, like style packs (13.80).

## Phase D: one-click AI (open models already in the stack)

| Button | Model / tool | Runs on |
|---|---|---|
| Auto captions | faster-whisper (13.42) | Your PC / RunPod engine |
| Upscale to 1080p/4K | Real-ESRGAN (13.52), SeedVR2 (13.90) | engine |
| Smooth slow motion | RIFE (13.69) | engine |
| Remove background | an open matting model (RMBG/BiRefNet class) | engine, or in-browser ONNX |
| Cut to the beat | beat detection on the music track | browser |
| Fill a gap | generate the missing shot from neighbours + Cast | Artifix cloud or engine |
| Voice | ElevenLabs / Piper (13.44) | cloud / engine |

In-browser AI with **ONNX Runtime Web** (WebGPU) covers small models on low-power machines, the same idea as CapCut's on-device OpenVINO path.

## Phase E: export

- Fast: browser recording (now).
- Full quality: send the timeline JSON to the engine (Your PC / RunPod) and render with **FFmpeg**: exact frames, NVENC/QSV/AMF hardware encode, SVT-AV1, loudness normalisation (EBU R128), proper MP4 duration and seeking.
- **C2PA content credentials** on every export (open spec and library): a tamper-evident "made with AI" label, stronger than metadata text.

## Phase F: templates

- A template is a film with empty slots ("5 clips, beat-cut, caption style X"). Drop clips or let the Cast fill them; the timeline rebuilds.
- Share templates from the community feed.

## Where Artifix can beat CapCut

1. **Consistent characters across a whole film** (Cast + looks): CapCut has none.
2. **Generate inside the timeline**: "make the shot between these two" with the same face, place and products.
3. **Free engine on any GPU** (PC, RunPod, Colab) for low-income markets; no watermark, no paywalled export.
4. **Script to film**: paste a script, get scenes, clips, narration, captions and music laid out on the timeline in one go (the movie creator 13.43 + the film flow 13.80).
5. **Creator-ready output**: per-platform exports (9:16 with safe areas for TikTok/Reels/Shorts, captions inside the safe zone), link pages (13.64) for publishing.
6. **Honest AI labels** by default (C2PA), which platforms increasingly require.
