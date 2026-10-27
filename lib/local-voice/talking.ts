import type { ApiWorkflow } from "@/lib/local-gpu/workflows"

/**
 * Talking video (decision 13.70): Wan 2.2 S2V 14B (Apache-2.0) animates a
 * photo from a voice line, lip-synced. Follows ComfyUI's official
 * `video_wan2_2_14B_s2v` template (comfyui-workflow-templates): the fp8 S2V
 * model, shift 8, wav2vec2 audio features, 77-frame chunks at 16 fps (one
 * WanSoundImageToVideoExtend chunk per further 4.8 s of speech), the first
 * latent frame repeated and three frames dropped after decoding, exactly as
 * the template does. Quality first (13.50): the template's full branch,
 * 20 steps at CFG 6, uni_pc / simple, instead of its Lightning branch.
 * The video is written by VHS_VideoCombine with the voice as its audio.
 */

export const TALK = {
  model: "wan2.2_s2v_14B_fp8_scaled.safetensors",
  audioEncoder: "wav2vec2_large_english_fp16.safetensors",
  textEncoder: "umt5_xxl_fp8_e4m3fn_scaled.safetensors",
  vae: "wan_2.1_vae.safetensors",
  chunkFrames: 77,
  fps: 16,
  steps: 20,
  cfg: 6,
  shift: 8,
  /** 9:16 at a size an 8 GB card can take. */
  width: 480,
  height: 832,
  maxChunks: 8,
} as const

/** The official template's negative prompt (what Wan was tuned with). */
export const TALK_NEGATIVE =
  "色调艳丽，过曝，静态，细节模糊不清，字幕，风格，作品，画作，画面，静止，整体发灰，最差质量，低质量，JPEG压缩残留，丑陋的，残缺的，多余的手指，画得不好的手部，画得不好的脸部，畸形的，毁容的，形态畸形的肢体，手指融合，静止不动的画面，杂乱的背景，三条腿，背景人很多，倒着走"

/** Chunks needed for a line of `seconds` (each covers 77 frames at 16 fps). */
export function chunksFor(seconds: number): number {
  const frames = Math.ceil(Math.max(0.1, seconds) * TALK.fps)
  return Math.min(TALK.maxChunks, Math.max(1, Math.ceil(frames / TALK.chunkFrames)))
}

export function buildTalkingVideo(o: {
  image: string
  audio: string
  prompt: string
  seconds: number
  seed: number
  jobId: string
}): ApiWorkflow {
  const graph: ApiWorkflow = {
    unet: { class_type: "UNETLoader", inputs: { unet_name: TALK.model, weight_dtype: "default" } },
    model: { class_type: "ModelSamplingSD3", inputs: { model: ["unet", 0], shift: TALK.shift } },
    clip: { class_type: "CLIPLoader", inputs: { clip_name: TALK.textEncoder, type: "wan", device: "default" } },
    pos: { class_type: "CLIPTextEncode", inputs: { text: o.prompt, clip: ["clip", 0] } },
    neg: { class_type: "CLIPTextEncode", inputs: { text: TALK_NEGATIVE, clip: ["clip", 0] } },
    vae: { class_type: "VAELoader", inputs: { vae_name: TALK.vae } },
    audioEncoder: { class_type: "AudioEncoderLoader", inputs: { audio_encoder_name: TALK.audioEncoder } },
    audio: { class_type: "LoadAudio", inputs: { audio: o.audio } },
    features: { class_type: "AudioEncoderEncode", inputs: { audio_encoder: ["audioEncoder", 0], audio: ["audio", 0] } },
    photo: { class_type: "LoadImage", inputs: { image: o.image } },
    start: {
      class_type: "WanSoundImageToVideo",
      inputs: {
        positive: ["pos", 0],
        negative: ["neg", 0],
        vae: ["vae", 0],
        width: TALK.width,
        height: TALK.height,
        length: TALK.chunkFrames,
        batch_size: 1,
        audio_encoder_output: ["features", 0],
        ref_image: ["photo", 0],
      },
    },
  }
  const sample = (id: string, cond: string) => {
    graph[id] = {
      class_type: "KSampler",
      inputs: {
        model: ["model", 0],
        positive: [cond, 0],
        negative: [cond, 1],
        latent_image: [cond, 2],
        seed: o.seed,
        steps: TALK.steps,
        cfg: TALK.cfg,
        sampler_name: "uni_pc",
        scheduler: "simple",
        denoise: 1,
      },
    }
  }
  sample("sample0", "start")
  let latent = "sample0"
  for (let i = 1; i < chunksFor(o.seconds); i++) {
    graph[`extend${i}`] = {
      class_type: "WanSoundImageToVideoExtend",
      inputs: {
        positive: ["pos", 0],
        negative: ["neg", 0],
        vae: ["vae", 0],
        length: TALK.chunkFrames,
        video_latent: [latent, 0],
        audio_encoder_output: ["features", 0],
        ref_image: ["photo", 0],
      },
    }
    sample(`sample${i}`, `extend${i}`)
    graph[`joined${i}`] = {
      class_type: "LatentConcat",
      inputs: { samples1: [latent, 0], samples2: [`sample${i}`, 0], dim: "t" },
    }
    latent = `joined${i}`
  }
  graph.first = { class_type: "LatentCut", inputs: { samples: [latent, 0], dim: "t", index: 0, amount: 1 } }
  graph.full = { class_type: "LatentConcat", inputs: { samples1: ["first", 0], samples2: [latent, 0], dim: "t" } }
  graph.decode = { class_type: "VAEDecode", inputs: { samples: ["full", 0], vae: ["vae", 0] } }
  graph.frames = { class_type: "ImageFromBatch", inputs: { image: ["decode", 0], batch_index: 3, length: 4096 } }
  graph.video = {
    class_type: "VHS_VideoCombine",
    inputs: {
      images: ["frames", 0],
      audio: ["audio", 0],
      frame_rate: TALK.fps,
      loop_count: 0,
      filename_prefix: `artifix/talk-${o.jobId}`,
      format: "video/h264-mp4",
      pix_fmt: "yuv420p",
      crf: 17,
      save_metadata: true,
      pingpong: false,
      save_output: true,
      trim_to_audio: true,
    },
  }
  return graph
}
