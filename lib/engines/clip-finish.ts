import {
  applyUpscale1080,
  CORE_SMOOTH_MODEL,
  SMOOTH_FACTOR,
  SMOOTH_NODE,
  type ApiWorkflow,
  type SmoothInputs,
} from "@/lib/local-gpu/workflows"

/**
 * Clip finishing on the Your PC engine (decision 13.101): a film clip that
 * is already made goes through the user's ComfyUI once more.
 *
 * - "upscale": every frame through Real-ESRGAN to a 1920 px long side
 *   (our ArtifixUpscaleFrames node, 13.99), same frame rate and sound.
 * - "slowmo": one new frame between every two (RIFE, or core FILM), played
 *   at the clip's own frame rate, so it runs twice as long, smoothly. The
 *   sound would no longer match, so it is dropped.
 *
 * Core LoadVideo + GetVideoComponents decode the clip (ComfyUI v0.42 node
 * names); VHS_VideoCombine encodes it, as every Artifix video workflow
 * does. Pure: the browser fills in the uploaded file name.
 */

export type ClipFinish = "upscale" | "slowmo"

export const UPSCALE_MODEL = "RealESRGAN_x4plus.pth"

export function clipFinishWorkflow(
  mode: ClipFinish,
  video: string,
  jobId: string,
  smooth: SmoothInputs | null = null
): ApiWorkflow {
  const base: ApiWorkflow = {
    load: { class_type: "LoadVideo", inputs: { file: video } },
    parts: { class_type: "GetVideoComponents", inputs: { video: ["load", 0] } },
    combine: {
      class_type: "VHS_VideoCombine",
      inputs: {
        images: ["parts", 0],
        frame_rate: ["parts", 2],
        loop_count: 0,
        filename_prefix: `artifix/${jobId}`,
        format: "video/h264-mp4",
        pix_fmt: "yuv420p",
        crf: 17,
        save_metadata: true,
        pingpong: false,
        save_output: true,
      },
    },
  }
  if (mode === "upscale") {
    base.combine!.inputs.audio = ["parts", 1]
    return applyUpscale1080(base, UPSCALE_MODEL)
  }
  if (!smooth) throw new Error("Smooth motion is not installed on your PC.")
  if (typeof smooth.core_model === "string") {
    base.smooth_model = {
      class_type: "FrameInterpolationModelLoader",
      inputs: { model_name: CORE_SMOOTH_MODEL },
    }
    base.smooth = {
      class_type: "FrameInterpolate",
      inputs: {
        interp_model: ["smooth_model", 0],
        images: ["parts", 0],
        multiplier: SMOOTH_FACTOR,
      },
    }
  } else
    base.smooth = {
      class_type: SMOOTH_NODE,
      inputs: { ...smooth, frames: ["parts", 0] },
    }
  base.combine!.inputs.images = ["smooth", 0]
  return base
}

/** How long a clip runs after finishing. */
export function finishedDuration(mode: ClipFinish, seconds: number): number {
  return mode === "slowmo" ? seconds * SMOOTH_FACTOR : seconds
}
