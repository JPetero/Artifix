/**
 * Scene builder for long videos (decision 13.61). A 5–20 minute video is
 * 60–240 clips of ~5 s; chaining every clip from the previous clip's last
 * frame lets the face drift further with each generation. Here every
 * segment starts from a fresh keyframe image of the character (her image
 * LoRA, or the same person edited into the scene from a reference photo),
 * then continues for at most `chain` clips from last frames. Within a
 * segment clips join seamlessly; segments join with a crossfade.
 * Pure and client-safe: the route turns the plan into job steps, the
 * runner executes it, the studio shows the plan before queueing.
 */

/**
 * Clips in one scenes video: 20 minutes of ~5 s clips plus what the
 * crossfades overlap (the long-form builder keeps its own 240).
 */
export const MAX_SCENE_CLIPS = 260

/** Seconds; 30 s is a quick face-consistency check before a long run. */
export const SCENE_LENGTHS = [30, 60, 120, 300, 600, 1200] as const
export const MAX_CHAIN = 6

export type PlannedStep = {
  role: "keyframe" | "clip"
  scene: number
  segment: number
  prompt: string
  /** Index of the step whose output starts this one. */
  from?: { step: number; frame: "image" | "last" }
}

export type ScenePlan = {
  steps: PlannedStep[]
  clips: number
  segments: number
  scenes: number
  /** Seconds of each transition between consecutive clips (0 = cut). */
  transitions: number[]
  totalSeconds: number
  /** True when the target needed more than MAX_SCENE_CLIPS clips. */
  capped: boolean
}

export function planScenes(input: {
  scenes: string[]
  targetSeconds: number
  clipSeconds: number
  chain: number
  crossfade: number
}): ScenePlan {
  const lines = input.scenes.map((s) => s.trim()).filter(Boolean)
  if (!lines.length) throw new Error("Describe at least one scene.")
  if (!(input.clipSeconds > 0)) throw new Error("Invalid clip length.")
  const chain = Math.max(1, Math.min(MAX_CHAIN, Math.floor(input.chain)))
  const crossfade = Math.max(
    0,
    Math.min(2, input.crossfade, input.clipSeconds / 2)
  )
  // Enough clips to reach the target after the crossfades overlap.
  let clips = Math.ceil(input.targetSeconds / input.clipSeconds)
  for (let i = 0; i < 3; i++) {
    const segments = estimateSegments(clips, lines.length, chain)
    clips = Math.ceil(
      (input.targetSeconds + (segments - 1) * crossfade) / input.clipSeconds
    )
  }
  const capped = clips > MAX_SCENE_CLIPS
  clips = Math.max(1, Math.min(MAX_SCENE_CLIPS, clips))
  const scenes = lines.slice(0, clips)
  // Clips per scene, as even as possible, earlier scenes first.
  const perScene = scenes.map(
    (_, i) =>
      Math.floor(clips / scenes.length) + (i < clips % scenes.length ? 1 : 0)
  )
  const steps: PlannedStep[] = []
  const transitions: number[] = []
  let segment = 0
  let clipCount = 0
  for (const [scene, prompt] of scenes.entries()) {
    for (let done = 0; done < perScene[scene]!; done += chain) {
      const keyframe = steps.length
      steps.push({ role: "keyframe", scene, segment, prompt })
      const length = Math.min(chain, perScene[scene]! - done)
      for (let k = 0; k < length; k++) {
        if (clipCount > 0) transitions.push(k === 0 ? crossfade : 0)
        steps.push({
          role: "clip",
          scene,
          segment,
          prompt,
          from:
            k === 0
              ? { step: keyframe, frame: "image" }
              : { step: steps.length - 1, frame: "last" },
        })
        clipCount += 1
      }
      segment += 1
    }
  }
  const totalSeconds =
    clipCount * input.clipSeconds - transitions.reduce((a, b) => a + b, 0)
  return {
    steps,
    clips: clipCount,
    segments: segment,
    scenes: scenes.length,
    transitions,
    totalSeconds: Math.round(totalSeconds * 100) / 100,
    capped,
  }
}

function estimateSegments(clips: number, scenes: number, chain: number) {
  const n = Math.min(scenes, clips)
  let segments = 0
  for (let i = 0; i < n; i++) {
    const own = Math.floor(clips / n) + (i < clips % n ? 1 : 0)
    segments += Math.ceil(own / chain)
  }
  return Math.max(1, segments)
}

/**
 * Time estimate from this PC's own finished steps of the same workflow
 * (seconds each), or null before there is any history to go on.
 */
export function estimateSeconds(
  plan: Pick<ScenePlan, "clips" | "segments">,
  measured: { clip?: number; keyframe?: number }
): number | null {
  if (!measured.clip) return null
  return Math.round(
    plan.clips * measured.clip + plan.segments * (measured.keyframe ?? 0)
  )
}
