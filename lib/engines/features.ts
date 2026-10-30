import { smoothInputs, UPSCALE_1080_NODES } from "@/lib/local-gpu/workflows"

import { UPSCALE_MODEL } from "./clip-finish"

/**
 * What the user's engine can run (decision 13.116): the film and Cast
 * features that need Artifix's nodes, models or tools, each with what is
 * missing in plain words. Read from ComfyUI's /object_info and Artifix's
 * /artifix/capabilities (null on engines older than 13.116). Pure.
 */

export type EngineCapabilities = {
  ffmpeg: boolean
  onnxruntime: boolean
  onnxGpu: boolean
  birefnet: boolean
  /** A Python with faster-whisper (13.117). */
  whisper: boolean
}

export type EngineFeature = {
  id:
    | "upscale"
    | "slowmo"
    | "render"
    | "cutout"
    | "video-cutout"
    | "reframe"
    | "stabilize"
    | "reverse"
    | "captions"
  label: string
  ok: boolean
  /** Why it is off, in words; null when it works. */
  missing: string | null
}

type ObjectInfo = Record<
  string,
  { input?: { required?: Record<string, unknown> } }
>

const UPDATE = "Run the latest Artifix installer (or the engine setup again)."

/** The options of a combo input, in either /object_info shape. */
function comboOptions(spec: unknown): unknown[] {
  if (!Array.isArray(spec)) return []
  if (Array.isArray(spec[0])) return spec[0]
  const config = spec[1] as { options?: unknown } | undefined
  return spec[0] === "COMBO" && Array.isArray(config?.options)
    ? config.options
    : []
}

export function engineFeatures(
  info: ObjectInfo,
  caps: EngineCapabilities | null
): EngineFeature[] {
  const has = (...nodes: string[]) => nodes.every((node) => Boolean(info[node]))
  const loadsClips = has("LoadVideo", "GetVideoComponents", "VHS_VideoCombine")
  const feature = (
    id: EngineFeature["id"],
    label: string,
    reasons: (string | false | null)[]
  ): EngineFeature => {
    const missing = reasons.filter((r): r is string => Boolean(r))
    return {
      id,
      label,
      ok: missing.length === 0,
      missing: missing.length ? `${missing.join(" ")} ${UPDATE}` : null,
    }
  }
  const noCaps = !caps && "The engine's Artifix nodes are out of date."
  const birefnet = [
    noCaps,
    caps && !caps.onnxruntime && "onnxruntime is missing.",
    caps && !caps.birefnet && "The BiRefNet model is missing.",
  ]
  return [
    feature("upscale", "Upscale clips to 1080p", [
      !loadsClips && "ComfyUI cannot load videos.",
      !has(...UPSCALE_1080_NODES) && "The Artifix upscale node is missing.",
      has("UpscaleModelLoader") &&
        !comboOptions(
          info.UpscaleModelLoader?.input?.required?.model_name
        ).includes(UPSCALE_MODEL) &&
        "The Real-ESRGAN model is missing.",
    ]),
    feature("slowmo", "Slow motion", [
      !loadsClips && "ComfyUI cannot load videos.",
      !smoothInputs(info) && "The frame interpolation pack is missing.",
    ]),
    feature("render", "Full-quality film export", [
      !has("ArtifixRenderFilm") && "The Artifix render node is missing.",
      noCaps,
      caps && !caps.ffmpeg && "FFmpeg is missing.",
    ]),
    feature("cutout", "Remove picture backgrounds", [
      !has("ArtifixRemoveBackground") &&
        "The Artifix background node is missing.",
      ...birefnet,
    ]),
    feature("video-cutout", "Replace clip backgrounds", [
      !has("ArtifixRemoveVideoBackground") &&
        "The Artifix background node is missing.",
      ...birefnet,
      caps && !caps.ffmpeg && "FFmpeg is missing.",
    ]),
    feature("reframe", "Reframe clips to the film's shape", [
      !has("ArtifixReframe") && "The Artifix reframe node is missing.",
      ...birefnet,
      caps && !caps.ffmpeg && "FFmpeg is missing.",
    ]),
    feature("stabilize", "Stabilise shaky clips", [
      !has("ArtifixStabilize") && "The Artifix stabilise node is missing.",
      noCaps,
      caps && !caps.ffmpeg && "FFmpeg is missing.",
    ]),
    feature("reverse", "Reverse and boomerang clips", [
      !has("ArtifixReverse") && "The Artifix reverse node is missing.",
      noCaps,
      caps && !caps.ffmpeg && "FFmpeg is missing.",
    ]),
    feature("captions", "Captions from speech", [
      !has("ArtifixTranscribe") && "The Artifix speech node is missing.",
      noCaps,
      caps &&
        !caps.whisper &&
        "faster-whisper is missing (the installer's Clipper part).",
    ]),
  ]
}

export function parseCapabilities(value: unknown): EngineCapabilities | null {
  if (!value || typeof value !== "object") return null
  const v = value as Record<string, unknown>
  if (v.version !== 1) return null
  return {
    ffmpeg: v.ffmpeg === true,
    onnxruntime: v.onnxruntime === true,
    onnxGpu: v.onnxGpu === true,
    birefnet: v.birefnet === true,
    whisper: v.whisper === true,
  }
}
