import assert from "node:assert/strict"
import { test } from "node:test"

import { registerTsResolver } from "./catalog-harness.mjs"

// Decision 13.101: clip upscale and slow motion on the Your PC engine.

registerTsResolver()
const finish = await import("../lib/engines/clip-finish.ts")

const links = (workflow) =>
  Object.values(workflow).flatMap((node) =>
    Object.values(node.inputs).filter((v) => Array.isArray(v))
  )

const wired = (workflow) => {
  for (const [id] of links(workflow)) assert.ok(workflow[id], `missing node ${id}`)
}

test("upscale: Real-ESRGAN frames to 1920, keeps sound and frame rate", () => {
  const w = finish.clipFinishWorkflow("upscale", "artifix-1.mp4", "job1")
  wired(w)
  assert.equal(w.load.class_type, "LoadVideo")
  assert.equal(w.load.inputs.file, "artifix-1.mp4")
  assert.equal(w.up_model.inputs.model_name, "RealESRGAN_x4plus.pth")
  assert.deepEqual(w.up_frames.inputs.image, ["parts", 0])
  assert.equal(w.up_frames.inputs.long_side, 1920)
  assert.deepEqual(w.combine.inputs.images, ["up_blend", 0], "30% Real-ESRGAN (13.113)")
  assert.deepEqual(w.combine.inputs.audio, ["parts", 1])
  assert.deepEqual(w.combine.inputs.frame_rate, ["parts", 2])
  assert.equal(w.combine.inputs.filename_prefix, "artifix/job1")
})

test("slow motion: RIFE frames at the same rate, no sound", () => {
  const w = finish.clipFinishWorkflow("slowmo", "a.mp4", "j", { ckpt_name: "rife49.pth", multiplier: 2 })
  wired(w)
  assert.equal(w.smooth.class_type, "RIFE VFI")
  assert.deepEqual(w.smooth.inputs.frames, ["parts", 0])
  assert.deepEqual(w.combine.inputs.images, ["smooth", 0])
  assert.deepEqual(w.combine.inputs.frame_rate, ["parts", 2])
  assert.equal(w.combine.inputs.audio, undefined)
  assert.equal(finish.finishedDuration("slowmo", 5), 10)
  assert.equal(finish.finishedDuration("upscale", 5), 5)
})

test("slow motion: core FILM fallback, and a clear error without either", () => {
  const w = finish.clipFinishWorkflow("slowmo", "a.mp4", "j", { core_model: "film_net_fp16.safetensors", multiplier: 2 })
  wired(w)
  assert.equal(w.smooth.class_type, "FrameInterpolate")
  assert.deepEqual(w.smooth.inputs.interp_model, ["smooth_model", 0])
  assert.throws(() => finish.clipFinishWorkflow("slowmo", "a.mp4", "j"), /not installed/)
})
