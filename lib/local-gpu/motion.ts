/**
 * Camera and subject motion for the video workflows (decision 13.60). Wan
 * and MiniMax H3 take motion only from the prompt (no camera-control
 * conditioning in these workflows), so the controls compose plain prompt
 * language the models were captioned with. Pure and client-safe.
 */

export const CAMERA_MOVES = {
  none: "",
  static: "static camera, locked-off tripod shot",
  "push-in": "slow dolly in toward the subject",
  "pull-out": "slow dolly out away from the subject",
  "pan-left": "camera pans slowly to the left",
  "pan-right": "camera pans slowly to the right",
  "tilt-up": "camera tilts slowly upward",
  "tilt-down": "camera tilts slowly downward",
  "orbit-left": "camera orbits slowly around the subject to the left",
  "orbit-right": "camera orbits slowly around the subject to the right",
  handheld: "handheld camera, subtle natural sway",
  tracking: "tracking shot, camera follows the subject",
  crane: "crane shot, camera rises smoothly",
} as const

export type CameraMove = keyof typeof CAMERA_MOVES

export const CAMERA_LABELS: Record<CameraMove, string> = {
  none: "Prompt only",
  static: "Static",
  "push-in": "Push in",
  "pull-out": "Pull out",
  "pan-left": "Pan left",
  "pan-right": "Pan right",
  "tilt-up": "Tilt up",
  "tilt-down": "Tilt down",
  "orbit-left": "Orbit left",
  "orbit-right": "Orbit right",
  handheld: "Handheld",
  tracking: "Tracking",
  crane: "Crane up",
}

export function isCameraMove(value: unknown): value is CameraMove {
  return typeof value === "string" && value in CAMERA_MOVES
}

/** The scene prompt, then the subject's motion, then the camera move. */
export function composeVideoPrompt(input: {
  prompt: string
  motion?: string
  camera?: CameraMove
}): string {
  const clean = (v: string | undefined) =>
    (v ?? "").trim().replace(/[\s,.;]+$/, "")
  return [
    clean(input.prompt),
    clean(input.motion),
    CAMERA_MOVES[input.camera ?? "none"],
  ]
    .filter(Boolean)
    .join(". ")
}
