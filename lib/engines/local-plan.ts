import type { GenerationPlane } from "@/generation/catalog"
import { checkPromptForMinors } from "@/lib/local-gpu/prompt-filter"

import {
  enhanceEditPrompt,
  enhancePhotoPrompt,
  tunePrompt,
  wanNegative,
} from "./prompt-tune"
import {
  buildWorkflow,
  resolveParams,
  WORKFLOWS,
  type ApiWorkflow,
  type SmoothInputs,
  type WorkflowId,
} from "@/lib/local-gpu/workflows"

/**
 * The "Your PC" engine (decision 13.81): a Cast or film plane, meant for a
 * Higgsfield model, mapped to one of Artifix's bundled ComfyUI workflows
 * (decision 13.41) that runs on the user's own computer for free.
 *
 * - an image with no references → Z-Image (text to photo);
 * - an image with references → Qwen Image Edit 2511 from the first
 *   reference (the character's identity or the previous frame);
 * - a video → Wan 2.2 5B image to video from the start frame on "fast";
 *   Wan 2.2 14B with the Lightning LoRAs on "best" (decision 13.92), the
 *   model SimpliGen-class apps animate with.
 *
 * Pure: the browser runner (comfy-browser.ts) uploads the image, submits
 * the workflow and brings the result back.
 */

/** "max" (decision 13.143) is best at 576p: steadier hands, about twice the time. */
export type LocalQuality = "fast" | "best" | "max"
/**
 * "auto" (decision 13.144): MiniMax H3 from words alone, Wan from a start
 * frame. On the owner's tests H3 made the cleanest text-to-video (a fox in
 * snow) but a worse person from a picture than Wan with the face pass.
 */
export type LocalVideoModel = "auto" | "wan" | "h3"

/**
 * Engine power (decision 13.155): how big a card the PC has. Each step up
 * renders video one native size larger (480p → 576p → 720p) for the same
 * Speed choice; Standard is the 8 GB behaviour unchanged. "auto" in the
 * preferences follows the card ComfyUI reports.
 */
export type EnginePower = "standard" | "high" | "ultra"
export type EnginePowerChoice = "auto" | EnginePower

/** The least video memory each power level is meant for, in GB. */
export const POWER_MIN_VRAM: Record<EnginePower, number> = {
  standard: 0,
  high: 12,
  ultra: 24,
}

/** The power a card supports: under 12 GB Standard, under 24 GB High, else Ultra. */
export function powerForVram(vramGb: number | null): EnginePower {
  // ComfyUI reports a 12 GB card as about 11.9 GB, a 24 GB one as 23.9.
  if (vramGb === null || vramGb < POWER_MIN_VRAM.high - 0.5) return "standard"
  return vramGb < POWER_MIN_VRAM.ultra - 0.5 ? "high" : "ultra"
}

/** The power to render with: the choice, or the card's own on Auto. */
export function resolvePower(
  choice: EnginePowerChoice,
  vramGb: number | null
): EnginePower {
  return choice === "auto" ? powerForVram(vramGb) : choice
}

const POWER_BOOST: Record<EnginePower, number> = {
  standard: 0,
  high: 1,
  ultra: 2,
}

export type LocalJob = {
  workflow: WorkflowId
  output: "image" | "video"
  prompt: string
  /** The image ComfyUI loads (a reference or the start frame), if any. */
  imageUrl: string | null
  width: number
  height: number
  /** Video only. */
  frames: number
  fps: number
  quality: LocalQuality
  /** The references the local model cannot use (it takes one image). */
  droppedReferences: number
  /** In place of the workflow's default negative prompt. */
  negative?: string
  /** More references for Qwen Image Edit, after imageUrl (13.148). */
  moreImageUrls?: string[]
}

const IMAGE_SIZES: Record<string, [number, number]> = {
  "1:1": [1024, 1024],
  "3:4": [896, 1152],
  "4:3": [1152, 896],
  "2:3": [832, 1248],
  "3:2": [1248, 832],
  "4:5": [928, 1152],
  "5:4": [1152, 928],
  "9:16": [768, 1360],
  "16:9": [1360, 768],
  "21:9": [1536, 656],
}

/** Wan 2.2 5B's 720p sizes (and a square one), by the frame's aspect. */
const VIDEO_SIZES: Record<string, [number, number]> = {
  "16:9": [1280, 704],
  "9:16": [704, 1280],
  "1:1": [960, 960],
}

/** Wan 2.2 14B's sizes: its 16-fps grid at 81 frames (13.92). */
// 480p, as SimpliGen renders it (13.99): 720p took 3½ h on an 8 GB card
// with 16 GB RAM; Real-ESRGAN then takes every frame to 1080p.
const VIDEO_SIZES_14B: Record<string, [number, number]> = {
  "16:9": [832, 480],
  "9:16": [480, 832],
  "1:1": [624, 624],
}
/** Max (13.143): 576p, so hands and leashes keep their shape; 40 min per 5 s. */
const VIDEO_SIZES_14B_MAX: Record<string, [number, number]> = {
  "16:9": [1024, 576],
  "9:16": [576, 1024],
  "1:1": [768, 768],
}
/** 720p, Wan 14B's native top size, for High and Ultra power (13.155). */
const VIDEO_SIZES_14B_HD: Record<string, [number, number]> = {
  "16:9": [1280, 720],
  "9:16": [720, 1280],
  "1:1": [960, 960],
}
const WAN14B_LADDER = [VIDEO_SIZES_14B, VIDEO_SIZES_14B_MAX, VIDEO_SIZES_14B_HD]
const WAN14B_FPS = 16
const WAN14B_MAX_FRAMES = 81

const WAN22_FPS = 24
/** Wan's longest clip: 121 frames, about 5 s at 24 fps. */
const WAN22_MAX_FRAMES = 121

/** Frames for a duration: 4n+1, at most 121 (Wan's latent grid). */
export function wanFrames(seconds: number, quality: LocalQuality): number {
  const wanted = Math.round(seconds * WAN22_FPS) + 1
  const cap = quality === "fast" ? 73 : WAN22_MAX_FRAMES
  const frames = Math.min(cap, Math.max(25, wanted))
  return Math.floor((frames - 1) / 4) * 4 + 1
}

export function localJobFor(
  plane: GenerationPlane,
  options: {
    surface: "image" | "video"
    aspect: string
    quality: LocalQuality
    videoModel?: LocalVideoModel
    power?: EnginePower
  }
): LocalJob | { error: string } {
  const boost = POWER_BOOST[options.power ?? "standard"]
  const prompt = plane.prompt.text.trim()
  const check = checkPromptForMinors(prompt)
  if (!check.ok) return { error: check.reason }
  // Max is best with a bigger video; every other pass is the same (13.143).
  const max = options.quality === "max"
  if (max) options = { ...options, quality: "best" }
  if (options.surface === "video") {
    const start = plane.media.start?.[0]?.url
    // Auto sends pictures to H3 too while the owner tests it (13.160).
    const h3 = options.videoModel === "h3" || options.videoModel === "auto"
    if (h3)
      return h3Job(prompt, start ?? null, plane, {
        ...options,
        quality: max ? "max" : options.quality,
        boost,
      })
    if (!start) return { error: "Pick the frame to animate." }
    const duration = Number(plane.settings.duration ?? 5)
    const seconds = Number.isFinite(duration) ? duration : 5
    if (options.quality === "best") {
      const sizes =
        WAN14B_LADDER[Math.min(WAN14B_LADDER.length - 1, (max ? 1 : 0) + boost)]!
      const [width, height] = sizes[options.aspect] ?? sizes["9:16"]!
      const wanted = Math.round(seconds * WAN14B_FPS) + 1
      const frames = Math.min(WAN14B_MAX_FRAMES, Math.max(17, wanted))
      return {
        workflow: "wan22-14b-i2v-lightning",
        output: "video",
        prompt: tunePrompt(prompt, "wan-video"),
        // The camera holds unless the prompt moves it (13.122).
        negative: wanNegative(
          prompt,
          WORKFLOWS["wan22-14b-i2v-lightning"].defaults.negative ?? ""
        ),
        imageUrl: start,
        width,
        height,
        frames: Math.floor((frames - 1) / 4) * 4 + 1,
        fps: WAN14B_FPS,
        quality: options.quality,
        droppedReferences: 0,
      }
    }
    const [width, height] = VIDEO_SIZES[options.aspect] ?? VIDEO_SIZES["9:16"]!
    return {
      workflow: "wan22-i2v",
      output: "video",
      prompt: tunePrompt(prompt, "wan-video"),
      imageUrl: start,
      width,
      height,
      frames: wanFrames(
        Number.isFinite(duration) ? duration : 5,
        options.quality
      ),
      fps: WAN22_FPS,
      quality: options.quality,
      droppedReferences: 0,
    }
  }
  const references = pickReferences(plane.media.reference ?? [], 3)
  const dropped = Math.max(0, (plane.media.reference ?? []).length - references.length)
  const [width, height] = IMAGE_SIZES[options.aspect] ?? IMAGE_SIZES["3:4"]!
  // Words to be written in the picture go to Qwen-Image (13.91): Z-Image
  // draws letter-like shapes, not text.
  const text = !references.length && WANTS_TEXT.test(prompt)
  return {
    workflow: references.length ? "qwen-edit" : text ? "qwen-image" : "z-image",
    output: "image",
    prompt: references.length
      ? references.length > 1
        ? `${enhanceEditPrompt(prompt)} ${ONE_PERSON}`
        : enhanceEditPrompt(prompt)
      : enhancePhotoPrompt(prompt),
    imageUrl: references[0]?.url ?? null,
    moreImageUrls: references.slice(1).map((reference) => reference.url),
    width,
    height,
    frames: 1,
    fps: WAN22_FPS,
    quality: options.quality,
    droppedReferences: dropped,
  }
}

/**
 * MiniMax H3 on the user's PC (decision 13.141): video with sound, from a
 * start frame or from words alone. Sizes for 8 GB cards, as SimpliGen's
 * lowest tier runs it: "fast" 640×352 for about 3 s, "best" 832×480 for
 * about 5 s, on H3's 32 px grid and 17k+5 frames at 24 fps.
 */
const H3_SIZES: Record<LocalQuality, Record<string, [number, number]>> = {
  fast: { "16:9": [640, 352], "9:16": [352, 640], "1:1": [480, 480] },
  best: { "16:9": [832, 480], "9:16": [480, 832], "1:1": [640, 640] },
  // Max (13.143): background people keep their arms and clothes; ~15 min per 5 s.
  max: { "16:9": [1024, 576], "9:16": [576, 1024], "1:1": [768, 768] },
}
/** 720p on H3's 32 px grid, for High and Ultra power (13.155). */
const H3_HD: Record<string, [number, number]> = {
  "16:9": [1280, 704],
  "9:16": [704, 1280],
  "1:1": [960, 960],
}
const H3_LADDER = [H3_SIZES.fast, H3_SIZES.best, H3_SIZES.max, H3_HD]
const H3_FPS = 24

function h3Job(
  prompt: string,
  start: string | null,
  plane: GenerationPlane,
  options: { aspect: string; quality: LocalQuality; boost?: number }
): LocalJob {
  const step = { fast: 0, best: 1, max: 2 }[options.quality]
  const level = Math.min(H3_LADDER.length - 1, step + (options.boost ?? 0))
  const sizes = H3_LADDER[level]!
  const [width, height] = sizes[options.aspect] ?? sizes["9:16"]!
  const duration = Number(plane.settings.duration ?? 5)
  const seconds = Math.min(
    level === 0 ? 3 : 5,
    Number.isFinite(duration) ? duration : 5
  )
  const frames = Math.max(1, Math.round((seconds * H3_FPS - 5) / 17)) * 17 + 5
  return {
    workflow: start ? "minimax-h3-i2v" : "minimax-h3-t2v",
    output: "video",
    prompt: tunePrompt(prompt, "wan-video"),
    imageUrl: start,
    width,
    height,
    frames,
    fps: H3_FPS,
    quality: options.quality === "max" ? "best" : options.quality,
    droppedReferences: 0,
  }
}

/**
 * The references Qwen Image Edit takes (13.148), from a plane's list: the
 * first image of each owner (a Cast asset id starts with its member or look
 * id), so the face, then an outfit, a location or a product. Two pictures of
 * the same face made the model draw the person twice (owner's test).
 */
export function pickReferences<T extends { id: string }>(
  references: readonly T[],
  max: number
): T[] {
  const groups = new Map<string, T[]>()
  for (const reference of references) {
    const owner = reference.id.includes(":")
      ? reference.id.slice(0, reference.id.indexOf(":"))
      : reference.id
    groups.set(owner, [...(groups.get(owner) ?? []), reference])
  }
  return [...groups.values()].map((group) => group[0]!).slice(0, max)
}

/** With more than one reference, so the person is drawn once (13.148). */
export const ONE_PERSON =
  "The first reference picture is the person; the others show what to use (an outfit, a place, a product). Show the person only once."

/** A prompt asking for written words: quoted text, a sign, a label. */
export const WANTS_TEXT =
  /["“”][^"“”]{2,}["“”]|(sign|signage|label|logo|poster|headline|caption|lettering|typography|banner|menu board|neon text|that says|that reads|with the (word|words|text))/i

/** Fewer steps on "fast": usable on modest GPUs and CPUs. */
const FAST_STEPS: Partial<Record<WorkflowId, number>> = {
  "z-image": 12,
  "qwen-edit": 20,
  "wan22-i2v": 20,
}

/**
 * The API workflow for a job, once its image is in ComfyUI's input folder
 * (`image` is the name /upload/image answered). Extra passes that need
 * Artifix's own nodes (1080p upscale) stay off, so a stock ComfyUI with
 * the models runs it. `extras` are the core-node finishing passes this
 * ComfyUI can run (decision 13.88): SeedVR2 HD and frame smoothing.
 */
export function localWorkflow(
  job: LocalJob,
  image: string | null,
  seed: number,
  jobId: string,
  extras: {
    hd?: boolean
    upscale1080?: boolean
    nag?: boolean
    videoFace?: boolean
    upscaleInNode?: boolean
    editLightning?: boolean
    h3Realism?: boolean
    cleanAudio?: boolean
    moreImages?: string[]
    photoPass?: boolean
    photoDetail?: boolean
    smooth?: SmoothInputs
    candidates?: number
    faceFix?: boolean
    handFix?: boolean
  } = {}
): ApiWorkflow {
  const params = resolveParams(job.workflow, {
    prompt: job.prompt,
    negative: job.negative,
    seed,
    width: job.width,
    height: job.height,
    ...(job.output === "video" ? { frames: job.frames, fps: job.fps } : {}),
    // Best images with HD (13.90): the full-step render, then SeedVR2 at
    // twice the size at full strength. A 12-step base is too soft in the
    // shadows; SeedVR2 smears what is not there instead of sharpening it.
    ...(job.quality === "fast" && FAST_STEPS[job.workflow]
      ? { steps: FAST_STEPS[job.workflow], refine: false }
      : {}),
    upscale1080: job.output === "video" && extras.upscale1080 === true,
    upscaleInNode: extras.upscaleInNode,
    editLightning: job.workflow === "qwen-edit" && extras.editLightning,
    h3Realism: job.workflow.startsWith("minimax-h3") && extras.h3Realism,
    cleanAudio: job.workflow.startsWith("minimax-h3") && extras.cleanAudio,
    moreImages: job.workflow === "qwen-edit" ? extras.moreImages : undefined,
    // Best reference pictures get the Z-Image photo pass (13.152).
    photoPass:
      job.workflow === "qwen-edit" && job.quality === "best" && extras.photoPass,
    photoDetail: extras.photoDetail,
    ...(job.output === "video"
      ? // Real-ESRGAN, as SimpliGen does (13.99), wins over SeedVR2, which
        // paints halos on video; SeedVR2 stays the fallback.
        {
          hd: extras.hd && !extras.upscale1080,
          nag: extras.nag,
          // Best video only reaches here on Wan 14B Lightning (13.114).
          motion: job.quality === "best",
          // The face pass (13.140) when our video face nodes are installed.
          videoFace: job.quality === "best" && extras.videoFace,
          smooth: extras.smooth,
        }
      : extras.candidates
        ? { batch: extras.candidates }
        : {
            hd: extras.hd,
            // The detail pass resamples with the job's model: Z-Image only;
            // Qwen-Image's 20B model at 1.5x is too slow on 8 GB.
            detail:
              extras.hd && job.quality === "best" && job.workflow === "z-image",
            faceFix:
              extras.faceFix &&
              job.quality === "best" &&
              job.workflow === "z-image",
            handFix:
              extras.handFix &&
              job.quality === "best" &&
              job.workflow === "z-image",
          }),
    ...(image ? { image } : {}),
  })
  return buildWorkflow(job.workflow, params, jobId)
}

/** A ComfyUI address the browser may call: http(s) on this computer or LAN. */
export function normalizeEngineUrl(value: string): string | null {
  const text = value.trim().replace(/\/+$/, "")
  let url: URL
  try {
    if (text.includes("://") && !/^https?:\/\//i.test(text)) return null
    url = new URL(/^https?:\/\//i.test(text) ? text : `http://${text}`)
  } catch {
    return null
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") return null
  if (url.username || url.password || url.search || url.hash) return null
  return `${url.protocol}//${url.host}${url.pathname.replace(/\/+$/, "")}`
}

export const DEFAULT_ENGINE_URL = "http://127.0.0.1:8188"

/**
 * The finishing passes (decision 13.91) on an image already in ComfyUI's
 * input folder, the best of the candidates: the detail pass, then SeedVR2.
 * Built from the full job workflow with the detail pass fed by a
 * LoadImage, so ComfyUI skips the first render (unused nodes never run).
 */
export function finishWorkflow(
  job: LocalJob,
  picked: string,
  seed: number,
  jobId: string,
  faceFix = false
): ApiWorkflow {
  const workflow = localWorkflow(job, null, seed, jobId, { hd: true, faceFix })
  const entry = workflow.ff_crops ?? workflow.dt_up ?? workflow.hd_resize
  if (!entry) throw new Error("This workflow has no finishing passes.")
  // Every link to the first render's decoded image now reads the picked one.
  const [rendered] = (entry.inputs.image ?? entry.inputs.input) as [string, number]
  workflow.finish_in = {
    class_type: "LoadImage",
    inputs: { image: picked },
  }
  for (const node of Object.values(workflow))
    for (const [key, value] of Object.entries(node.inputs))
      if (Array.isArray(value) && value[0] === rendered && value[1] === 0)
        node.inputs[key] = ["finish_in", 0]
  return workflow
}

/** Best-of-N candidates (13.91): Z-Image, whose batch of four fits 8 GB. */
export function picksBest(job: LocalJob): boolean {
  return job.output === "image" && job.workflow === "z-image"
}
