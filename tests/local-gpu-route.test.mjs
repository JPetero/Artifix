import assert from "node:assert/strict"
import { cp, mkdir, mkdtemp, readdir, rm } from "node:fs/promises"
import { registerHooks } from "node:module"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { fileURLToPath } from "node:url"
import { spawnSync } from "node:child_process"
import { after, before, test } from "node:test"

import { createMockComfy, PNG_1x1 } from "../scripts/mock-comfyui/mock.mjs"
import { registerTsResolver } from "./catalog-harness.mjs"

// The /api/admin/local-gpu route end to end against the mock ComfyUI
// (decision 13.65): LoRA refusal, batches, motion prompts, animating a
// generated image, presets, the LoRA library, export and downloads. The
// signed-in admin and the rate limiter are test seams; the route, stores,
// runner and ComfyUI client are the real ones.

registerTsResolver()
const USER_STUB = `data:text/javascript,${encodeURIComponent(
  "export async function getCurrentUser() { return globalThis.__localGpuUser ?? null }"
)}`
const RATE_STUB = `data:text/javascript,${encodeURIComponent(
  "export async function consumeRateLimit() { return { allowed: true } }"
)}`
registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier === "@/lib/auth/current-user")
      return { url: USER_STUB, shortCircuit: true }
    if (specifier === "@/lib/rate-limit")
      return { url: RATE_STUB, shortCircuit: true }
    return nextResolve(specifier, context)
  },
})

const ADMIN = {
  id: "64f000000000000000000001",
  email: "a@example.com",
  role: "admin",
  isAdmin: true,
}
const SDXL_HEADER = {
  "lora_unet_input_blocks_4_1_transformer_blocks_0_attn2_to_k.lora_down.weight":
    [32, 2048],
  "lora_te2_text_model_encoder_layers_0_mlp_fc1.lora_down.weight": [32, 1280],
}
const WAN14_HEADER = {
  "diffusion_model.blocks.0.self_attn.q.lora_A.weight": [32, 5120],
}

let mock
let dir
let ff
let route
let fileRoute
let server
const saved = {}

before(async () => {
  mock = await createMockComfy({
    loras: {
      "mia_sdxl.safetensors": { tensors: SDXL_HEADER },
      "mia_wan14b.safetensors": { tensors: WAN14_HEADER },
    },
  }).listen()
  dir = await mkdtemp(join(tmpdir(), "artifix-local-route-"))
  for (const key of [
    "LOCAL_GPU_URL",
    "LOCAL_GPU_DATA_DIR",
    "LOCAL_GPU_EXPORT_DIR",
    "LOCAL_TRAIN_DIR",
    "LOCAL_TRAIN_PYTHON",
    "LOCAL_TRAIN_DATASETS",
    "LOCAL_LORA_DIR",
    "LOCAL_AI_URL",
  ])
    saved[key] = process.env[key]
  // LoRA training (13.68) against the stand-in AI Toolkit; the local AI is off.
  const toolkit = join(dir, "ai-toolkit")
  await cp(fileURLToPath(new URL("./fixtures/fake-ai-toolkit/", import.meta.url)), toolkit, { recursive: true })
  await mkdir(join(toolkit, "config"), { recursive: true })
  await cp(join(toolkit, "maya_zimage.yaml"), join(toolkit, "config", "maya_zimage.yaml"))
  process.env.LOCAL_TRAIN_DIR = toolkit
  process.env.LOCAL_TRAIN_PYTHON = "python3"
  process.env.LOCAL_TRAIN_DATASETS = join(dir, "datasets")
  process.env.LOCAL_LORA_DIR = join(dir, "loras")
  process.env.LOCAL_AI_URL = "http://127.0.0.1:9"
  process.env.LOCAL_GPU_URL = mock.url
  process.env.LOCAL_GPU_DATA_DIR = join(dir, "data")
  process.env.LOCAL_GPU_EXPORT_DIR = join(dir, "exports")
  globalThis.__localGpuUser = ADMIN
  route = await import("../app/api/admin/local-gpu/route.ts")
  fileRoute = await import("../app/api/admin/local-gpu/file/route.ts")
  server = await import("../lib/local-gpu/server.ts")
  ff = await (await import("../lib/local-gpu/ffmpeg.ts")).detectFfmpeg()
})

after(async () => {
  // Stop the in-process worker and its ComfyUI socket.
  clearInterval(globalThis.__artifixLocalGpuWorker)
  globalThis.__artifixLocalGpuWorker = undefined
  globalThis.__artifixLocalGpuSocket?.close()
  delete globalThis.__localGpuUser
  for (const [key, value] of Object.entries(saved))
    if (value === undefined) delete process.env[key]
    else process.env[key] = value
  await mock?.close()
  if (dir) await rm(dir, { recursive: true, force: true })
})

const ORIGIN = "http://localhost:3000"

async function post(fields, files = {}) {
  const form = new FormData()
  for (const [key, value] of Object.entries(fields)) form.set(key, String(value))
  for (const [key, file] of Object.entries(files)) form.set(key, file)
  const response = await route.POST(
    new Request(`${ORIGIN}/api/admin/local-gpu`, {
      method: "POST",
      headers: { origin: ORIGIN },
      body: form,
    })
  )
  return { status: response.status, body: await response.json() }
}

async function get(query = "") {
  const response = await route.GET(
    new Request(`${ORIGIN}/api/admin/local-gpu${query}`)
  )
  return response.json()
}

const runtime = () =>
  server.localGpuRuntime(
    // Same config the route builds from the environment.
    {
      url: mock.url,
      dataDir: join(dir, "data"),
      exportDir: join(dir, "exports"),
      maxInFlight: 1,
    }
  )

/** Ticks the queue here; the route's background worker skips meanwhile. */
async function tick() {
  globalThis.__artifixLocalGpuTicking = true
  try {
    await runtime().runner.tick()
  } finally {
    globalThis.__artifixLocalGpuTicking = false
  }
}

async function finish(ids, max = 40) {
  const { store } = runtime()
  for (let i = 0; i < max; i++) {
    const jobs = await Promise.all(ids.map((id) => store.get(id)))
    if (jobs.every((j) => ["done", "failed"].includes(j.status))) return jobs
    await tick()
  }
  return Promise.all(ids.map((id) => store.get(id)))
}

test("an incompatible LoRA is refused before anything is queued", async (t) => {
  if (!ff) return t.skip("ffmpeg not installed (video jobs need it)")
  const before = mock.state.prompts.size
  const refused = await post({
    action: "submit",
    workflow: "wan22-14b-t2v",
    prompt: "an adult woman walks along a beach",
    lora: "mia_sdxl.safetensors",
  })
  assert.equal(refused.status, 400)
  assert.match(refused.body.error, /SDXL LoRA and cannot apply to Wan 14B/)
  // Wan 2.2 5B is not Wan 14B either.
  const wrongSize = await post({
    action: "submit",
    workflow: "wan22-t2v",
    prompt: "an adult woman walks along a beach",
    lora: "mia_wan14b.safetensors",
  })
  assert.equal(wrongSize.status, 400)
  assert.match(wrongSize.body.error, /Wan 14B .* cannot apply to Wan 2.2 5B/)
  assert.equal(mock.state.prompts.size, before)
  assert.equal((await get()).jobs.length, 0)
})

test("text to video: motion and camera in the prompt, LoRA on both experts", async (t) => {
  if (!ff) return t.skip("ffmpeg not installed (video jobs need it)")
  const ok = await post({
    action: "submit",
    workflow: "wan22-14b-t2v",
    prompt: "an adult woman on a rooftop at dusk",
    motion: "she walks toward the camera",
    camera: "push-in",
    lora: "mia_wan14b.safetensors",
    loraStrength: "0.9",
    seed: "77",
    labelVisible: "off",
  })
  assert.equal(ok.status, 200, ok.body.error)
  const job = ok.body.job
  assert.equal(
    job.params.prompt,
    "an adult woman on a rooftop at dusk. she walks toward the camera. slow dolly in toward the subject"
  )
  assert.deepEqual(job.params.loras, [{ name: "mia_wan14b.safetensors", strength: 0.9 }])
  await new Promise((resolve) => setTimeout(resolve, 200)) // progress socket opens
  await tick()
  const sent = [...mock.state.prompts.values()].at(-1).prompt
  assert.equal(sent.lora0.inputs.lora_name, "mia_wan14b.safetensors")
  assert.equal(sent.lora0_96.inputs.lora_name, "mia_wan14b.safetensors")
  // The next poll: ComfyUI reports sampler progress, the route shows it.
  await tick()
  let live
  for (let i = 0; i < 40 && !live?.max; i++) {
    live = (await get()).jobs.find((j) => j.id === job.id)?.live
    if (!live?.max) await new Promise((resolve) => setTimeout(resolve, 25))
  }
  // One of the two experts' samplers (85 / 86).
  assert.match(live.node, /^8[56]$/)
  assert.deepEqual([live.value, live.max], [1, 2])
  assert.ok(live.nodeCount > 10)
  const [done] = await finish([job.id])
  assert.equal(done.status, "done", done.error)
  assert.match(done.outputs[0], /\.mp4$/)

  // Minor filter covers the motion field too.
  const minor = await post({
    action: "submit",
    workflow: "wan22-t2v",
    prompt: "a woman in a park",
    motion: "a teenager runs past",
  })
  assert.equal(minor.status, 400)
  assert.match(minor.body.error, /minor/)
  assert.equal(
    (await post({ action: "submit", workflow: "wan22-t2v", prompt: "x", camera: "warp" })).status,
    400
  )
})

test("smooth motion (13.69): RIFE before the 1080p upscale (13.115), the encoder at twice the rate", async (t) => {
  if (!ff) return t.skip("ffmpeg not installed (video jobs need it)")
  assert.equal((await get("?status=1")).smoother, true)
  const ok = await post({
    action: "submit",
    workflow: "wan22-t2v",
    prompt: "an adult woman walks along a beach at sunset",
    smooth: "on",
    seed: "5",
    labelVisible: "off",
  })
  assert.equal(ok.status, 200, ok.body.error)
  const job = ok.body.job
  assert.equal(job.params.smooth.ckpt_name, "rife49.pth")
  assert.equal(job.params.smooth.fast_mode, false)
  await tick()
  const sent = [...mock.state.prompts.values()].at(-1).prompt
  assert.equal(sent.smooth.class_type, "RIFE VFI")
  assert.notDeepEqual(sent.smooth.inputs.frames, ["up_blend", 0])
  assert.deepEqual(sent.up_frames.inputs.image, ["smooth", 0])
  const combine = Object.values(sent).find((n) => n.class_type === "VHS_VideoCombine")
  assert.deepEqual(combine.inputs.images, ["up_blend", 0])
  assert.equal(combine.inputs.frame_rate, 48)
  const [done] = await finish([job.id])
  assert.equal(done.status, "done", done.error)

  // Unticked: no RIFE node.
  const plain = await post({ action: "submit", workflow: "wan22-t2v", prompt: "x", seed: "6", labelVisible: "off" })
  assert.equal(plain.body.job.params.smooth, undefined)
  await tick()
  assert.equal([...mock.state.prompts.values()].at(-1).prompt.smooth, undefined)
  await finish([plain.body.job.id])
})

test("batch (13.60): prompt lines × variations in one job, own seeds, export with unique names", async () => {
  const res = await post({
    action: "batch",
    workflow: "sdxl-t2i",
    prompts: "portrait of an adult woman, red dress\nportrait of an adult woman, white dress",
    variations: "2",
    seed: "1000",
    labelVisible: "off",
  })
  assert.equal(res.status, 200, res.body.error)
  const job = res.body.job
  assert.equal(job.kind, "batch")
  assert.deepEqual(
    job.steps.map((s) => [s.seed, s.prompt]),
    [
      [1000, "portrait of an adult woman, red dress"],
      [1000 + 7919, "portrait of an adult woman, red dress"],
      [1000 + 2 * 7919, "portrait of an adult woman, white dress"],
      [1000 + 3 * 7919, "portrait of an adult woman, white dress"],
    ]
  )
  assert.equal(
    (await post({ action: "batch", workflow: "sdxl-t2i", prompts: "a\nb\nc", variations: "20" })).status,
    400,
    "more than 50 items is refused"
  )
  // Cancel and retry keep the job; then it runs to the end, one GPU job at a time.
  assert.equal((await post({ action: "cancel", id: job.id })).status, 200)
  assert.equal((await post({ action: "retry", id: job.id })).status, 200)
  const [done] = await finish([job.id])
  assert.equal(done.status, "done", done.error)
  assert.equal(done.outputs.length, 4)
  const exported = await post({ action: "export", id: job.id })
  assert.equal(exported.body.exported.length, 4)
  assert.equal(new Set(exported.body.exported).size, 4)
  assert.ok((await readdir(join(dir, "exports"))).length >= 4)
  // Export again: nothing overwritten, nothing duplicated.
  const again = await post({ action: "export", id: job.id })
  assert.equal(again.body.exported.length, 0)
  assert.equal(again.body.skipped.length, 4)
})

test("image to video from a generated image keeps its provenance", async (t) => {
  if (!ff) return t.skip("ffmpeg not installed (video jobs need it)")
  const image = await post({
    action: "submit",
    workflow: "sdxl-t2i",
    prompt: "an adult man in a library",
    labelVisible: "off",
  })
  const [done] = await finish([image.body.job.id])
  assert.equal(done.status, "done")
  const file = done.outputs[0]
  const res = await post({
    action: "submit",
    workflow: "wan22-i2v",
    prompt: "he closes the book",
    camera: "static",
    sourceJob: done.id,
    sourceFile: file,
    labelVisible: "off",
  })
  assert.equal(res.status, 200, res.body.error)
  assert.deepEqual(res.body.job.source, { job: done.id, file })
  assert.match(res.body.job.attestation.upload, new RegExp(`jobs/${done.id}/`))
  assert.ok(mock.state.uploads.has(`artifix/${done.id}-${file}`))
  const [video] = await finish([res.body.job.id])
  assert.equal(video.status, "done", video.error)

  // Only finished image outputs of this studio can be animated.
  const bad = await post({
    action: "submit",
    workflow: "wan22-i2v",
    prompt: "x",
    sourceJob: done.id,
    sourceFile: "../../etc/passwd",
  })
  assert.equal(bad.status, 400)
  const both = await post(
    { action: "submit", workflow: "wan22-i2v", prompt: "x", sourceJob: done.id, sourceFile: file, attest: "yes" },
    { image: new File([PNG_1x1], "a.png", { type: "image/png" }) }
  )
  assert.equal(both.status, 400)
})

test("downloads get unique names; inline previews keep theirs", async (t) => {
  if (!ff) return t.skip("ffmpeg not installed (video jobs need it)")
  const done = (await runtime().store.list()).find(
    (j) => j.status === "done" && j.outputs[0]?.endsWith(".mp4")
  )
  const url = (download) =>
    `${ORIGIN}/api/admin/local-gpu/file?${new URLSearchParams({
      job: done.id,
      name: done.outputs[0],
      ...(download ? { download: "1" } : {}),
    })}`
  const inline = await fileRoute.GET(new Request(url(false)))
  assert.match(inline.headers.get("content-disposition"), /^inline/)
  assert.equal(inline.headers.get("content-type"), "video/mp4")
  const attachment = await fileRoute.GET(new Request(url(true)))
  assert.equal(
    attachment.headers.get("content-disposition"),
    `attachment; filename="artifix-${done.workflow}-${done.params.seed}-${done.id.slice(0, 8)}-${done.outputs[0]}"`
  )
})

test("presets and the LoRA library through the route", async () => {
  const saved = await post({
    action: "preset-save",
    presetName: "Rooftop dusk",
    workflow: "wan22-14b-t2v",
    prompt: "an adult woman on a rooftop",
    motion: "slow turn",
    camera: "orbit-left",
    frames: "81",
  })
  assert.equal(saved.status, 200, saved.body.error)
  assert.equal((await get()).presets[0].name, "Rooftop dusk")
  assert.equal(
    (await post({ action: "preset-save", presetName: "x", prompt: "a schoolgirl" })).status,
    400
  )
  assert.equal(
    (await post({ action: "preset-delete", id: saved.body.preset.id })).status,
    200
  )

  const inspected = await post({ action: "lora-inspect" })
  assert.equal(inspected.status, 200)
  const arch = Object.fromEntries(
    inspected.body.library.map((e) => [e.name, e.detected.architecture])
  )
  assert.deepEqual(arch, {
    "mia_sdxl.safetensors": "sdxl",
    "mia_wan14b.safetensors": "wan-14b",
  })
  const updated = await post({
    action: "lora-update",
    name: "mia_wan14b.safetensors",
    triggerWords: "mia_person",
    defaultStrength: "0.85",
    override: "",
  })
  assert.equal(updated.body.entry.triggerWords, "mia_person")
  assert.equal(updated.body.entry.defaultStrength, 0.85)
  assert.equal(
    (await post({ action: "lora-update", name: "../x.safetensors" })).status,
    400
  )
  const status = await get("?status=1")
  assert.equal(status.connection.ok, true)
  assert.ok(status.loraLibrary.length >= 2)
  assert.equal(status.exportDir, join(dir, "exports"))
  assert.equal(typeof status.missing["wan22-14b-t2v"], "string")
})

test("scenes: a long video from scene lines, keyframes from the character, one file", async (t) => {
  if (!ff) return t.skip("ffmpeg not installed (video jobs need it)")
  const noRef = await post({
    action: "scenes",
    scenes: "an adult woman in a parked car at night",
    keyframeWorkflow: "qwen-edit",
    targetSeconds: "60",
  })
  assert.equal(noRef.status, 400)
  assert.match(noRef.body.error, /reference photo/)
  assert.equal(
    (await post({ action: "scenes", scenes: "x", targetSeconds: "77" })).status,
    400
  )
  assert.match(
    (await post({ action: "scenes", scenes: "a schoolgirl", targetSeconds: "60" })).body.error,
    /minor/
  )
  const sdxlOnWan = await post({
    action: "scenes",
    scenes: "x",
    targetSeconds: "60",
    videoWorkflow: "wan22-14b-i2v-lightning",
    lora: "mia_sdxl.safetensors",
  })
  assert.match(sdxlOnWan.body.error, /SDXL LoRA and cannot apply/)

  const res = await post({
    action: "scenes",
    scenes: "an adult woman in a parked car at night\nclose-up by the window",
    motion: "she turns her head slowly",
    camera: "static",
    targetSeconds: "60",
    chain: "3",
    crossfade: "0.5",
    videoWorkflow: "wan22-i2v",
    keyframeWorkflow: "z-image",
    labelVisible: "off",
    smooth: "on",
  })
  assert.equal(res.status, 200, res.body.error)
  const job = res.body.job
  assert.equal(job.kind, "scenes")
  assert.equal(job.params.smooth.multiplier, 2)
  assert.ok(res.body.plan.totalSeconds >= 60)
  const keys = job.steps.filter((s) => s.role === "keyframe")
  const clips = job.steps.filter((s) => s.role === "clip")
  assert.equal(clips.length, res.body.plan.clips)
  assert.equal(keys[0].workflow, "z-image")
  assert.equal(keys[0].overrides.model, "z_image_int8_convrot.safetensors")
  assert.equal(keys[0].overrides.steps, 25)
  assert.equal(keys[0].overrides.width, job.params.width)
  assert.match(clips[0].prompt, /she turns her head slowly\. static camera/)
  assert.doesNotMatch(keys[0].prompt, /static camera/)
  const [done] = await finish([job.id], 400)
  assert.equal(done.status, "done", done.error)
  assert.deepEqual(done.outputs, ["scenes.mp4"])
  // Smoothed clips (13.69): RIFE on the clips only, stitched at 2 × 24 fps.
  const sent = [...mock.state.prompts.values()].slice(-done.steps.length).map((p) => p.prompt)
  const kinds = sent.map((p) => Boolean(p.smooth))
  assert.ok(kinds.includes(true) && kinds.includes(false))
  const probe = spawnSync("ffprobe", ["-v", "error", "-select_streams", "v:0", "-show_entries", "stream=r_frame_rate", "-of", "csv=p=0", join(runtime().store.jobDir(job.id), "scenes.mp4")], { encoding: "utf8" })
  if (probe.status === 0) assert.equal(probe.stdout.trim(), "48/1")
})

test("default character is stored and listed", async () => {
  const saved = await post({
    action: "character-save",
    name: "Maya",
    family: "unets",
    architecture: "wan-14b",
    prompt: "maya_person, adult woman",
  })
  assert.equal(saved.status, 200, saved.body.error)
  assert.equal(saved.body.character.architecture, "wan-14b")
  assert.equal(
    (await post({ action: "character-default", id: saved.body.character.id })).status,
    200
  )
  const listed = (await get()).characters.find((c) => c.name === "Maya")
  assert.equal(listed.isDefault, true)
  assert.equal((await post({ action: "character-default", id: "nope" })).status, 404)
})

test("train a LoRA from photos through the route (13.68)", async (t) => {
  if (spawnSync("python3", ["--version"]).status !== 0) return t.skip("python3 not installed")
  const photo = () => new File([PNG_1x1], "p.png", { type: "image/png" })
  const files = (n) => Array.from({ length: n }, photo)
  const send = (fields, photos = []) => {
    const form = new FormData()
    for (const [k, v] of Object.entries(fields)) form.set(k, String(v))
    for (const p of photos) form.append("photos", p)
    return route
      .POST(new Request(`${ORIGIN}/api/admin/local-gpu`, { method: "POST", headers: { origin: ORIGIN }, body: form }))
      .then(async (r) => ({ status: r.status, body: await r.json() }))
  }
  const base = { action: "train-start", name: "lena", trigger: "lenaxr", classWord: "woman" }
  assert.match((await send(base, files(12))).body.error, /attestation/i)
  assert.equal((await send({ ...base, attest: "yes", classWord: "robot" }, files(12))).status, 400)
  assert.match((await send({ ...base, attest: "yes" }, files(3))).body.error, /10–60 photos/)
  const started = await send({ ...base, attest: "yes" }, files(12))
  assert.equal(started.status, 200, started.body.error)
  assert.equal(started.body.training.run, "lena_zimage_v1")
  let listed
  for (let i = 0; i < 200; i++) {
    listed = (await get()).trainings.find((x) => x.id === started.body.training.id)
    if (listed.status !== "running") break
    await new Promise((r) => setTimeout(r, 50))
  }
  assert.equal(listed.status, "done", listed.error)
  const installed = await send({ action: "train-install", id: listed.id, checkpoint: "lena_zimage_v1.safetensors" })
  assert.equal(installed.body.installed, "lena_zimage_v1.safetensors")
  assert.match((await send({ action: "train-log", id: listed.id })).body.log, /Done/)
  assert.equal((await send({ action: "train-retry", id: listed.id })).status, 409)
})
