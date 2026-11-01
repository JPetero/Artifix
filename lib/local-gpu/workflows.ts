import fluxGguf from "./templates/flux-gguf.json" with { type: "json" }
import h3I2v from "./templates/minimax-h3-i2v.json" with { type: "json" }
import h3T2v from "./templates/minimax-h3-t2v.json" with { type: "json" }
import qwenEdit from "./templates/qwen-edit.json" with { type: "json" }
import sdxlFaceId from "./templates/sdxl-faceid.json" with { type: "json" }
import sdxlI2i from "./templates/sdxl-i2i.json" with { type: "json" }
import sdxlT2i from "./templates/sdxl-t2i.json" with { type: "json" }
import upscale from "./templates/upscale.json" with { type: "json" }
import wanI2v from "./templates/wan-i2v.json" with { type: "json" }
import wanT2v from "./templates/wan-t2v.json" with { type: "json" }
import wan22I2v from "./templates/wan22-i2v.json" with { type: "json" }
import wan22T2v from "./templates/wan22-t2v.json" with { type: "json" }
import wan22I2v14b from "./templates/wan22-14b-i2v.json" with { type: "json" }
import wan22T2v14b from "./templates/wan22-14b-t2v.json" with { type: "json" }
import zImage from "./templates/z-image-t2i.json" with { type: "json" }
import qwenImage from "./templates/qwen-image-t2i.json" with { type: "json" }
import krea2 from "./templates/krea2-t2i.json" with { type: "json" }

import { modelArchitecture, type Architecture } from "./lora-compat"

/**
 * Bundled ComfyUI workflows in API format (the JSON "Save (API)" exports),
 * with `{{name}}` placeholders. A value that is exactly "{{name}}" becomes
 * the typed parameter (number, string); a placeholder inside a longer
 * string is replaced as text. Defaults are tuned for 8 GB VRAM: native
 * resolutions, tiled VAE decode, fp8 text encoders, GGUF Flux, Wan 1.3B.
 */

export type ApiWorkflow = Record<
  string,
  { class_type: string; inputs: Record<string, unknown>; _meta?: unknown }
>

export type WorkflowId =
  | "sdxl-t2i"
  | "sdxl-i2i"
  | "sdxl-faceid"
  | "flux-gguf"
  | "wan-t2v"
  | "wan-i2v"
  | "wan22-t2v"
  | "wan22-i2v"
  | "z-image"
  | "krea2"
  | "qwen-edit"
  | "qwen-image"
  | "wan22-14b-i2v"
  | "wan22-14b-i2v-lightning"
  | "wan22-14b-t2v"
  | "wan22-14b-t2v-lightning"
  | "minimax-h3-t2v"
  | "minimax-h3-i2v"
  | "upscale"

/** Which object_info list feeds the main model selector. */
export type ModelSource = "checkpoints" | "unets" | "gguf"

export type WorkflowParams = {
  prompt: string
  negative: string
  seed: number
  steps: number
  cfg: number
  width: number
  height: number
  sampler: string
  scheduler: string
  /** The main model file (checkpoint, diffusion model or GGUF). */
  model: string
  /** Up to 4 LoRAs, chained after the model loader. */
  loras?: { name: string; strength: number }[]
  /** Impact Pack FaceDetailer pass after sampling (SDXL workflows). */
  faceDetail?: boolean
  /** Core-node hires pass: latent upscale + low-denoise resample (SDXL). */
  refine?: boolean
  /** Real-ESRGAN every frame to a 1920 px long side (Wan 2.2, 13.52). */
  upscale1080?: boolean
  /**
   * SeedVR2 3B upscale (decision 13.88): videos to a 1920 px long side, in
   * place of the Real-ESRGAN 1080p pass; images to twice their size, in
   * place of the refine pass (13.89).
   */
  hd?: boolean
  /**
   * Detail pass (decision 13.91): the image redrawn at 1.5× in pixel space
   * at a low denoise, before SeedVR2; images only.
   */
  detail?: boolean
  /** Face repair (decision 13.91): each face redrawn at 1024 px; images only. */
  faceFix?: boolean
  /** Hand repair with the Impact Pack's detailer (13.92). Images only. */
  handFix?: boolean
  /**
   * Normalized Attention Guidance (decision 13.99) on Lightning video: at
   * CFG 1 the negative prompt is otherwise ignored.
   */
  nag?: boolean
  /**
   * Motion steps (decision 13.114) on Lightning video: two real-CFG steps on
   * the high-noise expert without Lightning before its four steps.
   */
  motion?: boolean
  /**
   * Face pass (decision 13.140) on Lightning image-to-video: the main face
   * re-rendered at 512 px through the clip and pasted into the finished frames.
   */
  videoFace?: boolean
  /**
   * Blend the 30% Real-ESRGAN inside ArtifixUpscaleFrames, frame by frame
   * (decision 13.145), when the installed node has its `strength` input.
   */
  upscaleInNode?: boolean
  /**
   * Qwen Image Edit in 4 steps with lightx2v's Lightning LoRA (decision
   * 13.147), when it is installed: 2¼ min a picture instead of 10 on 8 GB.
   */
  editLightning?: boolean
  /**
   * MiniMax H3 at 10 steps with LoRAtech's realism LoRAs (decision
   * 13.159), when installed: about 4½ min a 5 s clip on 8 GB.
   */
  h3Realism?: boolean
  /** H3's sound through our hiss filter (decision 13.161), when installed. */
  cleanAudio?: boolean
  /**
   * Up to two more reference images for Qwen Image Edit (decision 13.148):
   * more of the character's face, or an outfit, beside the first.
   */
  moreImages?: string[]
  /**
   * Photo pass (decision 13.152) on Qwen Image Edit pictures: Z-Image redraws
   * the picture at denoise 0.55 for real texture, and the face from the edit
   * is pasted back, so the person stays the same.
   */
  photoPass?: boolean
  /**
   * Hand repair after the photo pass (decision 13.153): the Impact Pack
   * detailer with Z-Image on each hand (denoise 0.45).
   */
  photoDetail?: boolean
  /** Images rendered in one batch for best-of-N picking (13.91); 1–4. */
  batch?: number
  /**
   * RIFE frame interpolation before the video is encoded (decision 13.69):
   * the "RIFE VFI" inputs read from /object_info by `smoothInputs`, without
   * `frames`. Doubles the frame rate (16 → 32 fps); absent when off.
   */
  smooth?: SmoothInputs
  /** An uploaded ComfyUI input image name (face, start frame or source). */
  image?: string
  denoise: number
  faceWeight: number
  frames: number
  fps: number
  upscaleBy: number
  upscaleModel: string
}

type WorkflowSpec = {
  id: WorkflowId
  label: string
  output: "image" | "video"
  template: ApiWorkflow
  modelSource: ModelSource
  /** The template placeholder that receives `model`. */
  modelKey: "checkpoint" | "unet" | "videoModel"
  /** The template placeholder that receives `image`, when one is needed. */
  imageKey?: "referenceImage" | "startImage" | "sourceImage"
  /** True when the image is a face/person reference: attestation required. */
  faceReference: boolean
  /** Where a LoRA attaches: the model output and (SDXL) the CLIP output. */
  lora: { node: string; clip: boolean }
  /**
   * More model loaders that take the same LoRAs (Wan 2.2 14B: the low-noise
   * expert, which draws the fine detail and identity, decision 13.65).
   */
  loraAlso?: string[]
  /** The model architecture, for LoRA compatibility (decision 13.65). */
  architecture: {
    family:
      | "sdxl"
      | "flux"
      | "wan"
      | "z-image"
      | "qwen-image"
      | "minimax-h3"
      | "krea2"
    default: Architecture
  }
  /** The hires pass (applyRefine); defaults to the FaceDetailer flag. */
  refine?: boolean
  /** True when the FaceDetailer pass can run (SDXL image workflows). */
  faceDetail: boolean
  /** Wan 2.2 14B: the lightx2v 4-step LoRA on both experts (decision 13.59). */
  lightning?: { high: string; low: string }
  /** True when the 1080p frame upscale can run (Wan 2.2 video). */
  upscale1080?: boolean
  /** Frame grid when not Wan's 4n+1 (offset + step·k, up to max). */
  frameGrid?: { offset: number; step: number; max: number }
  /** Size step and largest side when not the defaults (16 and 1280 for video). */
  size?: { step: number; max: number }
  defaults: Partial<WorkflowParams>
}

/**
 * Photoreal defaults (decision 13.47): RealVisXL V5 (falls back to whatever
 * checkpoint is picked), the SDE sampler and a low CFG, since CFG above ~6
 * is what makes SDXL skin waxy and over-sharpened. The negative prompt
 * steers away from the "obviously AI" look.
 */
export const REALISM_NEGATIVE =
  "plastic skin, airbrushed, waxy, smooth skin, doll, cgi, 3d render, illustration, painting, cartoon, anime, oversaturated, overexposed, hdr, beauty filter, lowres, blurry, jpeg artifacts, watermark, text, deformed hands, extra fingers, distorted face, heterochromia, mismatched eyes, different eye colors, asymmetrical eyes, uneven pupils, cross-eyed, lazy eye"

const SDXL_DEFAULTS: Partial<WorkflowParams> = {
  width: 1024,
  height: 1024,
  steps: 32,
  cfg: 4.5,
  sampler: "dpmpp_2m_sde",
  scheduler: "karras",
  negative: REALISM_NEGATIVE,
  model: "RealVisXL_V5.0_fp16.safetensors",
}

const WAN_DEFAULTS: Partial<WorkflowParams> = {
  width: 832,
  height: 480,
  frames: 81,
  fps: 16,
  steps: 30,
  cfg: 6,
  sampler: "uni_pc",
  scheduler: "simple",
}

/**
 * Wan 2.2 TI2V 5B (Apache-2.0, decision 13.47): 1280×704 at 24 fps, 121
 * frames (~5 s), the Wan 2.2 VAE and the same umt5 text encoder as 2.1.
 * Runs on 8 GB through ComfyUI's dynamic VRAM (weights stream from RAM).
 */
const WAN22_DEFAULTS: Partial<WorkflowParams> = {
  width: 1280,
  height: 704,
  frames: 121,
  fps: 24,
  // Wan 2.2 TI2V-5B reference setting (decision 13.50: quality over time).
  steps: 50,
  cfg: 5,
  sampler: "uni_pc",
  scheduler: "simple",
  negative:
    "cartoon, cgi, 3d render, plastic, waxy skin, oversaturated, overexposed, static frame, blurry details, morphing, warping, flicker, subtitles, text, watermark, low quality, jpeg artifacts, deformed hands, extra fingers, distorted face",
  model: "wan2.2_ti2v_5B_fp16.safetensors",
}

/**
 * MiniMax H3 (decision 13.53), the official ComfyUI local workflow
 * (comfyui_workflow_templates video_minimax_h3_t2v / i2v, Comfy-Org/MiniMax-H3
 * files): 1344×768, 124 frames at 24 fps (~5 s, the model's 17k+5 grid),
 * res_multistep / simple, 20 steps without the turbo LoRA, with sound. The
 * pruned int8 model (21 GB) and the NVFP4 Qwen3-VL-32B encoder (15.7 GB) do
 * not fit an 8 GB GPU with 16 GB RAM, so ComfyUI streams them from disk:
 * same result, far slower; more RAM/VRAM makes it faster (13.50). License:
 * MiniMax H3 Community License (not for the EU, UK, US or South Korea;
 * show "MiniMax H3").
 */
const H3_DEFAULTS: Partial<WorkflowParams> = {
  width: 1344,
  height: 768,
  frames: 124,
  fps: 24,
  steps: 20,
  cfg: 1,
  sampler: "res_multistep",
  scheduler: "simple",
  negative: "",
  model: "minimax_h3_fl2va_pruned_int8_convrot.safetensors",
}

const H3_FRAMES = { offset: 5, step: 17, max: 362 }
const H3_SIZE = { step: 32, max: 1344 }

/**
 * AI OFM pipeline (decision 13.54), all Apache-2.0, from ComfyUI's official
 * local templates (comfyui_workflow_templates 0.11.89):
 * - Z-Image (base, image_z_image): the hero photo. 25 steps, CFG 4,
 *   res_multistep / simple, AuraFlow shift 3; 896×1152 portrait plus our
 *   hires pass (applyRefine) for skin and eyes.
 * - Qwen-Image-Edit-2511 (image_qwen_image_edit_2511, without the 4-step
 *   Lightning LoRA): the same person in a new scene from the hero photo.
 *   40 steps, CFG 4, euler / simple, shift 3.1, CFGNorm.
 * - Wan 2.2 14B image to video (video_wan2_2_14B_i2v, without lightx2v):
 *   the high-noise expert for the first half of the steps, the low-noise
 *   expert for the rest; shift 5, CFG 3.5, euler / simple. 40 steps (the
 *   Wan 2.2 reference; the template uses 20), 81 frames at 16 fps (~5 s),
 *   720×1280 portrait, then the 1080p upscale (13.52).
 */
const Z_IMAGE_DEFAULTS: Partial<WorkflowParams> = {
  width: 896,
  height: 1152,
  steps: 25,
  cfg: 4,
  sampler: "res_multistep",
  scheduler: "simple",
  // The teal-and-orange grade Z-Image falls into without a color cue (13.91).
  negative: `${REALISM_NEGATIVE}, teal and orange color grade, color cast, muddy shadows`,
  // Comfy-Org's int8 build (6.2 GB) fits an 8 GB card; the 12.3 GB bf16
  // swapped and ran 2-3x slower with the same picture (13.92).
  model: "z_image_int8_convrot.safetensors",
}

/**
 * Krea 2 Turbo (Comfy-Org's image_krea2_turbo_t2i template): a distilled
 * model, so 8 steps at CFG 1 with a zeroed negative; euler / simple.
 */
const KREA2_DEFAULTS: Partial<WorkflowParams> = {
  width: 896,
  height: 1152,
  steps: 8,
  cfg: 1,
  sampler: "euler",
  scheduler: "simple",
  model: "krea2_turbo_fp8_scaled.safetensors",
}

const QWEN_EDIT_DEFAULTS: Partial<WorkflowParams> = {
  steps: 40,
  cfg: 4,
  sampler: "euler",
  scheduler: "simple",
  negative: "",
  model: "qwen_image_edit_2511_fp8mixed.safetensors",
}

/**
 * Qwen-Image 2512 (decision 13.91) with lightx2v's 8-step Lightning LoRA,
 * as their model card runs it: 8 steps at CFG 1, euler / simple, shift 3.1
 * (Comfy-Org's qwen_image template). The model that draws legible text.
 */
const QWEN_IMAGE_DEFAULTS: Partial<WorkflowParams> = {
  width: 928,
  height: 1232,
  steps: 8,
  cfg: 1,
  sampler: "euler",
  scheduler: "simple",
  negative: "",
  model: "qwen_image_2512_fp8_e4m3fn.safetensors",
}

const WAN22_14B_DEFAULTS: Partial<WorkflowParams> = {
  width: 720,
  height: 1280,
  frames: 81,
  fps: 16,
  steps: 40,
  cfg: 3.5,
  sampler: "euler",
  scheduler: "simple",
  negative: WAN22_DEFAULTS.negative,
  model: "wan2.2_i2v_high_noise_14B_fp8_scaled.safetensors",
}

/** The Lightning LoRA files (Comfy-Org Wan 2.2 repackage, 1.2 GB each). */
export const LIGHTNING_LORAS = {
  high: "wan2.2_i2v_lightx2v_4steps_lora_v1_high_noise.safetensors",
  low: "wan2.2_i2v_lightx2v_4steps_lora_v1_low_noise.safetensors",
}

/** The text-to-video pair from the video_wan2_2_14B_t2v template (13.65). */
export const T2V_LIGHTNING_LORAS = {
  high: "wan2.2_t2v_lightx2v_4steps_lora_v1.1_high_noise.safetensors",
  low: "wan2.2_t2v_lightx2v_4steps_lora_v1.1_low_noise.safetensors",
}

export const WORKFLOWS: Record<WorkflowId, WorkflowSpec> = {
  "sdxl-t2i": {
    id: "sdxl-t2i",
    label: "SDXL text to image",
    output: "image",
    template: sdxlT2i as ApiWorkflow,
    modelSource: "checkpoints",
    modelKey: "checkpoint",
    faceReference: false,
    lora: { node: "4", clip: true },
    architecture: { family: "sdxl", default: "sdxl" },
    faceDetail: true,
    defaults: SDXL_DEFAULTS,
  },
  "sdxl-i2i": {
    id: "sdxl-i2i",
    label: "SDXL image to image",
    output: "image",
    template: sdxlI2i as ApiWorkflow,
    modelSource: "checkpoints",
    modelKey: "checkpoint",
    imageKey: "referenceImage",
    faceReference: true,
    lora: { node: "4", clip: true },
    architecture: { family: "sdxl", default: "sdxl" },
    faceDetail: true,
    defaults: { ...SDXL_DEFAULTS, denoise: 0.55 },
  },
  "sdxl-faceid": {
    id: "sdxl-faceid",
    label: "SDXL face reference (IP-Adapter FaceID Plus V2)",
    output: "image",
    template: sdxlFaceId as ApiWorkflow,
    modelSource: "checkpoints",
    modelKey: "checkpoint",
    imageKey: "referenceImage",
    faceReference: true,
    lora: { node: "4", clip: true },
    architecture: { family: "sdxl", default: "sdxl" },
    faceDetail: true,
    defaults: { ...SDXL_DEFAULTS, faceWeight: 0.85 },
  },
  "flux-gguf": {
    id: "flux-gguf",
    label: "Flux GGUF (Q4/Q5) text to image",
    output: "image",
    template: fluxGguf as ApiWorkflow,
    modelSource: "gguf",
    modelKey: "unet",
    faceReference: false,
    lora: { node: "1", clip: false },
    architecture: { family: "flux", default: "flux" },
    faceDetail: false,
    defaults: {
      width: 1024,
      height: 1024,
      steps: 20,
      // FluxGuidance (KSampler cfg stays 1).
      cfg: 3.5,
      sampler: "euler",
      scheduler: "simple",
      model: "flux1-schnell-Q4_K_S.gguf",
    },
  },
  "wan-t2v": {
    id: "wan-t2v",
    label: "Wan 2.1 1.3B text to video (480p, ~5 s)",
    output: "video",
    template: wanT2v as ApiWorkflow,
    modelSource: "unets",
    modelKey: "videoModel",
    faceReference: false,
    lora: { node: "37", clip: false },
    architecture: { family: "wan", default: "wan21-1.3b" },
    faceDetail: false,
    defaults: { ...WAN_DEFAULTS, model: "wan2.1_t2v_1.3B_fp16.safetensors" },
  },
  "wan-i2v": {
    id: "wan-i2v",
    label: "Wan 2.1 Fun 1.3B image to video (480p, ~5 s)",
    output: "video",
    template: wanI2v as ApiWorkflow,
    modelSource: "unets",
    modelKey: "videoModel",
    imageKey: "startImage",
    faceReference: true,
    lora: { node: "37", clip: false },
    architecture: { family: "wan", default: "wan21-1.3b" },
    faceDetail: false,
    defaults: {
      ...WAN_DEFAULTS,
      model: "wan2.1_fun_inp_1.3B_bf16.safetensors",
    },
  },
  "wan22-t2v": {
    id: "wan22-t2v",
    label: "Wan 2.2 5B text to video (720p, ~5 s, best quality)",
    output: "video",
    template: wan22T2v as ApiWorkflow,
    modelSource: "unets",
    modelKey: "videoModel",
    faceReference: false,
    lora: { node: "37", clip: false },
    architecture: { family: "wan", default: "wan22-5b" },
    faceDetail: false,
    upscale1080: true,
    defaults: WAN22_DEFAULTS,
  },
  "wan22-i2v": {
    id: "wan22-i2v",
    label: "Wan 2.2 5B image to video (720p, ~5 s, best quality)",
    output: "video",
    template: wan22I2v as ApiWorkflow,
    modelSource: "unets",
    modelKey: "videoModel",
    imageKey: "startImage",
    faceReference: true,
    lora: { node: "37", clip: false },
    architecture: { family: "wan", default: "wan22-5b" },
    faceDetail: false,
    upscale1080: true,
    defaults: WAN22_DEFAULTS,
  },
  "z-image": {
    id: "z-image",
    label: "Z-Image photo (photoreal people, start here)",
    output: "image",
    template: zImage as ApiWorkflow,
    modelSource: "unets",
    modelKey: "unet",
    faceReference: false,
    lora: { node: "66", clip: false },
    architecture: { family: "z-image", default: "z-image" },
    faceDetail: false,
    refine: true,
    size: { step: 16, max: 2048 },
    defaults: Z_IMAGE_DEFAULTS,
  },
  krea2: {
    id: "krea2",
    label: "Krea 2 Turbo (fast, natural photos)",
    output: "image",
    template: krea2 as ApiWorkflow,
    modelSource: "unets",
    modelKey: "unet",
    faceReference: false,
    lora: { node: "10", clip: false },
    architecture: { family: "krea2", default: "krea2" },
    faceDetail: false,
    size: { step: 16, max: 2048 },
    defaults: KREA2_DEFAULTS,
  },
  "qwen-edit": {
    id: "qwen-edit",
    label: "Qwen Image Edit (same person, new scene or outfit)",
    output: "image",
    template: qwenEdit as ApiWorkflow,
    modelSource: "unets",
    modelKey: "unet",
    imageKey: "referenceImage",
    faceReference: true,
    lora: { node: "161", clip: false },
    architecture: { family: "qwen-image", default: "qwen-image" },
    faceDetail: false,
    refine: false,
    defaults: QWEN_EDIT_DEFAULTS,
  },
  "qwen-image": {
    id: "qwen-image",
    label: "Qwen-Image 2512 Lightning (readable text, signs, labels)",
    output: "image",
    template: qwenImage as ApiWorkflow,
    modelSource: "unets",
    modelKey: "unet",
    faceReference: false,
    lora: { node: "1", clip: false },
    architecture: { family: "qwen-image", default: "qwen-image" },
    faceDetail: false,
    refine: false,
    size: { step: 16, max: 1664 },
    defaults: QWEN_IMAGE_DEFAULTS,
  },
  "wan22-14b-i2v": {
    id: "wan22-14b-i2v",
    label: "Wan 2.2 14B photo to video (best realism, ~5 s)",
    output: "video",
    template: wan22I2v14b as ApiWorkflow,
    modelSource: "unets",
    modelKey: "videoModel",
    imageKey: "startImage",
    faceReference: true,
    lora: { node: "95", clip: false },
    loraAlso: ["96"],
    architecture: { family: "wan", default: "wan-14b" },
    faceDetail: false,
    upscale1080: true,
    defaults: WAN22_14B_DEFAULTS,
  },
  "wan22-14b-i2v-lightning": {
    id: "wan22-14b-i2v-lightning",
    label: "Wan 2.2 14B photo to video, Lightning 4-step (hours, not days)",
    output: "video",
    template: wan22I2v14b as ApiWorkflow,
    modelSource: "unets",
    modelKey: "videoModel",
    imageKey: "startImage",
    faceReference: true,
    lora: { node: "95", clip: false },
    loraAlso: ["96"],
    architecture: { family: "wan", default: "wan-14b" },
    faceDetail: false,
    upscale1080: true,
    lightning: LIGHTNING_LORAS,
    // The official template's Lightning settings: 4 steps, CFG 1, the
    // experts swapping after step 2 (halfSteps).
    defaults: { ...WAN22_14B_DEFAULTS, steps: 4, cfg: 1 },
  },
  "wan22-14b-t2v": {
    id: "wan22-14b-t2v",
    label: "Wan 2.2 14B text to video (best realism, ~5 s, slow on 8 GB)",
    output: "video",
    template: wan22T2v14b as ApiWorkflow,
    modelSource: "unets",
    modelKey: "videoModel",
    faceReference: false,
    lora: { node: "95", clip: false },
    loraAlso: ["96"],
    architecture: { family: "wan", default: "wan-14b" },
    faceDetail: false,
    upscale1080: true,
    // ComfyUI's video_wan2_2_14B_t2v template (workflow templates 0.11.96):
    // shift 5, euler / simple, experts swapping halfway; without its 4-step
    // LoRA, 40 steps at CFG 3.5 as for 14B I2V (13.54).
    defaults: {
      ...WAN22_14B_DEFAULTS,
      model: "wan2.2_t2v_high_noise_14B_fp8_scaled.safetensors",
    },
  },
  "wan22-14b-t2v-lightning": {
    id: "wan22-14b-t2v-lightning",
    label: "Wan 2.2 14B text to video, Lightning 4-step (hours, not days)",
    output: "video",
    template: wan22T2v14b as ApiWorkflow,
    modelSource: "unets",
    modelKey: "videoModel",
    faceReference: false,
    lora: { node: "95", clip: false },
    loraAlso: ["96"],
    architecture: { family: "wan", default: "wan-14b" },
    faceDetail: false,
    upscale1080: true,
    lightning: T2V_LIGHTNING_LORAS,
    // The template as shipped: 4 steps, CFG 1, the experts swapping after 2.
    defaults: {
      ...WAN22_14B_DEFAULTS,
      steps: 4,
      cfg: 1,
      model: "wan2.2_t2v_high_noise_14B_fp8_scaled.safetensors",
    },
  },
  "minimax-h3-t2v": {
    id: "minimax-h3-t2v",
    label: "MiniMax H3 text to video (768p, ~5 s, with sound)",
    output: "video",
    template: h3T2v as ApiWorkflow,
    modelSource: "unets",
    modelKey: "videoModel",
    faceReference: false,
    lora: { node: "1", clip: false },
    architecture: { family: "minimax-h3", default: "minimax-h3" },
    faceDetail: false,
    upscale1080: true,
    frameGrid: H3_FRAMES,
    size: H3_SIZE,
    defaults: H3_DEFAULTS,
  },
  "minimax-h3-i2v": {
    id: "minimax-h3-i2v",
    label: "MiniMax H3 image to video (768p, ~5 s, with sound)",
    output: "video",
    template: h3I2v as ApiWorkflow,
    modelSource: "unets",
    modelKey: "videoModel",
    imageKey: "startImage",
    faceReference: true,
    lora: { node: "1", clip: false },
    architecture: { family: "minimax-h3", default: "minimax-h3" },
    faceDetail: false,
    upscale1080: true,
    frameGrid: H3_FRAMES,
    size: H3_SIZE,
    defaults: H3_DEFAULTS,
  },
  upscale: {
    id: "upscale",
    label: "Tiled upscale to 2K/4K (Ultimate SD Upscale)",
    output: "image",
    template: upscale as ApiWorkflow,
    modelSource: "checkpoints",
    modelKey: "checkpoint",
    imageKey: "sourceImage",
    faceReference: true,
    lora: { node: "2", clip: true },
    architecture: { family: "sdxl", default: "sdxl" },
    faceDetail: false,
    defaults: {
      ...SDXL_DEFAULTS,
      steps: 20,
      cfg: 5,
      denoise: 0.3,
      upscaleBy: 2,
    },
  },
}

export const WORKFLOW_IDS = Object.keys(WORKFLOWS) as WorkflowId[]

export function isWorkflowId(value: unknown): value is WorkflowId {
  return typeof value === "string" && value in WORKFLOWS
}

/** The architecture of `id` running `model` (a Wan file name sets its size). */
export function workflowArchitecture(
  id: WorkflowId,
  model?: string
): Architecture {
  const { family, default: fallback } = WORKFLOWS[id].architecture
  return modelArchitecture(family, fallback, model)
}

/** Wan 2.2 workflows (a Wan 2.1 I2V LoRA's image attention has no target). */
export function isWan22(id: WorkflowId): boolean {
  return id.startsWith("wan22")
}

const BASE_DEFAULTS: WorkflowParams = {
  prompt: "",
  negative: "lowres, blurry, watermark, text, deformed",
  seed: 0,
  steps: 25,
  cfg: 6,
  width: 1024,
  height: 1024,
  sampler: "euler",
  scheduler: "normal",
  model: "",
  denoise: 1,
  faceWeight: 0.85,
  frames: 81,
  fps: 16,
  upscaleBy: 2,
  // RealESRGAN x4plus: BSD-3-Clause (4x-UltraSharp is non-commercial).
  upscaleModel: "RealESRGAN_x4plus.pth",
}

const FILE_NAME = /^[\w][\w .()+\-/]{0,199}$/
const SAMPLER = /^[a-z0-9_]{1,40}$/

function clamp(value: unknown, min: number, max: number, fallback: number) {
  const n = typeof value === "string" ? Number(value) : value
  if (typeof n !== "number" || !Number.isFinite(n)) return fallback
  return Math.min(max, Math.max(min, n))
}

function fileName(value: unknown, label: string): string {
  if (
    typeof value !== "string" ||
    !FILE_NAME.test(value) ||
    value.includes("..")
  )
    throw new Error(`Invalid ${label}.`)
  return value
}

/** Defaults, then the caller's values, clamped to safe ranges. */
export function resolveParams(
  id: WorkflowId,
  input: Partial<WorkflowParams>
): WorkflowParams {
  const spec = WORKFLOWS[id]
  const merged = {
    ...BASE_DEFAULTS,
    ...spec.defaults,
    ...stripUndefined(input),
  }
  const video = spec.output === "video"
  const step = spec.size?.step ?? (video ? 16 : 8)
  const maxSide = spec.size?.max ?? (video ? 1280 : 2048)
  const size = (v: unknown, fallback: number) =>
    Math.round(clamp(v, 256, maxSide, fallback) / step) * step
  // Wan latents need 4n+1 frames; H3 uses its own grid (17k+5).
  const grid = spec.frameGrid ?? { offset: 1, step: 4, max: 129 }
  const frames =
    Math.round(
      (clamp(merged.frames, Math.max(5, grid.offset), grid.max, 81) -
        grid.offset) /
        grid.step
    ) *
      grid.step +
    grid.offset
  const params: WorkflowParams = {
    prompt: String(merged.prompt ?? "").slice(0, 4000),
    negative: String(merged.negative ?? "").slice(0, 2000),
    seed: Math.floor(clamp(merged.seed, 0, 2 ** 48, 0)),
    steps: Math.round(clamp(merged.steps, 1, 150, 25)),
    cfg: clamp(merged.cfg, 0, 30, 6),
    width: size(merged.width, video ? 832 : 1024),
    height: size(merged.height, video ? 480 : 1024),
    sampler: SAMPLER.test(String(merged.sampler)) ? merged.sampler : "euler",
    scheduler: SAMPLER.test(String(merged.scheduler))
      ? merged.scheduler
      : "normal",
    model: fileName(merged.model, "model"),
    denoise: clamp(merged.denoise, 0, 1, 1),
    faceWeight: clamp(merged.faceWeight, 0, 2, 0.85),
    frames,
    fps: Math.round(clamp(merged.fps, 4, 30, 16)),
    upscaleBy: clamp(merged.upscaleBy, 1, 4, 2),
    upscaleModel: fileName(merged.upscaleModel, "upscale model"),
  }
  const loras = (merged.loras ?? []).filter((l) => l?.name).slice(0, 4)
  if (loras.length)
    params.loras = loras.map((l) => ({
      name: fileName(l.name, "LoRA"),
      strength: clamp(l.strength, -2, 2, 0.8),
    }))
  params.faceDetail = Boolean(merged.faceDetail && spec.faceDetail)
  // The hires pass runs on the same SDXL image workflows as FaceDetailer.
  params.refine = merged.refine !== false && (spec.refine ?? spec.faceDetail)
  params.upscale1080 = merged.upscale1080 !== false && spec.upscale1080 === true
  params.hd = merged.hd === true
  params.detail = !video && merged.detail === true
  params.faceFix = !video && merged.faceFix === true
  params.handFix = !video && merged.handFix === true
  params.nag = video && merged.nag === true
  params.motion = video && merged.motion === true
  params.videoFace = video && merged.videoFace === true
  params.upscaleInNode = video && merged.upscaleInNode === true
  params.editLightning = id === "qwen-edit" && merged.editLightning === true
  params.h3Realism = id.startsWith("minimax-h3") && merged.h3Realism === true
  params.cleanAudio = id.startsWith("minimax-h3") && merged.cleanAudio === true
  params.photoPass = id === "qwen-edit" && merged.photoPass === true
  params.photoDetail = params.photoPass && merged.photoDetail === true
  if (!video && merged.batch && merged.batch > 1)
    params.batch = Math.round(clamp(merged.batch, 1, 4, 1))
  if (params.hd) {
    params.upscale1080 = false
    params.refine = false
  }
  if (video && merged.smooth) params.smooth = cleanSmooth(merged.smooth)
  if (spec.imageKey) {
    if (!merged.image) throw new Error("This workflow needs an image.")
    params.image = fileName(merged.image, "image")
  }
  if (id === "qwen-edit" && Array.isArray(merged.moreImages))
    params.moreImages = merged.moreImages
      .slice(0, 2)
      .map((value) => fileName(value, "image"))
  return params
}

function stripUndefined<T extends object>(value: T): Partial<T> {
  return Object.fromEntries(
    Object.entries(value).filter(([, v]) => v !== undefined && v !== "")
  ) as Partial<T>
}

const PLACEHOLDER = /\{\{(\w+)\}\}/g
const EXACT = /^\{\{(\w+)\}\}$/

/** Replaces every placeholder; throws on a placeholder without a value. */
export function fillTemplate(
  template: ApiWorkflow,
  values: Record<string, string | number>
): ApiWorkflow {
  const take = (key: string) => {
    if (!(key in values)) throw new Error(`Missing workflow value: ${key}`)
    return values[key]!
  }
  const visit = (value: unknown): unknown => {
    if (typeof value === "string") {
      const exact = EXACT.exec(value)
      if (exact) return take(exact[1]!)
      return value.replace(PLACEHOLDER, (_, key: string) => String(take(key)))
    }
    if (Array.isArray(value)) return value.map(visit)
    if (value && typeof value === "object")
      return Object.fromEntries(
        Object.entries(value).map(([k, v]) => [k, visit(v)])
      )
    return value
  }
  return visit(template) as ApiWorkflow
}

/**
 * Inserts a LoRA after the model loader: LoraLoader (model + CLIP) for SDXL,
 * LoraLoaderModelOnly for Flux and Wan; every link from the loader's model
 * (and CLIP) output is rewired through it.
 */
export function applyLora(
  workflow: ApiWorkflow,
  target: { node: string; clip: boolean },
  lora: { name: string; strength: number },
  LORA_NODE = "lora"
): ApiWorkflow {
  const out: ApiWorkflow = structuredClone(workflow)
  const isLink = (v: unknown, index: number) =>
    Array.isArray(v) && v[0] === target.node && v[1] === index
  for (const node of Object.values(out))
    for (const [key, value] of Object.entries(node.inputs)) {
      if (isLink(value, 0)) node.inputs[key] = [LORA_NODE, 0]
      else if (target.clip && isLink(value, 1))
        node.inputs[key] = [LORA_NODE, 1]
    }
  out[LORA_NODE] = target.clip
    ? {
        class_type: "LoraLoader",
        inputs: {
          model: [target.node, 0],
          clip: [target.node, 1],
          lora_name: lora.name,
          strength_model: lora.strength,
          strength_clip: lora.strength,
        },
      }
    : {
        class_type: "LoraLoaderModelOnly",
        inputs: {
          model: [target.node, 0],
          lora_name: lora.name,
          strength_model: lora.strength,
        },
      }
  return out
}

/** The ready-to-submit API workflow for `id` with resolved params. */
export function buildWorkflow(
  id: WorkflowId,
  params: WorkflowParams,
  jobId: string
): ApiWorkflow {
  const spec = WORKFLOWS[id]
  const values: Record<string, string | number> = {
    prompt: params.prompt,
    negative: params.negative,
    seed: params.seed,
    steps: params.steps,
    cfg: params.cfg,
    width: params.width,
    height: params.height,
    sampler: params.sampler,
    scheduler: params.scheduler,
    denoise: params.denoise,
    faceWeight: params.faceWeight,
    frames: params.frames,
    fps: params.fps,
    upscaleBy: params.upscaleBy,
    upscaleModel: params.upscaleModel,
    // Wan 2.2 14B hands over from the high- to the low-noise expert here.
    halfSteps: Math.floor(params.steps / 2),
    jobId: jobId.replace(/[^\w-]/g, ""),
    [spec.modelKey]: params.model,
  }
  if (spec.imageKey) values[spec.imageKey] = params.image ?? ""
  const filled = fillTemplate(spec.template, values)
  let out = filled
  // The same LoRA chain after every model loader that takes it.
  for (const [t, loader] of [
    spec.lora.node,
    ...(spec.loraAlso ?? []),
  ].entries()) {
    let target = { node: loader, clip: spec.lora.clip }
    for (const [i, lora] of (params.loras ?? []).entries()) {
      const node = t === 0 ? `lora${i}` : `lora${i}_${loader}`
      out = applyLora(out, target, lora, node)
      target = { node, clip: spec.lora.clip }
    }
  }
  if (params.batch)
    for (const node of Object.values(out))
      if (node.inputs.batch_size !== undefined)
        node.inputs.batch_size = params.batch
  if (params.moreImages?.length) out = applyMoreReferences(out, params.moreImages)
  if (params.editLightning) out = applyEditLightning(out)
  if (params.h3Realism) out = applyH3Realism(out)
  if (params.cleanAudio) out = applyCleanAudio(out)
  if (params.photoPass) out = applyPhotoPass(out, params, params.photoDetail)
  if (params.refine) out = applyRefine(out, params)
  if (params.faceFix) out = applyFaceFix(out, params)
  if (params.handFix) out = applyHandFix(out, params)
  if (params.detail) out = applyDetail(out, params)
  if (spec.lightning) out = applyLightning(out, spec.lightning, params.nag)
  if (spec.lightning && params.motion) out = applyMotionSteps(out)
  // Smoothing before the upscale (decision 13.115): new frames at the
  // render size take seconds; at 1920 px they took 28 min on an 8 GB card.
  if (params.smooth) out = applySmooth(out, params.smooth, params.fps)
  if (params.upscale1080)
    out = applyUpscale1080(out, params.upscaleModel, params.upscaleInNode)
  if (params.hd)
    out = applyHd(
      out,
      params.seed,
      spec.output === "video"
        ? 1920
        : Math.min(4096, 2 * Math.max(params.width, params.height))
    )
  if (spec.lightning && params.videoFace) out = applyVideoFace(out, params.seed)
  return params.faceDetail ? applyFaceDetail(out, params) : out
}

/**
 * A hires pass with core nodes only: the first sample is upscaled in latent
 * space (up to 1.5x) and resampled at a low denoise. At the base size SDXL
 * gives eyes too few pixels, which is what leaves mismatched iris colors
 * and pupil sizes; the second pass redraws them at full detail.
 */
export function applyRefine(
  workflow: ApiWorkflow,
  params: Pick<
    WorkflowParams,
    "seed" | "steps" | "cfg" | "sampler" | "scheduler" | "width" | "height"
  >
): ApiWorkflow {
  const out: ApiWorkflow = structuredClone(workflow)
  const save = Object.values(out).find((n) => n.class_type === "SaveImage")
  const samplerId = Object.keys(out).find(
    (id) => out[id].class_type === "KSampler"
  )
  if (!save || !samplerId) return out
  const decode = out[(save.inputs.images as [string, number])[0]]
  if (!decode || decode.inputs.samples === undefined) return out
  const sampler = out[samplerId]
  // Always 1.5x (decision 13.50): low VRAM spills to RAM, slower not worse.
  const scale = 1.5
  out.rf_up = {
    class_type: "LatentUpscaleBy",
    inputs: {
      samples: [samplerId, 0],
      upscale_method: "bislerp",
      scale_by: scale,
    },
  }
  out.rf = {
    class_type: "KSampler",
    inputs: {
      seed: params.seed,
      steps: params.steps,
      cfg: params.cfg,
      sampler_name: params.sampler,
      scheduler: params.scheduler,
      denoise: 0.38,
      model: sampler.inputs.model,
      positive: sampler.inputs.positive,
      negative: sampler.inputs.negative,
      latent_image: ["rf_up", 0],
    },
  }
  decode.inputs.samples = ["rf", 0]
  return out
}

/**
 * More references for Qwen Image Edit (decision 13.148): its
 * TextEncodeQwenImageEditPlus takes three images; ours gave it one, so a
 * character drifted in scenes far from that picture and an outfit could not
 * go in beside the face. Each extra image is loaded, scaled like the first
 * and given to both prompt encoders as image2 / image3.
 */
export function applyMoreReferences(
  workflow: ApiWorkflow,
  images: readonly string[]
): ApiWorkflow {
  const out: ApiWorkflow = structuredClone(workflow)
  const encoders = Object.values(out).filter(
    (node) => node.class_type === "TextEncodeQwenImageEditPlus"
  )
  images.slice(0, 2).forEach((image, index) => {
    const slot = index + 2
    out[`ref${slot}`] = { class_type: "LoadImage", inputs: { image } }
    out[`ref${slot}_scaled`] = {
      class_type: "FluxKontextImageScale",
      inputs: { image: [`ref${slot}`, 0] },
    }
    for (const encoder of encoders)
      encoder.inputs[`image${slot}`] = [`ref${slot}_scaled`, 0]
  })
  return out
}

/** How much the photo pass redraws (13.152, 13.154). */
export const PHOTO_PASS_DENOISE = 0.5

/**
 * The photo pass (decision 13.152). Qwen Image Edit makes the person right
 * but its backgrounds look plastic (owner's review: flower beds like a
 * render). Z-Image, our most photographic model, redraws the whole picture
 * at denoise 0.55 with the same prompt; ArtifixFaceCrops cuts the faces from
 * the edit and ArtifixFacePaste puts them back with a soft edge, since a
 * text-led pass alone changed the owner's character into someone else.
 */
export function applyPhotoPass(
  workflow: ApiWorkflow,
  params: Pick<WorkflowParams, "prompt" | "seed">,
  detail = false
): ApiWorkflow {
  const out: ApiWorkflow = structuredClone(workflow)
  const save = Object.values(out).find((n) => n.class_type === "SaveImage")
  if (!save) return out
  const edited = save.inputs.images
  // Krea 2 Turbo (13.154): the owner picked its softer, camera-like light
  // over Z-Image's on the same Paris shot.
  const photo = buildWorkflow(
    "krea2",
    resolveParams("krea2", { prompt: params.prompt, seed: params.seed }),
    "photo"
  )
  const decodeId = Object.keys(photo).find(
    (id) => photo[id]!.class_type === "VAEDecode"
  )
  const samplerId = Object.keys(photo).find(
    (id) => photo[id]!.class_type === "KSampler"
  )
  if (!decodeId || !samplerId) return out
  const rename = (id: string) => `pp_${id}`
  for (const [id, node] of Object.entries(photo)) {
    if (node.class_type === "SaveImage" || /^Empty.*Latent/.test(node.class_type))
      continue
    const copy = structuredClone(node)
    for (const [key, value] of Object.entries(copy.inputs))
      if (Array.isArray(value) && typeof value[0] === "string" && photo[value[0]])
        copy.inputs[key] = [rename(value[0]), value[1]]
    out[rename(id)] = copy
  }
  const vae = out[rename(decodeId)]!.inputs.vae
  out.pp_encode = { class_type: "VAEEncode", inputs: { pixels: edited, vae } }
  Object.assign(out[rename(samplerId)]!.inputs, {
    latent_image: ["pp_encode", 0],
    denoise: PHOTO_PASS_DENOISE,
  })
  out.pp_faces = {
    class_type: "ArtifixFaceCrops",
    inputs: {
      image: edited,
      detector: FACE_DETECTOR,
      crop_size: 512,
      padding: 0.35,
      min_face: 16,
      max_face_ratio: 0.5,
      max_faces: 4,
    },
  }
  out.pp_paste = {
    class_type: "ArtifixFacePaste",
    inputs: {
      image: [rename(decodeId), 0],
      crops: ["pp_faces", 0],
      boxes: ["pp_faces", 1],
    },
  }
  save.inputs.images = ["pp_paste", 0]
  if (!detail) return out
  // Hands (13.153): nothing fixed hands on reference pictures. The photo
  // pass model redraws each hand at 0.45. Faces are left as pasted: a face
  // redraw even at 0.3 made the owner's character look like someone else.
  const sampler = out[rename(samplerId)]!
  const positive = out[(sampler.inputs.positive as [string, number])[0]]
  if (positive?.inputs.clip === undefined) return out
  const detailer = (
    image: [string, number],
    detector: string,
    denoise: number
  ): ApiWorkflow[string] => ({
    class_type: "FaceDetailer",
    inputs: {
      image,
      model: sampler.inputs.model,
      clip: positive.inputs.clip,
      vae,
      guide_size: 640,
      guide_size_for: true,
      max_size: 1024,
      seed: params.seed,
      steps: 8,
      cfg: 1,
      sampler_name: "euler",
      scheduler: "simple",
      positive: sampler.inputs.positive,
      negative: sampler.inputs.negative,
      denoise,
      feather: 8,
      noise_mask: true,
      force_inpaint: true,
      bbox_threshold: 0.5,
      bbox_dilation: 10,
      bbox_crop_factor: 2.5,
      sam_detection_hint: "center-1",
      sam_dilation: 0,
      sam_threshold: 0.93,
      sam_bbox_expansion: 0,
      sam_mask_hint_threshold: 0.7,
      sam_mask_hint_use_negative: "False",
      drop_size: 16,
      bbox_detector: [detector, 0],
      wildcard: "",
      cycle: 1,
      tiled_encode: true,
      tiled_decode: true,
    },
  })
  out.pd_hand_detector = {
    class_type: "UltralyticsDetectorProvider",
    inputs: { model_name: HAND_DETECTOR },
  }
  out.pd_hand = detailer(["pp_paste", 0], "pd_hand_detector", 0.45)
  save.inputs.images = ["pd_hand", 0]
  return out
}

/** lightx2v's 4-step LoRA for Qwen-Image-Edit-2511 (Apache-2.0, 13.147). */
export const EDIT_LIGHTNING_LORA =
  "Qwen-Image-Edit-2511-Lightning-4steps-V1.0-bf16.safetensors"

/**
 * Qwen Image Edit with its Lightning LoRA (decision 13.147): the LoRA on the
 * diffusion model, 4 steps at CFG 1, as lightx2v's model card runs it. On
 * the owner's RTX 4060 a character-sheet view took 134 s instead of 590 s
 * at 20 steps, with the same face and slightly crisper detail.
 */
export function applyEditLightning(workflow: ApiWorkflow): ApiWorkflow {
  const out: ApiWorkflow = structuredClone(workflow)
  const unet = Object.keys(out).find((id) => out[id]!.class_type === "UNETLoader")
  if (!unet) return out
  for (const node of Object.values(out))
    for (const [key, value] of Object.entries(node.inputs))
      if (Array.isArray(value) && value[0] === unet && value[1] === 0)
        node.inputs[key] = ["edit_lightning", 0]
  out.edit_lightning = {
    class_type: "LoraLoaderModelOnly",
    inputs: { model: [unet, 0], lora_name: EDIT_LIGHTNING_LORA, strength_model: 1 },
  }
  for (const node of Object.values(out))
    if (node.inputs.steps !== undefined && node.inputs.cfg !== undefined)
      Object.assign(node.inputs, { steps: 4, cfg: 1 })
  return out
}

/** LoRAtech's realism stack for MiniMax H3, at his strengths (13.156). */
export const H3_REALISM_LORAS: [string, number][] = [
  ["MINIMAX\better_motion_h3_lora_v1_500.safetensors", 0.75],
  ["MINIMAX\h3-realism-people-t2v-i2v-r2v.safetensors", 0.75],
  ["MINIMAX\minimax-h3-facial-realism-closeup-cp2000.safetensors", 1],
]
/** ComfyUI's attention switch, for Comfy Kitchen's int8 attention. */
export const H3_REALISM_NODES = ["ModelAttentionBackend"]

/**
 * MiniMax H3 with LoRAtech's realism stack (decisions 13.156, 13.159): the
 * motion, people and facial-realism LoRAs, Comfy Kitchen int8 attention,
 * 10 steps. His turbo LoRAs were tried first (13.156, 13.157): 6 steps,
 * but the sound came out as quiet hiss (spectral flatness 0.65 against
 * 0.30). Without them, at 10 steps, the raincoat clip took 264 s on the
 * owner's RTX 4060 (turbo 216 s, the old 20 steps 609 s) with clean sound.
 */
export function applyH3Realism(workflow: ApiWorkflow): ApiWorkflow {
  const out: ApiWorkflow = structuredClone(workflow)
  const unet = Object.keys(out).find((id) => out[id]!.class_type === "UNETLoader")
  if (!unet) return out
  for (const node of Object.values(out))
    for (const [key, value] of Object.entries(node.inputs))
      if (Array.isArray(value) && value[0] === unet && value[1] === 0)
        node.inputs[key] = ["h3_attention", 0]
  let last = unet
  for (const [i, [lora, strength]] of H3_REALISM_LORAS.entries()) {
    out[`h3_real${i}`] = {
      class_type: "LoraLoaderModelOnly",
      inputs: { model: [last, 0], lora_name: lora, strength_model: strength },
    }
    last = `h3_real${i}`
  }
  out.h3_attention = {
    class_type: "ModelAttentionBackend",
    inputs: { model: [last, 0], attention: "comfy kitchen attention" },
  }
  for (const node of Object.values(out))
    if (node.class_type === "BasicScheduler") node.inputs.steps = 10
  return out
}

/** Our hiss filter for H3's sound (comfyui/artifix_nodes/audio_clean.py). */
export const CLEAN_AUDIO_NODE = "ArtifixCleanAudio"

/**
 * H3's sound through FFmpeg's FFT denoiser (decision 13.161): the decoded
 * audio passes through our node before the video is written. 7 dB was the
 * owner's pick by ear on the raincoat clip (4 left hiss, 12 also took the
 * rain).
 */
export function applyCleanAudio(workflow: ApiWorkflow): ApiWorkflow {
  const out: ApiWorkflow = structuredClone(workflow)
  const decode = Object.keys(out).find((id) => out[id]!.class_type === "VAEDecodeAudio")
  if (!decode) return out
  for (const node of Object.values(out))
    if (Array.isArray(node.inputs.audio) && node.inputs.audio[0] === decode)
      node.inputs.audio = ["clean_audio", 0]
  out.clean_audio = {
    class_type: CLEAN_AUDIO_NODE,
    inputs: { audio: [decode, 0], reduction: 7 },
  }
  return out
}

/** Our own face repair nodes (comfyui/artifix_nodes/face_fix.py, 13.91). */
export const FACE_FIX_NODES = ["ArtifixFaceCrops", "ArtifixFacePaste"]
export const FACE_DETECTOR = "face_detection_yunet_2023mar.onnx"

/**
 * Face repair (decision 13.91): every face found by YuNet is cut out as a
 * square, scaled to 1024 px, redrawn by the image's own model at denoise
 * 0.35 with a face prompt, and blended back with a soft edge. Small and
 * distant faces (a dinner table, a market) are where renders look fake.
 */
export function applyFaceFix(
  workflow: ApiWorkflow,
  params: Pick<WorkflowParams, "seed" | "steps" | "cfg" | "sampler" | "scheduler">
): ApiWorkflow {
  const out: ApiWorkflow = structuredClone(workflow)
  const save = Object.values(out).find((n) => n.class_type === "SaveImage")
  const samplerId = Object.keys(out).find(
    (id) => out[id].class_type === "KSampler"
  )
  if (!save || !samplerId) return out
  const decode = out[(save.inputs.images as [string, number])[0]]
  const sampler = out[samplerId]
  const positive = out[(sampler.inputs.positive as [string, number])[0]]
  if (!decode?.inputs.vae || positive?.inputs.clip === undefined) return out
  const image = save.inputs.images
  out.ff_crops = {
    class_type: "ArtifixFaceCrops",
    inputs: {
      image,
      detector: FACE_DETECTOR,
      crop_size: 1024,
      padding: 0.6,
      min_face: 24,
      max_face_ratio: 0.3,
      max_faces: 6,
    },
  }
  out.ff_prompt = {
    class_type: "CLIPTextEncode",
    inputs: {
      text: "Close-up photograph of a human face: realistic skin with natural texture and pores, sharp detailed eyes with clear irises, natural expression, natural light.",
      clip: positive.inputs.clip,
    },
  }
  out.ff_enc = {
    class_type: "VAEEncode",
    inputs: { pixels: ["ff_crops", 0], vae: decode.inputs.vae },
  }
  out.ff = {
    class_type: "KSampler",
    inputs: {
      seed: params.seed,
      steps: params.steps,
      cfg: params.cfg,
      sampler_name: params.sampler,
      scheduler: params.scheduler,
      denoise: 0.35,
      model: sampler.inputs.model,
      positive: ["ff_prompt", 0],
      negative: sampler.inputs.negative,
      latent_image: ["ff_enc", 0],
    },
  }
  out.ff_dec = {
    class_type: "VAEDecode",
    inputs: { samples: ["ff", 0], vae: decode.inputs.vae },
  }
  out.ff_paste = {
    class_type: "ArtifixFacePaste",
    inputs: { image, crops: ["ff_dec", 0], boxes: ["ff_crops", 1] },
  }
  save.inputs.images = ["ff_paste", 0]
  return out
}

/** Our own video face nodes (comfyui/artifix_nodes/video_face.py, 13.140). */
export const VIDEO_FACE_NODES = ["ArtifixVideoFaceCrops", "ArtifixVideoFacePaste"]
export const VIDEO_FACE_SIZE = 512

/**
 * Face pass for video (decision 13.140). At 480p each eye of a face in a
 * medium shot is about 13 px wide: Wan draws blobs with doubled lids that
 * change a little every frame, and the upscale sharpens them into layered,
 * shimmering irises. The main face is followed through the decoded clip in
 * one smoothed square per frame, scaled to 512 px, and the whole crop clip is
 * redrawn by the low-noise expert (Lightning, NAG) from step 2 of 4, from the
 * same square of the sharp start image, with a face prompt. The redrawn clip
 * gets the same frame smoothing and is pasted into the finished frames.
 */
export function applyVideoFace(workflow: ApiWorkflow, seed: number): ApiWorkflow {
  const out: ApiWorkflow = structuredClone(workflow)
  const combine = Object.values(out).find(
    (n) => n.class_type === "VHS_VideoCombine"
  )
  const i2v = Object.values(out).find((n) => n.class_type === "WanImageToVideo")
  const lowId = Object.keys(out).find(
    (id) =>
      out[id]!.class_type === "KSamplerAdvanced" &&
      Number(out[id]!.inputs.start_at_step) > 0 &&
      Number(out[id]!.inputs.end_at_step) >= 1000
  )
  const decodeId = Object.keys(out).find(
    (id) =>
      out[id]!.class_type === "VAEDecode" &&
      (out[id]!.inputs.samples as [string, number])[0] === lowId
  )
  if (!combine || !i2v?.inputs.start_image || !lowId || !decodeId) return out
  const positive = out[(i2v.inputs.positive as [string, number])[0]]
  if (positive?.inputs.clip === undefined) return out
  const vae = out[decodeId]!.inputs.vae
  out.vf_crops = {
    class_type: "ArtifixVideoFaceCrops",
    inputs: {
      image: [decodeId, 0],
      start_image: i2v.inputs.start_image,
      detector: FACE_DETECTOR,
      crop_size: VIDEO_FACE_SIZE,
      padding: 0.5,
      min_face: 16,
      max_face_ratio: 0.5,
    },
  }
  out.vf_prompt = {
    class_type: "CLIPTextEncode",
    inputs: {
      text: "A close-up of the same person's face: natural, clear eyes with round irises and single eyelids, realistic skin with its texture, subtle natural motion.",
      clip: positive.inputs.clip,
    },
  }
  out.vf_enc = {
    class_type: "VAEEncode",
    inputs: { pixels: ["vf_crops", 0], vae },
  }
  out.vf_cond = {
    class_type: "WanImageToVideo",
    inputs: {
      positive: ["vf_prompt", 0],
      negative: i2v.inputs.negative,
      vae,
      start_image: ["vf_crops", 1],
      width: VIDEO_FACE_SIZE,
      height: VIDEO_FACE_SIZE,
      length: i2v.inputs.length,
      batch_size: 1,
    },
  }
  out.vf = {
    class_type: "KSamplerAdvanced",
    inputs: {
      model: out[lowId]!.inputs.model,
      add_noise: "enable",
      noise_seed: seed,
      steps: 4,
      cfg: 1,
      sampler_name: "euler",
      scheduler: "simple",
      positive: ["vf_cond", 0],
      negative: ["vf_cond", 1],
      latent_image: ["vf_enc", 0],
      start_at_step: 2,
      end_at_step: 10000,
      return_with_leftover_noise: "disable",
    },
  }
  out.vf_dec = {
    class_type: "VAEDecode",
    inputs: { samples: ["vf", 0], vae },
  }
  let crops: [string, number] = ["vf_dec", 0]
  const smooth = out.smooth
  if (smooth) {
    // The same smoothing as the clip, so the crops line up with its frames.
    const key = smooth.class_type === SMOOTH_NODE ? "frames" : "images"
    out.vf_smooth = {
      class_type: smooth.class_type,
      inputs: { ...smooth.inputs, [key]: crops },
    }
    crops = ["vf_smooth", 0]
  }
  out.vf_paste = {
    class_type: "ArtifixVideoFacePaste",
    inputs: { image: combine.inputs.images, crops, boxes: ["vf_crops", 2] },
  }
  combine.inputs.images = ["vf_paste", 0]
  return out
}

/** Hand repair (13.92): ComfyUI-Impact-Pack + Subpack, owner-installed. */
export const HAND_FIX_NODES = ["FaceDetailer", "UltralyticsDetectorProvider"]
export const HAND_DETECTOR = "bbox/hand_yolov8s.pt"

/**
 * Hand repair (decision 13.92): the Impact Pack's detailer finds hands with
 * a YOLO hand detector, redraws each one larger with the image's own model
 * and prompt at a moderate denoise, and blends it back with a feathered
 * mask. Runs after face repair, before the detail pass.
 */
export function applyHandFix(
  workflow: ApiWorkflow,
  params: Pick<WorkflowParams, "seed" | "steps" | "cfg" | "sampler" | "scheduler">
): ApiWorkflow {
  const out: ApiWorkflow = structuredClone(workflow)
  const save = Object.values(out).find((n) => n.class_type === "SaveImage")
  const samplerId = Object.keys(out).find(
    (id) => out[id].class_type === "KSampler"
  )
  if (!save || !samplerId) return out
  const sampler = out[samplerId]
  const positive = out[(sampler.inputs.positive as [string, number])[0]]
  const decode = Object.values(out).find(
    (n) => n.class_type === "VAEDecode" && n.inputs.vae
  )
  if (!decode || positive?.inputs.clip === undefined) return out
  out.hf_detector = {
    class_type: "UltralyticsDetectorProvider",
    inputs: { model_name: HAND_DETECTOR },
  }
  out.hf = {
    class_type: "FaceDetailer",
    inputs: {
      image: save.inputs.images,
      model: sampler.inputs.model,
      clip: positive.inputs.clip,
      vae: decode.inputs.vae,
      guide_size: 512,
      guide_size_for: true,
      max_size: 1024,
      seed: params.seed,
      steps: params.steps,
      cfg: params.cfg,
      sampler_name: params.sampler,
      scheduler: params.scheduler,
      positive: sampler.inputs.positive,
      negative: sampler.inputs.negative,
      denoise: 0.4,
      feather: 5,
      noise_mask: true,
      force_inpaint: true,
      bbox_threshold: 0.5,
      bbox_dilation: 10,
      bbox_crop_factor: 2.5,
      sam_detection_hint: "center-1",
      sam_dilation: 0,
      sam_threshold: 0.93,
      sam_bbox_expansion: 0,
      sam_mask_hint_threshold: 0.7,
      sam_mask_hint_use_negative: "False",
      drop_size: 16,
      bbox_detector: ["hf_detector", 0],
      wildcard: "",
      cycle: 1,
      tiled_encode: true,
      tiled_decode: true,
    },
  }
  save.inputs.images = ["hf", 0]
  return out
}

/**
 * The detail pass (decision 13.91, after Magnific-style creative upscales):
 * the finished image is enlarged 1.5× with Lanczos, encoded, and resampled
 * by the same model, prompt and sampler at denoise 0.3, which draws real
 * texture (pores, weave, leaves) at the larger size while keeping every
 * shape. Pixel space, unlike the latent refine, which warped shapes. Tiled
 * VAE so 8 GB cards fit it.
 */
export function applyDetail(
  workflow: ApiWorkflow,
  params: Pick<
    WorkflowParams,
    "seed" | "steps" | "cfg" | "sampler" | "scheduler"
  >
): ApiWorkflow {
  const out: ApiWorkflow = structuredClone(workflow)
  const save = Object.values(out).find((n) => n.class_type === "SaveImage")
  const samplerId = Object.keys(out).find(
    (id) => out[id].class_type === "KSampler"
  )
  if (!save || !samplerId) return out
  // The render's own decoder (face repair may already sit after it).
  const decode = Object.values(out).find(
    (n) => n.class_type === "VAEDecode" && n.inputs.vae !== undefined
  )
  if (!decode) return out
  const sampler = out[samplerId]
  const tiles = { tile_size: 512, overlap: 64, temporal_size: 64, temporal_overlap: 8 }
  out.dt_up = {
    class_type: "ResizeImageMaskNode",
    inputs: {
      input: save.inputs.images,
      resize_type: "scale by multiplier",
      "resize_type.multiplier": 1.5,
      scale_method: "lanczos",
    },
  }
  out.dt_enc = {
    class_type: "VAEEncodeTiled",
    inputs: { pixels: ["dt_up", 0], vae: decode.inputs.vae, ...tiles },
  }
  out.dt = {
    class_type: "KSampler",
    inputs: {
      seed: params.seed,
      steps: params.steps,
      cfg: params.cfg,
      sampler_name: params.sampler,
      scheduler: params.scheduler,
      denoise: 0.3,
      model: sampler.inputs.model,
      positive: sampler.inputs.positive,
      negative: sampler.inputs.negative,
      latent_image: ["dt_enc", 0],
    },
  }
  out.dt_dec = {
    class_type: "VAEDecodeTiled",
    inputs: { samples: ["dt", 0], vae: decode.inputs.vae, ...tiles },
  }
  save.inputs.images = ["dt_dec", 0]
  return out
}

/**
 * LoRA compatibility (decision 13.60). A LoRA only works with the model
 * family it was trained on: a Z-Image character LoRA cannot drive Wan video.
 * Families come from the workflow and from the LoRA file name (our trained
 * LoRAs are named `<character>_zimage_v<n>`); an unknown name is allowed
 * with a warning.
 */
export type ModelFamily =
  | "sdxl"
  | "flux"
  | "wan21"
  | "wan22-5b"
  | "wan22-14b"
  | "zimage"
  | "krea2"
  | "qwen-image"
  | "h3"

export const WORKFLOW_FAMILY: Record<WorkflowId, ModelFamily | null> = {
  "sdxl-t2i": "sdxl",
  "sdxl-i2i": "sdxl",
  "sdxl-faceid": "sdxl",
  "flux-gguf": "flux",
  "wan-t2v": "wan21",
  "wan-i2v": "wan21",
  "wan22-t2v": "wan22-5b",
  "wan22-i2v": "wan22-5b",
  "z-image": "zimage",
  krea2: "krea2",
  "qwen-edit": "qwen-image",
  "qwen-image": "qwen-image",
  "wan22-14b-i2v": "wan22-14b",
  "wan22-14b-i2v-lightning": "wan22-14b",
  "wan22-14b-t2v": "wan22-14b",
  "wan22-14b-t2v-lightning": "wan22-14b",
  "minimax-h3-t2v": "h3",
  "minimax-h3-i2v": "h3",
  upscale: null,
}

const FAMILY_NAMES: Record<ModelFamily, string> = {
  sdxl: "SDXL / RealVisXL",
  flux: "Flux",
  wan21: "Wan 2.1",
  "wan22-5b": "Wan 2.2 5B",
  "wan22-14b": "Wan 2.2 14B",
  zimage: "Z-Image",
  krea2: "Krea 2",
  "qwen-image": "Qwen Image",
  h3: "MiniMax H3",
}

export function loraFamily(name: string): ModelFamily | null {
  const n = name.toLowerCase()
  if (/z[-_ ]?image/.test(n)) return "zimage"
  if (/krea/.test(n)) return "krea2"
  if (/minimax|(^|[^a-z])h3([^a-z0-9]|$)/.test(n)) return "h3"
  if (/qwen/.test(n)) return "qwen-image"
  if (/wan[-_ ]?2\.?2.*14b|[it]2v_lightx2v|wan22[-_]?14b/.test(n))
    return "wan22-14b"
  if (/wan[-_ ]?2\.?2|ti2v/.test(n)) return "wan22-5b"
  if (/wan[-_ ]?2\.?1/.test(n)) return "wan21"
  if (/flux/.test(n)) return "flux"
  if (/sdxl|realvis|(^|[^a-z])xl([^a-z]|$)/.test(n)) return "sdxl"
  return null
}

/** Null when fine (or unknown); otherwise a message with the way forward. */
export function loraMismatch(
  workflow: WorkflowId,
  lora: string
): string | null {
  const want = WORKFLOW_FAMILY[workflow]
  const have = loraFamily(lora)
  if (!want || !have || want === have) return null
  const hint =
    have === "zimage" &&
    (want === "wan22-14b" || want === "wan22-5b" || want === "h3")
      ? " For a video of this character, make the photo with Z-Image and this LoRA, then animate that photo with Wan 2.2 14B."
      : ""
  return `${lora} is a ${FAMILY_NAMES[have]} LoRA; it does not work with ${FAMILY_NAMES[want]}.${hint}`
}

/**
 * Wan 2.2 14B Lightning (decision 13.59), as ComfyUI's official
 * video_wan2_2_14B_i2v / _t2v templates wire it: a LoraLoaderModelOnly
 * (strength 1) between each expert's loader and its ModelSamplingSD3.
 */
export function applyLightning(
  workflow: ApiWorkflow,
  loras: { high: string; low: string } = LIGHTNING_LORAS,
  nag = false
): ApiWorkflow {
  const out: ApiWorkflow = structuredClone(workflow)
  // 104 / 103 are the high- and low-noise ModelSamplingSD3 nodes; anything
  // already between them and the loaders (a character LoRA) stays in front.
  const wire = (sampling: string, lora: string, id: string) => {
    if (!out[sampling]) return
    out[id] = {
      class_type: "LoraLoaderModelOnly",
      inputs: {
        model: out[sampling]!.inputs.model,
        lora_name: lora,
        strength_model: 1,
      },
    }
    out[sampling]!.inputs.model = [id, 0]
    if (!nag) return
    // NAG (13.99): the Wan settings from the NAG authors' examples.
    out[`${id}_nag`] = {
      class_type: NAG_NODE,
      inputs: { model: [id, 0], nag_scale: 11, nag_alpha: 0.25, nag_tau: 2.5 },
    }
    out[sampling]!.inputs.model = [`${id}_nag`, 0]
  }
  wire("104", loras.high, "lightning_high")
  wire("103", loras.low, "lightning_low")
  return out
}

/**
 * Motion steps (decision 13.114): Lightning damps motion and loosens prompt
 * following. Two real-CFG steps on the high-noise expert without Lightning
 * lay out the movement first (6-step schedule: 0–2 plain at CFG 3.5, 2–4
 * high Lightning, 4–6 low Lightning). On the raincoat shot she looked up
 * fully and falling rain showed; 10 min instead of 7 at 480p on an RTX 4060.
 */
export const MOTION_CFG = 3.5

export function applyMotionSteps(workflow: ApiWorkflow): ApiWorkflow {
  const out: ApiWorkflow = structuredClone(workflow)
  const samplers = Object.entries(out).filter(
    ([, n]) => n.class_type === "KSamplerAdvanced"
  )
  const high = samplers.find(([, n]) => n.inputs.start_at_step === 0)
  const low = samplers.find(([, n]) => n.inputs.start_at_step !== 0)
  if (!high || !low || !out.lightning_high) return out
  const shift = out["104"]?.inputs.shift ?? 5
  out.motion_model = {
    class_type: "ModelSamplingSD3",
    // The expert as loaded, a character LoRA included, Lightning not.
    inputs: { model: out.lightning_high.inputs.model, shift },
  }
  out.motion = {
    class_type: "KSamplerAdvanced",
    inputs: {
      ...high[1].inputs,
      model: ["motion_model", 0],
      cfg: MOTION_CFG,
      steps: 6,
      start_at_step: 0,
      end_at_step: 2,
      add_noise: "enable",
      return_with_leftover_noise: "enable",
    },
  }
  Object.assign(high[1].inputs, {
    latent_image: ["motion", 0],
    add_noise: "disable",
    steps: 6,
    start_at_step: 2,
    end_at_step: 4,
  })
  Object.assign(low[1].inputs, { steps: 6, start_at_step: 4 })
  return out
}

/** ComfyUI's core Normalized Attention Guidance node (decision 13.99). */
export const NAG_NODE = "NAGuidance"

/** Our own node (comfyui/artifix_nodes, decision 13.52) for 1080p video. */
export const UPSCALE_1080_NODES = [
  "ArtifixUpscaleFrames",
  "UpscaleModelLoader",
  "ImageBlend",
]

/**
 * Upscales every frame (after smoothing, 13.115) with Real-ESRGAN, one
 * frame at a time, and scales it to a 1920 px long side (1280x704 →
 * 1920x1056) before the video is encoded. About 2 s per 832×480 frame on
 * an RTX 4060 in half precision; weaker cards use smaller tiles and take
 * longer, with the same result.
 */
export function applyUpscale1080(
  workflow: ApiWorkflow,
  upscaleModel: string,
  inNode = false
): ApiWorkflow {
  const out: ApiWorkflow = structuredClone(workflow)
  const combine = Object.values(out).find(
    (n) => n.class_type === "VHS_VideoCombine"
  )
  if (!combine) return out
  out.up_model = {
    class_type: "UpscaleModelLoader",
    inputs: { model_name: upscaleModel },
  }
  out.up_frames = {
    class_type: "ArtifixUpscaleFrames",
    inputs: {
      upscale_model: ["up_model", 0],
      image: combine.inputs.images,
      long_side: 1920,
    },
  }
  // 30% Real-ESRGAN over a plain resize (decision 13.113): at full strength
  // it turns raindrops on skin into cracks and gives eyes a glassy rim.
  if (inNode) {
    // Frame by frame in our node (13.145): ImageBlend over a whole 1080p clip
    // ran a 16 GB PC out of memory.
    out.up_frames.inputs.strength = UPSCALE_STRENGTH
    combine.inputs.images = ["up_frames", 0]
    return out
  }
  out.up_blend = {
    class_type: "ImageBlend",
    inputs: {
      image1: ["up_frames", 0],
      image2: combine.inputs.images,
      blend_factor: 1 - UPSCALE_STRENGTH,
      blend_mode: "normal",
    },
  }
  combine.inputs.images = ["up_blend", 0]
  return out
}

/** How much of Real-ESRGAN's frame is kept over a plain resize (13.113). */
export const UPSCALE_STRENGTH = 0.3

/**
 * HD video (decision 13.88, after SimpliGen's SeedVR2 pass; wired as
 * ComfyUI's own "Upscale Video (SeedVR2 3B Int8)" blueprint): every frame
 * resized to a 1920 px long side, then restored by SeedVR2 3B in one step,
 * in temporal chunks sized to free VRAM so it runs on 8 GB cards, and color
 * matched to the input. 480×832 → 1108×1920 took 24 min on an RTX 4060.
 */
export const HD_FILES = {
  unet: "seedvr2_3b_int8_convrot.safetensors",
  vae: "seedvr2_ema_vae_fp16.safetensors",
}

export const HD_NODES = [
  "SeedVR2Preprocess",
  "SeedVR2TemporalChunk",
  "SeedVR2Conditioning",
  "SeedVR2TemporalMerge",
  "SeedVR2PostProcessing",
  "ResizeImageMaskNode",
]

const comboOptions = (spec: unknown): unknown[] => {
  if (!Array.isArray(spec)) return []
  if (Array.isArray(spec[0])) return spec[0]
  const config = spec[1] as { options?: unknown[] } | undefined
  return Array.isArray(config?.options) ? config.options : []
}

/** True when this ComfyUI has the SeedVR2 nodes and both model files. */
export function hdReady(
  info: Record<string, { input?: { required?: Record<string, unknown> } }>
): boolean {
  return (
    HD_NODES.every((n) => info[n]) &&
    comboOptions(info.UNETLoader?.input?.required?.unet_name).includes(
      HD_FILES.unet
    ) &&
    comboOptions(info.VAELoader?.input?.required?.vae_name).includes(
      HD_FILES.vae
    )
  )
}

export function applyHd(
  workflow: ApiWorkflow,
  seed: number,
  longSide = 1920
): ApiWorkflow {
  const out: ApiWorkflow = structuredClone(workflow)
  // The video encoder, or for an image the SaveImage node.
  const combine =
    Object.values(out).find((n) => n.class_type === "VHS_VideoCombine") ??
    Object.values(out).find((n) => n.class_type === "SaveImage")
  if (!combine) return out
  const tiles = { tile_size: 512, overlap: 128, temporal_size: 64, temporal_overlap: 8 }
  out.hd_resize = {
    class_type: "ResizeImageMaskNode",
    inputs: {
      input: combine.inputs.images,
      resize_type: "scale longer dimension",
      "resize_type.longer_size": longSide,
      scale_method: "lanczos",
    },
  }
  out.hd_pre = {
    class_type: "SeedVR2Preprocess",
    inputs: { resized_images: ["hd_resize", 0] },
  }
  out.hd_vae = { class_type: "VAELoader", inputs: { vae_name: HD_FILES.vae } }
  out.hd_unet = {
    class_type: "UNETLoader",
    inputs: { unet_name: HD_FILES.unet, weight_dtype: "default" },
  }
  out.hd_enc = {
    class_type: "VAEEncodeTiled",
    inputs: { pixels: ["hd_pre", 0], vae: ["hd_vae", 0], ...tiles },
  }
  out.hd_chunk = {
    class_type: "SeedVR2TemporalChunk",
    inputs: { latent: ["hd_enc", 0], temporal_overlap: 2, chunking_mode: "auto" },
  }
  out.hd_cond = {
    class_type: "SeedVR2Conditioning",
    inputs: { model: ["hd_unet", 0], vae_conditioning: ["hd_chunk", 0] },
  }
  out.hd_sample = {
    class_type: "KSampler",
    inputs: {
      model: ["hd_unet", 0],
      positive: ["hd_cond", 0],
      negative: ["hd_cond", 1],
      latent_image: ["hd_chunk", 0],
      seed,
      steps: 1,
      cfg: 1,
      sampler_name: "euler",
      scheduler: "simple",
      denoise: 1,
    },
  }
  out.hd_merge = {
    class_type: "SeedVR2TemporalMerge",
    inputs: { latents: ["hd_sample", 0], temporal_overlap: ["hd_chunk", 1] },
  }
  out.hd_dec = {
    class_type: "VAEDecodeTiled",
    inputs: { samples: ["hd_merge", 0], vae: ["hd_vae", 0], ...tiles },
  }
  out.hd_post = {
    class_type: "SeedVR2PostProcessing",
    inputs: {
      images: ["hd_dec", 0],
      original_resized_images: ["hd_resize", 0],
      // Wavelet: the input's colors, SeedVR2's fine detail (13.90).
      color_correction_method: "wavelet",
    },
  }
  combine.inputs.images = ["hd_post", 0]
  return out
}

/**
 * Smooth motion (decision 13.69): ComfyUI-Frame-Interpolation's "RIFE VFI"
 * draws one new frame between every two, so Wan's 16 fps plays at 32 fps
 * with the same length (81 frames → 161). It runs after the 1080p upscale:
 * the in-between frames come from the detailed frames, and Real-ESRGAN
 * still runs on the 81 real frames only.
 */
export const SMOOTH_NODE = "RIFE VFI"
export const SMOOTH_FACTOR = 2

/** The node's own inputs (everything but `frames`), as ComfyUI takes them. */
export type SmoothInputs = Record<string, string | number | boolean>

/**
 * Quality over speed (13.50): rife49, the full model (no fast mode) with
 * ensembling, at full scale. Inputs not named here keep the node's default.
 */
const SMOOTH_PREFERRED: SmoothInputs = {
  ckpt_name: "rife49.pth",
  multiplier: SMOOTH_FACTOR,
  fast_mode: false,
  ensemble: true,
  scale_factor: 1,
  clear_cache_after_n_frames: 10,
}

const isPrimitive = (v: unknown): v is string | number | boolean =>
  typeof v === "string" || typeof v === "number" || typeof v === "boolean"

/**
 * The "RIFE VFI" inputs for this ComfyUI, read from /object_info: the pack
 * adds required inputs between versions (dtype, torch_compile, batch_size),
 * and the API rejects a prompt that leaves one out. Null when the node is
 * not installed or wants a link we cannot give it.
 */
export function smoothInputs(
  info: Record<string, { input?: { required?: Record<string, unknown> } }>
): SmoothInputs | null {
  const required = info[SMOOTH_NODE]?.input?.required
  if (!required) return coreSmoothInputs(info)
  const out: SmoothInputs = {}
  for (const [name, spec] of Object.entries(required)) {
    if (name === "frames") continue
    if (!Array.isArray(spec)) return null
    const type: unknown = spec[0]
    const config = (spec[1] ?? {}) as Record<string, unknown>
    const want = SMOOTH_PREFERRED[name]
    const options = Array.isArray(type)
      ? type
      : type === "COMBO" && Array.isArray(config.options)
        ? config.options
        : null
    if (options) {
      const value =
        want !== undefined && options.includes(want)
          ? want
          : (config.default ?? options[0])
      if (!isPrimitive(value)) return null
      out[name] = value
    } else if (type === "INT" || type === "FLOAT") {
      const fallback = config.default ?? config.min ?? 0
      let value = typeof want === "number" ? want : Number(fallback)
      if (typeof config.min === "number") value = Math.max(config.min, value)
      if (typeof config.max === "number") value = Math.min(config.max, value)
      if (!Number.isFinite(value)) return null
      out[name] = value
    } else if (type === "BOOLEAN") {
      out[name] = typeof want === "boolean" ? want : config.default === true
    } else if (type === "STRING") {
      out[name] = typeof config.default === "string" ? config.default : ""
    } else return null
  }
  return out
}

/**
 * ComfyUI's own frame interpolation (decision 13.88): FrameInterpolate with
 * Comfy-Org's FILM model, used when the RIFE pack is not installed. Null
 * when the nodes or film_net are missing.
 */
export const CORE_SMOOTH_MODEL = "film_net_fp16.safetensors"

function coreSmoothInputs(
  info: Record<string, { input?: { required?: Record<string, unknown> } }>
): SmoothInputs | null {
  if (!info.FrameInterpolate) return null
  const spec = info.FrameInterpolationModelLoader?.input?.required?.model_name
  const config = (Array.isArray(spec) ? spec[1] : null) as {
    options?: unknown[]
  } | null
  if (!config?.options?.includes(CORE_SMOOTH_MODEL)) return null
  return { core_model: CORE_SMOOTH_MODEL, multiplier: SMOOTH_FACTOR }
}

const SMOOTH_KEY = /^[a-z_][a-z0-9_]{0,40}$/
const SMOOTH_TEXT = /^[\w.\-]{0,80}$/

/** Smoothing inputs from a job file or a form: plain values only. */
function cleanSmooth(value: unknown): SmoothInputs {
  if (!value || typeof value !== "object" || Array.isArray(value))
    throw new Error("Invalid smoothing settings.")
  const entries = Object.entries(value)
  if (entries.length > 16) throw new Error("Invalid smoothing settings.")
  const out: SmoothInputs = {}
  for (const [key, v] of entries) {
    if (
      !SMOOTH_KEY.test(key) ||
      !isPrimitive(v) ||
      (typeof v === "string" && !SMOOTH_TEXT.test(v)) ||
      (typeof v === "number" && !Number.isFinite(v))
    )
      throw new Error("Invalid smoothing settings.")
    out[key] = v
  }
  if ("multiplier" in out) out.multiplier = SMOOTH_FACTOR
  return out
}

/** The frame rate of the finished video (doubled by smoothing). */
export function outputFps(params: Pick<WorkflowParams, "fps" | "smooth">) {
  return params.smooth ? params.fps * SMOOTH_FACTOR : params.fps
}

/** Puts "RIFE VFI" (or core FrameInterpolate) in front of the video encoder and doubles its rate. */
export function applySmooth(
  workflow: ApiWorkflow,
  inputs: SmoothInputs,
  fps: number
): ApiWorkflow {
  const out: ApiWorkflow = structuredClone(workflow)
  const combine = Object.values(out).find(
    (n) => n.class_type === "VHS_VideoCombine"
  )
  if (!combine) return out
  if (typeof inputs.core_model === "string") {
    out.smooth_model = {
      class_type: "FrameInterpolationModelLoader",
      inputs: { model_name: inputs.core_model },
    }
    out.smooth = {
      class_type: "FrameInterpolate",
      inputs: {
        interp_model: ["smooth_model", 0],
        images: combine.inputs.images,
        multiplier: SMOOTH_FACTOR,
      },
    }
  } else
    out.smooth = {
      class_type: SMOOTH_NODE,
      inputs: { ...inputs, frames: combine.inputs.images },
    }
  combine.inputs.images = ["smooth", 0]
  combine.inputs.frame_rate = fps * SMOOTH_FACTOR
  return out
}

/** The Impact Pack nodes of the FaceDetailer pass. */
export const FACE_DETAIL_NODES = ["FaceDetailer", "UltralyticsDetectorProvider"]

/**
 * Inserts an Impact Pack FaceDetailer between the decode and SaveImage:
 * a YOLO face detector, then the face crop re-rendered with the same model,
 * prompts and sampler at a low denoise.
 */
export function applyFaceDetail(
  workflow: ApiWorkflow,
  params: Pick<
    WorkflowParams,
    "seed" | "steps" | "cfg" | "sampler" | "scheduler"
  >
): ApiWorkflow {
  const out: ApiWorkflow = structuredClone(workflow)
  const save = Object.values(out).find((n) => n.class_type === "SaveImage")
  const sampler = Object.values(out).find((n) => n.class_type === "KSampler")
  if (!save || !sampler) return out
  const decodeRef = save.inputs.images as [string, number]
  const decode = out[decodeRef[0]]
  const positive = sampler.inputs.positive as [string, number]
  const clip = out[positive[0]]?.inputs.clip
  if (!decode || !clip) return out
  out.fd_detector = {
    class_type: "UltralyticsDetectorProvider",
    inputs: { model_name: "bbox/face_yolov8m.pt" },
  }
  out.fd = {
    class_type: "FaceDetailer",
    inputs: {
      image: decodeRef,
      model: sampler.inputs.model,
      clip,
      vae: decode.inputs.vae,
      positive: sampler.inputs.positive,
      negative: sampler.inputs.negative,
      bbox_detector: ["fd_detector", 0],
      guide_size: 512,
      guide_size_for: true,
      max_size: 1024,
      seed: params.seed,
      steps: params.steps,
      cfg: params.cfg,
      sampler_name: params.sampler,
      scheduler: params.scheduler,
      denoise: 0.4,
      feather: 5,
      noise_mask: true,
      force_inpaint: true,
      bbox_threshold: 0.5,
      bbox_dilation: 10,
      bbox_crop_factor: 3,
      sam_detection_hint: "center-1",
      sam_dilation: 0,
      sam_threshold: 0.93,
      sam_bbox_expansion: 0,
      sam_mask_hint_threshold: 0.7,
      sam_mask_hint_use_negative: "False",
      drop_size: 10,
      wildcard: "",
      cycle: 1,
      inpaint_model: false,
      noise_mask_feather: 20,
    },
  }
  save.inputs.images = ["fd", 0]
  return out
}

/** Every node class a workflow needs (with a LoRA when `withLora`). */
export function requiredNodes(id: WorkflowId, withLora = false): string[] {
  const spec = WORKFLOWS[id]
  const nodes = new Set(
    Object.values(spec.template).map((node) => node.class_type)
  )
  if (withLora) nodes.add(spec.lora.clip ? "LoraLoader" : "LoraLoaderModelOnly")
  if (spec.upscale1080) for (const n of UPSCALE_1080_NODES) nodes.add(n)
  return [...nodes].sort()
}

/** Custom node packs for the classes ComfyUI does not ship. */
export const CUSTOM_NODE_PACKS: Record<string, { pack: string; url: string }> =
  {
    UnetLoaderGGUF: {
      pack: "ComfyUI-GGUF",
      url: "https://github.com/city96/ComfyUI-GGUF",
    },
    IPAdapterUnifiedLoaderFaceID: {
      pack: "ComfyUI_IPAdapter_plus (+ insightface)",
      url: "https://github.com/cubiq/ComfyUI_IPAdapter_plus",
    },
    IPAdapterFaceID: {
      pack: "ComfyUI_IPAdapter_plus (+ insightface)",
      url: "https://github.com/cubiq/ComfyUI_IPAdapter_plus",
    },
    FaceDetailer: {
      pack: "ComfyUI-Impact-Pack",
      url: "https://github.com/ltdrdata/ComfyUI-Impact-Pack",
    },
    UltralyticsDetectorProvider: {
      pack: "ComfyUI-Impact-Subpack",
      url: "https://github.com/ltdrdata/ComfyUI-Impact-Subpack",
    },
    UltimateSDUpscale: {
      pack: "ComfyUI_UltimateSDUpscale",
      url: "https://github.com/ssitu/ComfyUI_UltimateSDUpscale",
    },
    ArtifixUpscaleFrames: {
      pack: "Artifix nodes (copy comfyui/artifix_nodes from this repo into ComfyUI/custom_nodes)",
      url: "docs/local-gpu.md",
    },
    [SMOOTH_NODE]: {
      pack: "ComfyUI-Frame-Interpolation",
      url: "https://github.com/Fannovel16/ComfyUI-Frame-Interpolation",
    },
    VHS_VideoCombine: {
      pack: "ComfyUI-VideoHelperSuite",
      url: "https://github.com/Kosinkadink/ComfyUI-VideoHelperSuite",
    },
  }

/** A model file a workflow needs, with where it goes and where to get it. */
export type RequiredFile = {
  loader: string
  input: string
  file: string
  folder: string
  url: string
  gb: number
}

const H3_HF = "https://huggingface.co/Comfy-Org/MiniMax-H3/resolve/main"
const H3_FILES: RequiredFile[] = [
  {
    loader: "UNETLoader",
    input: "unet_name",
    file: "minimax_h3_fl2va_pruned_int8_convrot.safetensors",
    folder: "models/diffusion_models",
    url: `${H3_HF}/diffusion_models/minimax_h3_fl2va_pruned_int8_convrot.safetensors`,
    gb: 21,
  },
  {
    loader: "CLIPLoader",
    input: "clip_name",
    file: "qwen3vl_32b_minimax_h3_nvfp4_awq.safetensors",
    folder: "models/text_encoders",
    url: `${H3_HF}/text_encoders/qwen3vl_32b_minimax_h3_nvfp4_awq.safetensors`,
    gb: 15.7,
  },
  {
    loader: "VAELoader",
    input: "vae_name",
    file: "minimax_h3_video_vae_int8_convrot.safetensors",
    folder: "models/vae",
    url: `${H3_HF}/vae/minimax_h3_video_vae_int8_convrot.safetensors`,
    gb: 2.8,
  },
  {
    loader: "VAELoader",
    input: "vae_name",
    file: "minimax_h3_audio_vae_fp32.safetensors",
    folder: "models/vae",
    url: `${H3_HF}/vae/minimax_h3_audio_vae_fp32.safetensors`,
    gb: 0.6,
  },
]

const CO = "https://huggingface.co/Comfy-Org"
const file = (
  loader: string,
  input: string,
  name: string,
  folder: string,
  path: string,
  gb: number
): RequiredFile => ({
  loader,
  input,
  file: name,
  folder: `models/${folder}`,
  url: `${CO}/${path}/${name}`,
  gb,
})
const WAN_TEXT = file(
  "CLIPLoader",
  "clip_name",
  "umt5_xxl_fp8_e4m3fn_scaled.safetensors",
  "text_encoders",
  "Wan_2.1_ComfyUI_repackaged/resolve/main/split_files/text_encoders",
  6.7
)
const WAN21_VAE = file(
  "VAELoader",
  "vae_name",
  "wan_2.1_vae.safetensors",
  "vae",
  "Wan_2.2_ComfyUI_Repackaged/resolve/main/split_files/vae",
  0.3
)

/** Model files beyond the picked model (13.53 MiniMax H3, 13.54 AI OFM). */
export const REQUIRED_FILES: Partial<Record<WorkflowId, RequiredFile[]>> = {
  "z-image": [
    file(
      "UNETLoader",
      "unet_name",
      "z_image_int8_convrot.safetensors",
      "diffusion_models",
      "Z-Image/resolve/main/split_files/diffusion_models",
      6.2
    ),
    file(
      "CLIPLoader",
      "clip_name",
      "qwen_3_4b.safetensors",
      "text_encoders",
      "z_image_turbo/resolve/main/split_files/text_encoders",
      8
    ),
    file(
      "VAELoader",
      "vae_name",
      "ae.safetensors",
      "vae",
      "z_image_turbo/resolve/main/split_files/vae",
      0.3
    ),
  ],
  "qwen-edit": [
    file(
      "UNETLoader",
      "unet_name",
      "qwen_image_edit_2511_fp8mixed.safetensors",
      "diffusion_models",
      "Qwen-Image-Edit_ComfyUI/resolve/main/split_files/diffusion_models",
      20.5
    ),
    file(
      "CLIPLoader",
      "clip_name",
      "qwen_2.5_vl_7b_fp8_scaled.safetensors",
      "text_encoders",
      "HunyuanVideo_1.5_repackaged/resolve/main/split_files/text_encoders",
      9.4
    ),
    file(
      "VAELoader",
      "vae_name",
      "qwen_image_vae.safetensors",
      "vae",
      "Qwen-Image_ComfyUI/resolve/main/split_files/vae",
      0.3
    ),
  ],
  "qwen-image": [
    file(
      "UNETLoader",
      "unet_name",
      "qwen_image_2512_fp8_e4m3fn.safetensors",
      "diffusion_models",
      "Qwen-Image_ComfyUI/resolve/main/split_files/diffusion_models",
      20.4
    ),
    file(
      "CLIPLoader",
      "clip_name",
      "qwen_2.5_vl_7b_fp8_scaled.safetensors",
      "text_encoders",
      "HunyuanVideo_1.5_repackaged/resolve/main/split_files/text_encoders",
      9.4
    ),
    file(
      "VAELoader",
      "vae_name",
      "qwen_image_vae.safetensors",
      "vae",
      "Qwen-Image_ComfyUI/resolve/main/split_files/vae",
      0.3
    ),
    {
      loader: "LoraLoaderModelOnly",
      input: "lora_name",
      file: "Qwen-Image-2512-Lightning-8steps-V1.0-bf16.safetensors",
      folder: "models/loras",
      url: "https://huggingface.co/lightx2v/Qwen-Image-2512-Lightning/resolve/main/Qwen-Image-2512-Lightning-8steps-V1.0-bf16.safetensors",
      gb: 0.85,
    },
  ],
  "wan22-14b-i2v": [
    file(
      "UNETLoader",
      "unet_name",
      "wan2.2_i2v_high_noise_14B_fp8_scaled.safetensors",
      "diffusion_models",
      "Wan_2.2_ComfyUI_Repackaged/resolve/main/split_files/diffusion_models",
      14.3
    ),
    file(
      "UNETLoader",
      "unet_name",
      "wan2.2_i2v_low_noise_14B_fp8_scaled.safetensors",
      "diffusion_models",
      "Wan_2.2_ComfyUI_Repackaged/resolve/main/split_files/diffusion_models",
      14.3
    ),
    WAN_TEXT,
    WAN21_VAE,
  ],
  // The full 14B set plus the two Lightning LoRAs (13.59, 13.65).
  get "wan22-14b-i2v-lightning"() {
    return withLightning("wan22-14b-i2v", LIGHTNING_LORAS)
  },
  get "wan22-14b-t2v-lightning"() {
    return withLightning("wan22-14b-t2v", T2V_LIGHTNING_LORAS)
  },
  "wan22-14b-t2v": [
    file(
      "UNETLoader",
      "unet_name",
      "wan2.2_t2v_high_noise_14B_fp8_scaled.safetensors",
      "diffusion_models",
      "Wan_2.2_ComfyUI_Repackaged/resolve/main/split_files/diffusion_models",
      14.3
    ),
    file(
      "UNETLoader",
      "unet_name",
      "wan2.2_t2v_low_noise_14B_fp8_scaled.safetensors",
      "diffusion_models",
      "Wan_2.2_ComfyUI_Repackaged/resolve/main/split_files/diffusion_models",
      14.3
    ),
    WAN_TEXT,
    WAN21_VAE,
  ],
  "minimax-h3-t2v": H3_FILES,
  "minimax-h3-i2v": H3_FILES,
}

function withLightning(
  base: WorkflowId,
  loras: { high: string; low: string }
): RequiredFile[] {
  return [
    ...(REQUIRED_FILES[base] ?? []),
    ...[loras.high, loras.low].map((name) =>
      file(
        "LoraLoaderModelOnly",
        "lora_name",
        name,
        "loras",
        "Wan_2.2_ComfyUI_Repackaged/resolve/main/split_files/loras",
        1.2
      )
    ),
  ]
}

/** Files ComfyUI does not list yet, with a download message. */
export function missingFiles(
  id: WorkflowId,
  info: Record<string, { input?: { required?: Record<string, unknown> } }>
): { missing: RequiredFile[]; message?: string } {
  const missing = (REQUIRED_FILES[id] ?? []).filter((f) => {
    const spec = info[f.loader]?.input?.required?.[f.input]
    const options = Array.isArray(spec) && Array.isArray(spec[0]) ? spec[0] : []
    return !options.includes(f.file)
  })
  if (!missing.length) return { missing }
  const total = missing.reduce((sum, f) => sum + f.gb, 0)
  return {
    missing,
    message: `Download ${missing.length} model file(s), about ${Math.round(total)} GB, into ComfyUI: ${missing
      .map((f) => `${f.file} → ${f.folder} (${f.url})`)
      .join("; ")}. Then restart ComfyUI. See docs/local-gpu.md.`,
  }
}

/** Missing node classes, with a setup message naming the pack to install. */
export function missingNodes(
  id: WorkflowId,
  available: ReadonlySet<string>,
  withLora = false
): { missing: string[]; message?: string } {
  const missing = requiredNodes(id, withLora).filter((n) => !available.has(n))
  if (!missing.length) return { missing }
  const packs = [
    ...new Set(
      missing.map((n) =>
        CUSTOM_NODE_PACKS[n]
          ? `${CUSTOM_NODE_PACKS[n].pack} (${CUSTOM_NODE_PACKS[n].url})`
          : `${n} (update ComfyUI: it is a built-in node)`
      )
    ),
  ]
  return {
    missing,
    message: `ComfyUI is missing ${missing.join(", ")}. Install: ${packs.join("; ")}. See docs/local-gpu.md.`,
  }
}
