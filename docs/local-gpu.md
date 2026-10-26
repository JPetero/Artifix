# Local GPU mode

An admin-only studio at **/admin/local-gpu** that generates on your own GPU (or a rented GPU server) through **ComfyUI**. Decision 13.41.

- **Who:** role admin with a verified two-factor session (decision 13.37). Everyone else gets a 404.
- **Where:** only when Artifix runs on your machine (`pnpm dev`). It is refused when `NODE_ENV=production`, so it never runs on Vercel.
- **Storage:** prompts, uploads, job records and outputs stay under `.data/local-gpu/` (gitignored). They never go to R2, MongoDB, the community feed, the showcase or any cloud provider. There is no publish, share or cloud export in this mode.
- **Cost:** admin runs cost 0 credits. Electricity, or the GPU rental, is yours.

## Rules (enforced)
- **No minors.** The server hard-blocks prompts that suggest anyone under 18. This covers terms such as child, kid, teen, loli, underage and schoolgirl, ages under 18 ("15 year old", "16yo", "age 12") and a number from 10 to 17 next to a person word ("girl 14"). The negative prompt is not checked, so you can put "child, teen" there to steer away.
- **Real people need consent. Public figures are prohibited.** Every face, reference or source upload needs the attestation "This face is AI-generated, or I have the person's written consent". The attestation is stored with its timestamp in the job record.
- **Labels.** Every output is marked AI-generated in its metadata: PNG `tEXt` (Comment, Disclaimer, Software) and the MP4 `comment` / `description` tags. A visible corner label is on by default; turn it off per job.
- **Legality is yours.** If you rent a server, the provider's terms must permit your content. Free notebooks such as Colab or Kaggle do not.

## 1. Install ComfyUI (Windows portable)
1. Download the latest **ComfyUI Windows portable (NVIDIA)** `.7z` from the ComfyUI GitHub releases page (github.com/comfyanonymous/ComfyUI/releases). Extract it to an NVMe drive, e.g. `D:\ComfyUI_windows_portable`.
2. Update your NVIDIA driver. Then run `run_nvidia_gpu.bat`. ComfyUI listens on `http://127.0.0.1:8188`.
3. Install **ComfyUI-Manager** (github.com/ltdrdata/ComfyUI-Manager): clone it into `ComfyUI\custom_nodes`, or use the portable build's bundled manager. Use it to install the custom nodes below.
4. **8 GB launch flags.** Edit `run_nvidia_gpu.bat` and add `--lowvram` (or `--reserve-vram 1`) to the python line. For video, also add `--disable-smart-memory` if you hit out-of-memory errors. Use 32 GB of system RAM if you can; offloaded weights live there.
5. In Artifix's `.env.local`: `LOCAL_GPU_URL=http://127.0.0.1:8188`. Restart `pnpm dev` and open /admin/local-gpu. The Connection panel shows the GPU name and free VRAM (from `/system_stats`). The workflow picker names any missing nodes (from `/object_info`).
6. **ffmpeg** (needed for video jobs: the label and the long-form stitch). Either `winget install Gyan.FFmpeg`, or `pnpm add -D ffmpeg-static`, or set `LOCAL_GPU_FFMPEG=C:\path\to\ffmpeg.exe`. The Connection panel shows which one was found.

No ComfyUI yet? Run `pnpm comfy:mock` (port 8189) and set `LOCAL_GPU_URL=http://127.0.0.1:8189` to try the UI with placeholder outputs.

## 2. Custom nodes
| Workflow | Custom node pack | Nodes used |
|---|---|---|
| SDXL text to image, image to image | none (built in) | CheckpointLoaderSimple, KSampler, VAEDecodeTiled, VAEEncodeTiled |
| SDXL face reference | **ComfyUI_IPAdapter_plus** (cubiq), plus `insightface` in ComfyUI's Python (`python_embeded\python.exe -m pip install insightface onnxruntime-gpu`; on Windows use a prebuilt insightface wheel matching the Python version) | IPAdapterUnifiedLoaderFaceID, IPAdapterFaceID |
| Flux GGUF | **ComfyUI-GGUF** (city96) | UnetLoaderGGUF |
| Wan 2.1 text/image to video | **ComfyUI-VideoHelperSuite** (Kosinkadink) for MP4 output; Wan nodes are built in (update ComfyUI) | UNETLoader, CLIPLoader (type wan), WanFunInpaintToVideo, CLIPVisionEncode, VHS_VideoCombine |
| Face detail pass (optional, SDXL) | **ComfyUI-Impact-Pack** + **ComfyUI-Impact-Subpack** (ltdrdata) | FaceDetailer, UltralyticsDetectorProvider |
| Tiled upscale | **ComfyUI_UltimateSDUpscale** (ssitu) | UltimateSDUpscale, UpscaleModelLoader |
| Smooth motion (optional, video) | **ComfyUI-Frame-Interpolation** (Fannovel16) | RIFE VFI |
| LoRA (any) | none | LoraLoader / LoraLoaderModelOnly |

## 3. Models for 8 GB (RTX 4060), with license notes
Check each license yourself before commercial use. The notes below are from the model cards as of 2026-10. They are not legal advice.

| Folder (`ComfyUI\models\…`) | File | Notes |
|---|---|---|
| `checkpoints` | `sd_xl_base_1.0.safetensors` (or an fp8/pruned SDXL finetune) | CreativeML Open RAIL++-M: commercial use allowed with use restrictions. Finetunes carry their own license (check Civitai/HF). |
| `unet` (or `diffusion_models`) | `flux1-schnell-Q4_K_S.gguf` / `Q5_K_S` (city96/FLUX.1-schnell-gguf) | Schnell: Apache-2.0, commercial OK. |
| `unet` | `flux1-dev-Q4_K_S.gguf` / `Q5_K_S` (city96/FLUX.1-dev-gguf) | FLUX.1 [dev] Non-Commercial License. Outputs may be used commercially per its terms, but the weights may not serve a commercial service. Read it. |
| `clip` (or `text_encoders`) | `t5xxl_fp8_e4m3fn.safetensors`, `clip_l.safetensors` | For Flux. Apache-2.0 / MIT. |
| `vae` | `ae.safetensors` (Flux) | Same license as the Flux variant. |
| `diffusion_models` | `wan2.1_t2v_1.3B_fp16.safetensors` (Comfy-Org/Wan_2.1_ComfyUI_repackaged) | Wan 2.1: Apache-2.0. |
| `diffusion_models` | `wan2.1_fun_inp_1.3B_bf16.safetensors` (Wan2.1-Fun-1.3B-InP, alibaba-pai, repackaged by Comfy-Org) | Apache-2.0. The 1.3B start-frame (image-to-video) model. The official Wan I2V is 14B only. On 8 GB use a Q3/Q4 GGUF of it via UnetLoaderGGUF (the template would need that loader). |
| `text_encoders` | `umt5_xxl_fp8_e4m3fn_scaled.safetensors` | For Wan. Apache-2.0. |
| `vae` | `wan_2.1_vae.safetensors` | For Wan. |
| `clip_vision` | `clip_vision_h.safetensors` | For Wan image to video. |
| `ipadapter` | `ip-adapter-faceid-plusv2_sdxl.bin` | IP-Adapter FaceID: **non-commercial research only** (it relies on InsightFace models, which are non-commercial). |
| `loras` | `ip-adapter-faceid-plusv2_sdxl_lora.safetensors` | Loaded by the FaceID unified loader. |
| `clip_vision` | `CLIP-ViT-H-14-laion2B-s32B-b79K.safetensors` | For IPAdapter. MIT. |
| `insightface` | `buffalo_l` (downloaded on first use) / `antelopev2` | **Non-commercial.** For commercial work, use a character LoRA instead of FaceID. |
| `ultralytics/bbox` | `face_yolov8m.pt` (Bingsu/adetailer) | For FaceDetailer. Ultralytics YOLOv8 is **AGPL-3.0**: fine for local use; check before shipping it in a product. |
| `upscale_models` | `RealESRGAN_x4plus.pth` | BSD-3-Clause, commercial OK. (4x-UltraSharp is CC BY-NC-SA, non-commercial.) |

The defaults are lowvram-friendly:
- **Native resolution:** 1024² for SDXL and Flux; 832×480 at 81 frames and 16 fps (~5 s) for Wan 1.3B.
- **Tiled decode:** VAEDecodeTiled everywhere. For video, temporal tiles of 32 frames.
- **Lighter weights:** fp8 text encoders and GGUF Flux.
- **2K/4K:** go through the tiled upscale with Ultimate SD Upscale (1024² tiles, tiled decode). Use upscale ×2 for 2K and ×4 for 4K.
- **If you run out of memory:** lower the frames, use 640×368, or use `--lowvram`.

If your files have other names, pick them in the Model selector, which lists what ComfyUI has.

## 4. Character consistency (LoRA)
The LoRA selector lists `ComfyUI\models\loras` (from `/object_info`). Training stays outside Artifix. To train with **kohya_ss** (github.com/bmaltais/kohya_ss) on 8 GB:
- **Dataset:** 15–40 images of one character, AI-generated or with written consent, never a real person without it. Use varied poses and lighting, at 1024² for SDXL. Caption each image with a unique trigger word (e.g. `zxc_character`) plus a short description. WD14 tagging works for anime styles.
- **SDXL LoRA on 8 GB:** network_dim 16–32 and alpha 8–16; Adafactor or AdamW8bit at 1e-4; batch size 1; gradient checkpointing on; `cache_latents` and `cache_text_encoder_outputs` on; `--lowram`; mixed precision bf16 (or fp16); 1500–3000 steps; save every 250 steps.
- **Flux LoRA on 8 GB:** use kohya's sd-scripts `flux_train_network.py` with `--fp8_base`, `--blocks_to_swap` 18–22, network_dim 16, and split mode. Expect several hours per run. Training Flux on 8 GB is slow, so SDXL is the practical choice.
- Copy the `.safetensors` into `ComfyUI\models\loras`, press Refresh in the Connection panel, pick it, set strength 0.6–0.9 and put the trigger word in the prompt.

## 5. Long-form
The Long-form builder queues N Wan clips:
1. Clip 1 comes from the prompt (text to video) or from an attested start image.
2. Each later clip runs image to video from the previous clip's last frame. ffmpeg extracts the frame locally and uploads it to ComfyUI.
3. ffmpeg stitches the clips with cuts or crossfades (up to 2 s), adds the metadata label and draws the corner label.

Progress shows as clip k/N. Jobs persist in `.data/local-gpu/jobs.json`, and the in-process worker keeps polling while `pnpm dev` runs, overnight included. If ComfyUI is briefly unreachable, the job waits instead of failing. Cancel interrupts or dequeues the running prompt. Retry keeps the finished clips.

Consistency across clips is not guaranteed. A fixed seed per job (seed + clip index), a character LoRA and the same prompt wording help.

## 6. Rented GPU server
Rent a GPU (e.g. RunPod or Vast.ai, 16–24 GB) with a ComfyUI template. **Never expose ComfyUI directly**: it has no authentication. Put a reverse proxy in front that requires the bearer token, and use HTTPS:

```caddy
gpu.example.com {
  # Replace with your token (the same value as LOCAL_GPU_TOKEN).
  @authorized header Authorization "Bearer REPLACE_WITH_LONG_RANDOM_SECRET"
  handle @authorized {
    reverse_proxy 127.0.0.1:8188
  }
  respond 401
}
```

Then set `LOCAL_GPU_URL=https://gpu.example.com` and `LOCAL_GPU_TOKEN=<long random secret>` in your local `.env.local`. Artifix still runs on your PC, and outputs are downloaded to your disk. Alternatives: an SSH tunnel (`ssh -L 8188:127.0.0.1:8188 user@server`, then `LOCAL_GPU_URL=http://127.0.0.1:8188`), or Tailscale. The rental is billed to you by the provider. Their terms must permit your content.

## 7. Troubleshooting
| Symptom | Fix |
|---|---|
| "Cannot reach ComfyUI" | Is ComfyUI running? Check `LOCAL_GPU_URL` (no trailing path), the firewall, or the tunnel. |
| "refused the request: check LOCAL_GPU_TOKEN" | The proxy got a missing or wrong token. |
| "ComfyUI is missing X" | Install the pack named in the message (ComfyUI-Manager), or update ComfyUI for built-in nodes such as WanFunInpaintToVideo. Restart ComfyUI. |
| `/prompt` 400 "value not in list" | The model file name differs. Pick it in the Model selector, or put the file in the right folder. |
| CUDA out of memory | Add `--lowvram`, lower the resolution or frames, close other GPU apps, prefer Q4 GGUF. Use `--reserve-vram 1` on laptops. |
| FaceID errors about insightface | Install insightface and onnxruntime-gpu into `python_embeded`, then restart. |
| "Video jobs need ffmpeg" | Install ffmpeg (step 1.6). |
| No visible label ("no visible label" badge) | ffmpeg lacks drawtext or found no font. The metadata label is still there. |
| Not available / 404 | You must be an admin with a verified 2FA session, running `pnpm dev`, with `LOCAL_GPU_URL` set. |

## Verified vs unverified
- **Verified:** the ComfyUI routes against docs.comfy.org ("Routes"). Unit tests and `scripts/mock-comfyui` cover the client, the runner, the filters, the labels and the stitch planning (`tests/local-gpu.test.mjs`).
- **Not verified here (no ComfyUI or GPU on the build machine):** the bundled templates against real node versions. This covers input names of IPAdapter_plus, UltimateSDUpscale, VideoHelperSuite and WanFunInpaintToVideo, and the exact Comfy-Org file names. Also unverified: real VRAM use on 8 GB, and ffmpeg drawtext on your build. On first use, run each workflow once and fix any "value not in list" or missing-input error in `lib/local-gpu/templates/*.json`.

## 8. Face detail pass and character presets
- **Face detail pass:**
  - After sampling, the SDXL workflows (text to image, image to image, face reference) can run an Impact Pack **FaceDetailer**: a YOLO face detector, then the face crop re-rendered at 512 px with the same model, LoRAs and prompts at denoise 0.4.
  - The pass sits before SaveImage, so the tiled upscale gets the detailed face.
  - Artifix checks for `FaceDetailer` and `UltralyticsDetectorProvider` in `/object_info`. The checkbox is on by default when both are installed, and disabled otherwise.
  - It is skipped for Flux and Wan.
- **Character presets** (Character presets panel, stored in `.data/local-gpu/characters.json`) hold:
  - a name and a model family (SDXL, Flux GGUF or Wan);
  - an optional model file and up to 4 LoRAs with weights;
  - an optional face reference (with the same attestation, stored with its timestamp);
  - a base prompt (put the LoRA trigger word first) and a base negative prompt;
  - a seed policy: fixed, or locked variations (one of seed … seed+n−1);
  - sampler, scheduler, steps and CFG.
- **Applying a preset:** pick it in Generate or in the Long-form builder.
  - Prompts, seed and sampler settings apply everywhere.
  - The model and LoRAs apply only to workflows of the same family, because an SDXL LoRA cannot load into Wan.
  - The face fills the face-reference and image-to-image workflows when you upload nothing.
  - In long-form, every clip prompt gets the base prompt, and clip k uses seed + k.

## 9. Hyper-realistic consistent characters
1. **Pick a realism SDXL checkpoint whose license allows commercial use**, e.g. SDXL base 1.0 (Open RAIL++-M) or a realism finetune whose Civitai/HF page permits commercial use, including image sales. Many popular finetunes add restrictions, so read them. Prefer fp16 or fp8 pruned files of about 6.5 GB.
2. **Build the dataset locally.** Generate 20–40 images of the character in Artifix: one fixed seed policy or face reference, varied angles (front, three-quarter, profile), lighting (studio, daylight, night), outfits, expressions and framings (close-up, half-body, full-body). Keep only the images where the identity is consistent. Never use a real person without written consent.
3. **Train an SDXL LoRA with kohya_ss on 8 GB:**
   - gradient checkpointing on; AdamW8bit (8-bit Adam) at 1e-4; batch size 1;
   - network_dim 16–32, alpha 8–16; 1024² buckets;
   - cache latents and text-encoder outputs; mixed precision bf16;
   - about 1500–3000 steps, saving every 250; caption each image with a unique trigger word.
4. **Use it:** create a character preset with the checkpoint, the LoRA (0.7–0.9) and the trigger word in the base prompt, and optionally a face reference. Then generate with **SDXL face reference** (or text to image) with the **face detail pass** on, and finish with the **tiled upscale** (×2 for 2K, ×4 for 4K, denoise 0.25–0.35).

## 10. Local AI clipper (/admin/clipper, decision 13.42)

One long video into ranked 15–90 s vertical clips with word-by-word captions, on this machine for free. It needs no ComfyUI (`LOCAL_GPU_URL` is not required); like Local GPU mode it is admin + verified 2FA only and off in production builds. Jobs live in `.data/local-gpu/clipper.json` and `.data/local-gpu/clipper/<job id>/`.

**Inputs:** an MP4, MOV or WebM upload (up to 4 GB), or an https link to a video file. Google Drive (`drive.google.com/file/d/<id>/…`, shared as "anyone with the link") and Dropbox (`dropbox.com/scl/fi/…` or `/s/…`) share links are converted to direct downloads. YouTube, TikTok and Instagram links are refused. Every job needs the checkbox "I own this content or the creator authorized clipping", stored with a timestamp.

**1. ffmpeg** (with libass, for burned-in captions): the same detection as above (`LOCAL_GPU_FFMPEG`, `ffmpeg-static`, `ffmpeg` on PATH). The gyan.dev "full" or "essentials" Windows builds include libass. Optional: `LOCAL_CLIPPER_ENCODER=h264_nvenc` encodes on the RTX 4060 (default `libx264`).

**2. Python + faster-whisper** (transcription with word timestamps and the VAD filter):

```powershell
# Python 3.10–3.12 from python.org (tick "Add python.exe to PATH")
py -3.12 -m venv C:\clipper-venv
C:\clipper-venv\Scripts\pip install faster-whisper piper-tts
# faster-whisper 1.2.1 calls PyAV with an option PyAV 15+ removed; keep a prebuilt PyAV 14:
C:\clipper-venv\Scripts\pip install --only-binary=:all: "av>=11,<15"
# CUDA 12 on the RTX 4060 (current NVIDIA driver; no CUDA toolkit needed; the helper finds the DLLs itself):
C:\clipper-venv\Scripts\pip install nvidia-cublas-cu12 "nvidia-cudnn-cu12==9.*"
C:\clipper-venv\Scripts\python scripts\clipper\transcribe.py --check
```

If `--check` reports `"cuda": false` or a cuDNN DLL error, the helper still runs on the CPU (slower). If the pip CUDA wheels are not found at run time, add `C:\clipper-venv\Lib\site-packages\nvidia\cublas\bin` and `…\nvidia\cudnn\bin` to PATH, or install cuDNN 9 for CUDA 12 from NVIDIA.

`.env.local`:

```
LOCAL_CLIPPER_PYTHON=C:\clipper-venv\Scripts\python.exe
LOCAL_CLIPPER_WHISPER_MODEL=small    # small (fast, ~1 GB VRAM) or medium (~2–3 GB); large-v3 int8 fits 8 GB but is slower
LOCAL_CLIPPER_WHISPER_DEVICE=auto    # auto | cuda | cpu
```

The model downloads from Hugging Face on the first run. On CUDA the helper uses `int8_float16`; on the CPU, `int8`.

**3. Highlights:** with `OPENAI_API_KEY` set, an OpenAI edit plan (Responses API, `POST /v1/responses` with a strict JSON schema; model `LOCAL_CLIPPER_OPENAI_MODEL`, default `gpt-5-mini`). Only the transcript text with sentence times is sent, never audio or video. The answer is validated (sentence-snapped, inside the source, 15–90 s, no overlaps), retried once, and otherwise replaced by the heuristic. Without a key: the heuristic (sentence boundaries, hook phrases, questions, loudness per second from the helper).

**4. Render:** pick clips, adjust in/out times, choose captions (Bold, Boxed, Karaoke or none), the safe zone (TikTok, Reels, Shorts), 9:16 center crop or the original aspect, and fades. Each clip is cut and re-encoded with captions burned in from a generated ASS file. Progress shows `rendering k/N`; cancel stops the running ffmpeg; retry resumes with the clips not yet rendered. Download each clip, or `clips.zip` (all clips plus `clips.txt` with titles, reasons and hashtags). Real footage carries no AI label.

**Unverified:** a real faster-whisper run on the RTX 4060, the OpenAI call against the live API, and caption looks on device (font: Arial via libass).

## 11. Local-only mode and RAM assist (decision 13.44)

The AI OFM engine (this page), the clipper and the movie creator run on this PC's GPU, RAM and free downloads only: no Higgsfield, OpenAI or ElevenLabs call, no credits, no tokens. `LOCAL_TOOLS_PAID_APIS=1` in `.env.local` brings back the paid options (the OpenAI clip and scene planners, cloud shots, ElevenLabs narration and music); leave it unset to stay free.

**ComfyUI with RAM assist.** `C:\Users\josia\AI\start-comfyui.bat` starts ComfyUI v0.42 with:

```bat
python_embeded\python.exe -s ComfyUI\main.py --windows-standalone-build --listen 127.0.0.1 --port 8188 ^
  --enable-dynamic-vram --async-offload 2 --cache-ram 3 --reserve-vram 0.6 --disable-partner-nodes
```

- `--enable-dynamic-vram`: weights that do not fit the 8 GB stay in pinned system RAM and stream to the GPU, so bigger models and resolutions run instead of failing.
- `--async-offload 2`: overlaps those transfers with compute.
- `--cache-ram 3`: keeps models cached in RAM between jobs (faster reloads), always leaving 3 GB free for Windows.
- `--reserve-vram 0.6`: leaves VRAM for the Windows desktop.
- `--disable-partner-nodes`: no paid cloud nodes.
- Not `--fast`: ComfyUI marks it as possibly quality-reducing.

The clipper's transcription helper uses the GPU and falls back to the CPU and system RAM when the GPU cannot run it (for example while ComfyUI holds the card). With 16 GB of RAM, close heavy apps during video jobs; 32 GB is better for Wan and Flux.

**Movie narration (Piper).** Voices live in `.data/local-gpu/voices` (`<name>.onnx` + `<name>.onnx.json`) and play offline. Installed: Kristin, John (LibriVox, public domain), Cori (LibriVox, British, public domain) and Joe (CC0), all from huggingface.co/rhasspy/piper-voices. Check a voice's `MODEL_CARD` before adding one: Ryan and HiFi Captain are CC BY-NC-SA (not for commercial use), and Lessac follows the Blizzard research license. The Python is `LOCAL_TTS_PYTHON` (default `LOCAL_CLIPPER_PYTHON`).

**Movie music.** Put MP3, WAV, M4A, AAC, OGG or FLAC tracks you have rights to in `.data/local-gpu/music`; the movie form lists them, and they are mixed under the narration (ducked) with a fade-out.

**Movie shots.** Wan 2.1 1.3B on this GPU (480p, ~5 s per shot, each continuing from the last frame). Needs, in `ComfyUI\models\` (Comfy-Org/Wan_2.1_ComfyUI_repackaged, Apache-2.0): `diffusion_models\wan2.1_t2v_1.3B_fp16.safetensors` (2.8 GB), `diffusion_models\wan2.1_fun_inp_1.3B_bf16.safetensors` (3.1 GB), `text_encoders\umt5_xxl_fp8_e4m3fn_scaled.safetensors` (6.7 GB), `vae\wan_2.1_vae.safetensors` (0.25 GB) and `clip_vision\clip_vision_h.safetensors` (1.3 GB).

**Verified 2026-10-26 on the RTX 4060 (8 GB) with 16 GB RAM:** SDXL base text to image at 1024² in 39.5 s through dynamic VRAM, with the visible AI-generated label; faster-whisper `small` on CUDA (a 2-minute talk in 14 s); Piper narration (Kristin).

## 1080p video (decision 13.52)

Wan 2.2 clips are upscaled to 1920x1056 with Real-ESRGAN, one frame at a time, by Artifix's own ComfyUI node. Install it once: copy the folder `comfyui/artifix_nodes` from this repository into `ComfyUI/custom_nodes/`, then restart ComfyUI. It needs `RealESRGAN_x4plus.pth` in `ComfyUI/models/upscale_models/`. It adds about 9 s per frame on an RTX 4060 (a 5-second clip: 121 frames in 17.5 minutes, measured 2026-10-26); slower cards take longer with the same result.

## Smooth motion (decision 13.69)

Every video form has a **Smooth motion** box. When it is ticked, RIFE draws one new frame between every two before the video is encoded. The clip keeps its length and plays at twice the frame rate: Wan 2.2 14B goes from 16 to 32 fps, Wan 2.2 5B from 24 to 48. It runs after the 1080p upscale, so Real-ESRGAN still only processes the real frames, and the new frames are drawn from the sharp ones. Long videos stitch at the doubled rate.

- **Install once:** in ComfyUI-Manager, install **ComfyUI-Frame-Interpolation** (github.com/Fannovel16/ComfyUI-Frame-Interpolation), or clone it into `ComfyUI\custom_nodes` and run its `install.bat`. Then restart ComfyUI. The first smoothed video downloads `rife49.pth` (about 20 MB) by itself.
- **Settings (quality first, 13.50):** rife49, fast mode off, ensemble on, full scale. Any other input keeps the node's default. Artifix reads the node's inputs from ComfyUI each time, so a newer or older version of the pack still works.
- The box is ticked by default once the pack is installed, and greyed out ("install ComfyUI-Frame-Interpolation") until then.
- **Cost:** RIFE takes a fraction of a second per frame, much less than the upscale. The doubled 1080p frames take about 4 GB of RAM before encoding. If ComfyUI runs out of RAM on a 16 GB PC, untick the box.

## MiniMax H3 (decision 13.53)

Artifix's studio has MiniMax H3 text-to-video and image-to-video (with sound, 1080p after upscaling), and long-form can chain H3 clips. It needs four files (about 40 GB) from https://huggingface.co/Comfy-Org/MiniMax-H3:

| File | ComfyUI folder | Size |
|---|---|---|
| `diffusion_models/minimax_h3_fl2va_pruned_int8_convrot.safetensors` | `models/diffusion_models` | 21 GB |
| `text_encoders/qwen3vl_32b_minimax_h3_nvfp4_awq.safetensors` | `models/text_encoders` | 15.7 GB |
| `vae/minimax_h3_video_vae_int8_convrot.safetensors` | `models/vae` | 2.8 GB |
| `vae/minimax_h3_audio_vae_fp32.safetensors` | `models/vae` | 0.6 GB |

Restart ComfyUI after downloading. On an 8 GB GPU with 16 GB RAM the weights stream from disk: it works, but slowly (hours per clip). 64 GB RAM or a 24–32 GB GPU makes it practical. License: the MiniMax H3 Community License does not allow use in the EU, UK, US or South Korea, and products must show "MiniMax H3".

## Video production: LoRAs, progress, export (decision 13.65)

The Generate panel has three modes: **Text to video**, **Image to video** and **Image**. Video modes add a subject-motion field and a camera move (static, push in, pull out, pan, tilt, orbit, handheld, tracking, crane). Wan and MiniMax H3 take motion only from the prompt, so these become plain prompt sentences; they are not a camera-control model.

**Which video model.** Pick by the LoRAs you have and your hardware:

| Workflow | Architecture (LoRAs that work) | On the RTX 4060 8 GB / 16 GB RAM |
|---|---|---|
| Wan 2.1 1.3B T2V / Fun I2V | Wan 2.1 1.3B | minutes per clip, 480p |
| Wan 2.2 5B T2V / I2V | Wan 2.2 5B (few LoRAs exist) | tens of minutes, 720p (+1080p upscale) |
| Wan 2.2 14B T2V / I2V, Lightning variants | Wan 14B (Wan 2.1 14B LoRAs load too) | Lightning: hours; full 40 steps: about 1.5 days (13.59) |
| MiniMax H3 | none verified | hours; licence excludes EU, UK, US, South Korea |

Wan 2.2 14B text to video (`wan22-14b-t2v`, `wan22-14b-t2v-lightning`) follows ComfyUI's `video_wan2_2_14B_t2v` template (comfyui-workflow-templates 0.11.96: shift 5, euler/simple, experts swapping halfway). It needs, from Comfy-Org/Wan_2.2_ComfyUI_Repackaged, `diffusion_models/wan2.2_t2v_high_noise_14B_fp8_scaled.safetensors` and `wan2.2_t2v_low_noise_14B_fp8_scaled.safetensors` (14.3 GB each), plus for Lightning `loras/wan2.2_t2v_lightx2v_4steps_lora_v1.1_high_noise.safetensors` and `..._low_noise.safetensors` (1.2 GB each). The text encoder and VAE are the ones the 14B I2V workflow already uses. The studio shows the exact download message for anything ComfyUI does not list.

**LoRA compatibility.** A LoRA only works on the architecture it was trained for. ComfyUI quietly skips keys that do not match, so an SDXL, Z-Image or Wan 1.3B LoRA "loads" into Wan 14B and changes nothing. The studio therefore:
- reads each LoRA's safetensors header (tensor names and shapes, plus training metadata) through `GET /artifix/lora_info`, a read-only route in the Artifix ComfyUI node (`comfyui/artifix_nodes`; update your copy). Without the node it falls back to ComfyUI's own `/view_metadata` (metadata only), then to the file name;
- refuses a submission whose LoRA is known to be another architecture (shapes, metadata or your override), and accepts unverified ones with a warning on the job;
- puts character LoRAs on **both** Wan 2.2 14B experts (high and low noise). Before 13.65 only the high-noise expert got them;
- applies a character preset's model and LoRAs only to workflows of the same architecture (set it in the preset's Architecture field; older presets fall back to their model file name).

The **LoRA library** panel lists every LoRA, what was detected and how, and lets you set an architecture override, trigger words, a default strength and notes. These live in `.data/local-gpu/lora-library.json`; the LoRA files are never opened for writing. To use a character trained for images in video, train a Wan LoRA of the target size (musubi-tuner or AI Toolkit on 15–40 clips or images of the same fictional adult character), or generate the character's image with its image LoRA and animate it with **Animate** (image to video keeps the face from the start frame).

**Batches.** Use **Batch production** (decision 13.60): prompt lines × variations in one job, with failed variations skipped and retried on their own. Before a batch, long-form or long video is queued, the studio checks free disk under `LOCAL_GPU_DATA_DIR`: about 400 MB per video and 40 MB per image, plus 2 GB reserve, and at least 5 GB for batches and long-form.

**Queue and progress.** One prompt sits in ComfyUI at a time (`LOCAL_GPU_MAX_IN_FLIGHT`, default 1, up to 4 for multi-GPU servers). Waiting jobs show their place in line. The running job shows ComfyUI's own progress from its WebSocket: the sampler step (for example "step 12/40") and nodes done. If ComfyUI restarts and loses a prompt, the job fails after three checks with a retry message instead of showing "running" forever. Out-of-memory, missing-file and missing-node errors are rewritten into what to change. Every output is checked before it counts: a PNG signature, the MP4 `ftyp` box, then a full ffmpeg decode of the video. A corrupt file fails the job, which can be retried.

**Export.** **Download** saves one file as `artifix-<workflow>-<seed>-<job>-<file>`. **Export** copies a job's (or a batch's) outputs under the same unique names to `LOCAL_GPU_EXPORT_DIR` (default `.data/local-gpu/exports`) and never overwrites.

**Presets.** Scene presets save the prompt, negative, motion, camera and size/frames/fps/steps/CFG from the Generate form, and load them back (switching to the saved workflow). Characters stay the model + LoRA + face part.

**Content scope.** Fictional adults, non-explicit content (decision 13.60). Every prompt, motion line, preset, trigger word and LoRA file name passes the minor filter, and images to animate keep their attestation. Check each model's and LoRA's licence and the rules of the platform you publish on.

**Verified so far (2026-10-26):** in code against the mock ComfyUI (including its WebSocket), with real ffmpeg decoding, and statically against ComfyUI's source (node inputs, `/view_metadata`, WebSocket messages) and its 0.11.96 workflow templates. **Not yet verified with real inference:** no run on a GPU with the model files has been made for any 13.65 workflow.

**First real run (2026-10-27, RTX 4060 8 GB, 16 GB RAM):** `wan22-14b-i2v-lightning` from Maya's hero photo, no LoRA: 720×1280, 81 frames at 16 fps (5.06 s), 4 steps, CFG 1, seed 260627, 1080p upscale on, Smooth motion off (the RIFE pack was not installed, so 13.69 is still unmeasured). It took 82 minutes from queue to file. The face held through the whole clip (same mole, brows, eyes and earrings through a blink and a hand to the hair).

## Owner package, default character and long videos (decision 13.66)

**Owner package (install it on your own PC).** The package is the whole Artifix app as committed, without `.env` files, `.data` or the reference screenshots, encrypted with AES-256-GCM. By default it is unlocked with **Google Authenticator**, the same authenticator as your admin sign-in (decision 13.67).

One-time setup:
1. Put the same random `OWNER_PACKAGE_SECRET` (32+ characters) in `.env.local` and in the site's Vercel settings, then redeploy.
2. Make sure `APP_URL` in `.env.local` is your live site.

Then build:

```
pnpm owner:package --owner peterojosh@gmail.com
```

This writes `dist/owner/ArtifixOwner.pkg` and `dist/owner/install.mjs`. Each package gets a random id. Its key is derived from the secret, the id and the owner email, so it is stored nowhere and only that owner can unlock it. The file is safe to copy over USB or cloud storage.

On your PC (Node is already installed for Artifix):

```
node install.mjs ArtifixOwner.pkg            # asks the owner email and the 6-digit authenticator code
cd C:\ArtifixStudio\app && pnpm install
installer\ArtifixSetup.cmd                    # first time: ComfyUI, nodes, models
copy .env.example .env.local                  # set LOCAL_GPU_URL=http://127.0.0.1:8188
pnpm dev                                      # sign in with the owner account, open /admin/local-gpu
```

How the code is checked:
- The installer sends the email and code to the site (`POST /api/owner-package/unlock`). The site checks them against your enrolled authenticator, accepting each code once (shared with sign-in) or a recovery code once, and only then returns the key.
- Attempts are capped at 5 per package per 15 minutes and 20 per hour per network address. A wrong email, a non-admin account and a wrong code all get the same answer.
- Every unlock and every wrong code is emailed to `OWNER_RECOVERY_EMAIL` (set it to `peterojosh@gmail.com`).
- A 6-digit code is only safe because the site limits attempts. The file itself never contains anything a code could open offline.

Lost phone: reset the admin authenticator through the existing account recovery (recovery codes, the SMS reset, or `pnpm admin:reset-2fa`, each reported to the owner email), then enroll the new phone. Existing packages unlock with the new authenticator, since the site checks whichever one is enrolled. The site must be up to install; for an offline install, `pnpm owner:package --owner <email> --password` builds the older password package instead.

The installer writes `.data/local-gpu/owner.lock`, which holds the owner email and a hash of this PC's machine id (Windows MachineGuid). With that file present, Local GPU mode opens only for the owner's admin account (with 2FA) on this PC. Another account gets "not found", another PC is refused, and an unreadable lock keeps the studio closed. For a newer version, build a new package and run `node install.mjs ArtifixOwner.pkg --update`; it keeps `.env.local`, `.data` and the lock.

The limit, plainly: the encryption protects the package file. Once installed, the protection is your PC account, the owner sign-in with 2FA, and the lock. Someone with full control of the installed files can edit any local program, so keep the PC itself locked.

**Default character.** In Character presets, **Use by default** preselects that character in every form (Generate, Long video, Long-form). Her base prompt and seed policy always apply. Her model and LoRAs apply wherever the architecture matches, and **None** opts out for one job.

Suggested setup for a LoRA character such as Maya:
1. Copy her `.safetensors` into `ComfyUI/models/loras`, press Refresh, then Inspect in the LoRA library. It shows what her LoRA was trained for.
2. Save a character preset with her trigger word first in the base prompt, set its Architecture to what the library shows, and add a clear front-facing reference photo (attested).
3. Press **Use by default**.

**Long video (scenes).** For 30 seconds (a quick face-consistency check) or 1, 2, 5, 10 or 20 minutes. Write the scenes one per line, in order; each gets an equal share of the length. Then:
- The plan splits each scene into segments of "clips per keyframe" (default 3).
- Each segment starts from a fresh **keyframe** image of the character, so the face is renewed every few clips instead of drifting through hundreds of last-frame hand-offs. The keyframe comes either from her reference photo (Qwen Image Edit places the same person in the scene; works with any AI model photo, no LoRA needed) or from her image LoRA (Z-Image, SDXL or Flux).
- The first clip animates the keyframe (Wan 2.2 14B Lightning by default) and the next clips continue from the previous clip's last frame.
- Clips inside a segment join as seamless cuts (the repeated hand-off frame is dropped). Segments join with a short crossfade (default 0.5 s).
- The file is stitched in chunks of 24 clips (near-lossless), then in one final pass. The real clip lengths are measured first, and the result is fully decoded before it counts.
- A failed clip retries by itself twice (lost prompt, a one-off out of memory) before the job stops. **Retry** continues from the first unfinished clip.
- A Wan 14B character LoRA, if she has one, goes on every clip. An image LoRA goes on the keyframes.

The plan shows the clip count before you queue: 5 minutes is about 62 clips, 20 minutes about 246. Once this PC has finished a clip of the chosen model, the plan also shows how long the whole video will take here, from your own measured times. On the RTX 4060 8 GB with 16 GB RAM (13.59), plan on days for 5 minutes and weeks for 20; 64 GB of RAM shortens this a lot.

What it cannot do: no open video model turns a prompt into an exact 1:1 scene. Each clip follows its prompt loosely, so for important moments render a few variations (Batch production) and keep the best. The minor filter and the face attestation apply to every scene line, motion line and reference photo.

## Train a character LoRA from photos (decision 13.68)

The **Train a character LoRA from photos** panel turns uploaded photos into a LoRA without hand-editing files.

Setup, once (in `.env.local`):
- `LOCAL_TRAIN_DIR`: the AI Toolkit folder, e.g. `C:\Users\josia\AI\ai-toolkit`.
- `LOCAL_LORA_DIR`: ComfyUI's `models\loras` folder.
- Optional: `LOCAL_TRAIN_PYTHON` (default `<toolkit>\venv\Scripts\python.exe`), `LOCAL_TRAIN_TEMPLATE` (default `<toolkit>\config\maya_zimage.yaml`) and `LOCAL_TRAIN_DATASETS` (default `<toolkit>\..\datasets`).

Then:
1. Enter the character name (`lena`), a made-up trigger word (`lenaxr`) and woman, man or person.
2. Upload 10–60 photos (15–25 varied photos work best: same face, different outfits, places, light and angles), tick the attestation, and press **Train LoRA**.
3. Artifix writes `datasets\lena_zimage_v1\01.png … 01.txt …`. Each caption is the trigger word and class word, then what changes in the photo (clothes, pose, place, light), written by the local AI when Ollama runs. Without it, the caption is the trigger word alone. Captions never describe the face, so the LoRA ties the face to the trigger word, not to an outfit.
4. It copies your working training config to `config\lena_zimage_v1.yaml`, changing only the run name, trigger word, dataset folder, sample prompts and the step count (about 100 per photo, 1,500 to 3,000). Rank, learning rate, resolution, optimizer and quantization stay exactly as in your tested config.
5. It frees ComfyUI's memory and runs AI Toolkit on this GPU. The image and video queue starts nothing new until training ends. The panel shows the step counter, the log, and every checkpoint AI Toolkit saves.
6. Look at the sample photos in AI Toolkit's output folder, then press **Install** on the best checkpoint. It is copied into ComfyUI's LoRA folder as `lena_zimage_v1.safetensors` (or `lena_zimage_v1_s1500.safetensors` for an earlier one) and read by the LoRA library at once. Nothing is ever overwritten: the next training of the same character becomes `lena_zimage_v2`.

Failures: an out-of-memory stop says what to change, and **Retry** runs the same dataset again. A training that was running when Artifix restarted shows as interrupted and can be retried. One training at a time, and never while a job is running in ComfyUI.
