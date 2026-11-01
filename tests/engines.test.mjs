import assert from "node:assert/strict"
import { test } from "node:test"

import { registerTsResolver } from "./catalog-harness.mjs"

// Decisions 13.80–13.78: style packs, the "Make the whole film" flow order,
// and the Your PC engine's mapping of Cast/film planes onto the bundled
// ComfyUI workflows.

registerTsResolver()
const styles = await import("../lib/cast/styles.ts")
const cast = await import("../lib/cast/model.ts")
const films = await import("../lib/films/model.ts")
const local = await import("../lib/engines/local-plan.ts")
const { resolvePlane } = await import("../generation/to-platform.ts")

const IMG = (n) => `https://media.example.com/u/user/outputs/${n}.png`
const ID = (n) => `1f0c7a52-2b1d-4c1e-9d55-3f1b5f0a2c${String(n).padStart(2, "0")}`
const maya = {
  id: ID(1), updatedAt: 0, kind: "character", name: "Maya", description: "", traits: {},
  images: [{ url: IMG("face"), label: "" }], looks: [],
}

test("style packs: unique ids, one sentence, anime drops photorealism", () => {
  const ids = styles.STYLE_PACKS.map((s) => s.id)
  assert.equal(new Set(ids).size, ids.length)
  assert.equal(styles.getStyle("nope"), null)
  assert.equal(styles.withStyle("A walk.", null), "A walk.")
  assert.match(styles.withStyle("A walk. Photorealistic.", styles.getStyle("neon-night")), /Photorealistic\. Style: street shot at night, lit by neon signs/)
  assert.match(styles.withStyle("She turns.", styles.getStyle("neon-night"), "video"), /^She turns\. Camera: street shot at night, 35mm lens, f\/1\.4, high-ISO texture\. Look: neon signs/)
  assert.doesNotMatch(styles.withStyle("A walk. Photorealistic.", styles.getStyle("anime")), /Photorealistic/)
  const plane = cast.shotPlane({ character: maya, look: null, location: null, products: [], scene: "At a café", style: styles.getStyle("golden-hour") }, { aspectRatio: "9:16", imageSize: "1K" })
  assert.match(plane.prompt.text, /golden-hour sunlight/)
  assert.doesNotThrow(() => resolvePlane(plane))
})

test("films keep a known style and drop an unknown one", () => {
  const base = { title: "x", aspect: "9:16", clips: [] }
  assert.equal(films.validateFilm({ ...base, styleId: "cinematic" }).value.styleId, "cinematic")
  assert.equal(films.validateFilm({ ...base, styleId: "bogus" }).value.styleId, null)
  assert.equal(films.validateFilm({ ...base, styleId: 42 }).value.styleId, null)
})

test("the film flow makes frames before videos, in film order", () => {
  const clip = (n, frame, video) => ({ ...films.emptyClip(ID(n)), scene: "s", frameUrl: frame, videoUrl: video })
  const film = { clips: [clip(1, IMG(1), "https://media.example.com/a.mp4"), clip(2, IMG(2), null), clip(3, null, null)] }
  assert.deepEqual(films.nextFlowStep(film), { index: 1, kind: "video" })
  assert.equal(films.flowStepsLeft(film), 3)
  assert.equal(films.nextFlowStep({ clips: [clip(1, IMG(1), "x")] }), null)
  assert.deepEqual(films.nextFlowStep({ clips: [clip(1, null, null)] }), { index: 0, kind: "frame" })
})

test("Your PC: images map to Z-Image or Qwen Edit, videos to Wan 2.2", () => {
  const portrait = cast.basePlane({ ...maya, images: [] }, { aspectRatio: "3:4", imageSize: "1K" })
  const fresh = local.localJobFor(portrait, { surface: "image", aspect: "3:4", quality: "fast" })
  assert.equal(fresh.workflow, "z-image")
  assert.equal(fresh.imageUrl, null)
  assert.deepEqual([fresh.width, fresh.height], [896, 1152])

  const shot = cast.shotPlane({ character: maya, look: null, location: { ...maya, id: ID(2), kind: "location", images: [{ url: IMG("roof"), label: "" }] }, products: [], scene: "Rooftop" }, { aspectRatio: "9:16", imageSize: "1K" })
  const edit = local.localJobFor(shot, { surface: "image", aspect: "9:16", quality: "best" })
  assert.equal(edit.workflow, "qwen-edit")
  assert.equal(edit.imageUrl, IMG("face"), "the identity image goes in")
  assert.equal(edit.droppedReferences, 0, "up to three references go in (13.148)")
  assert.deepEqual(edit.moreImageUrls, [IMG("roof")], "the location beside the face")

  const move = cast.movePlane({ id: "a", url: IMG("f"), kind: "image" }, "", { duration: 15 })
  const clip = local.localJobFor(move, { surface: "video", aspect: "16:9", quality: "fast" })
  assert.equal(clip.workflow, "wan22-i2v")
  assert.equal(clip.frames, 73, "fast caps at 73 frames")
  assert.deepEqual([clip.width, clip.height], [1280, 704])
  const best = local.localJobFor(move, { surface: "video", aspect: "16:9", quality: "best" })
  assert.equal(best.workflow, "wan22-14b-i2v-lightning", "best animates with Wan 14B Lightning (13.92)")
  assert.equal(best.frames, 81, "capped at 14B's 81 frames")
  assert.equal(best.fps, 16)
  assert.deepEqual([best.width, best.height], [832, 480], "480p, upscaled after (13.99)")
  assert.equal(local.localJobFor(move, { surface: "video", aspect: "9:16", quality: "fast" }).frames % 4, 1)

  // 13.99: Real-ESRGAN instead of SeedVR2, and NAG so the negative counts.
  const nodes = (wfl, type) => Object.entries(wfl).filter(([, n]) => n.class_type === type)
  const finished = local.localWorkflow({ ...best, imageUrl: null }, "a.png", 1, "j", { hd: true, upscale1080: true, nag: true })
  assert.equal(nodes(finished, "ArtifixUpscaleFrames").length, 1)
  assert.equal(nodes(finished, "SeedVR2Preprocess").length, 0, "ESRGAN wins over SeedVR2")
  const nag = nodes(finished, "NAGuidance")
  assert.equal(nag.length, 2, "one per expert")
  for (const [id] of nag) assert.ok(Object.values(finished).some((n) => n.class_type === "ModelSamplingSD3" && n.inputs.model[0] === id))
  // 13.114: two real-CFG steps without Lightning lay out the motion first.
  const ks = Object.fromEntries(nodes(finished, "KSamplerAdvanced"))
  assert.equal(ks.motion.inputs.cfg, 3.5)
  assert.deepEqual([ks.motion.inputs.start_at_step, ks.motion.inputs.end_at_step, ks.motion.inputs.steps], [0, 2, 6])
  assert.equal(finished.motion_model.inputs.model[0], finished.lightning_high.inputs.model[0], "no Lightning on the motion steps")
  const highLightning = Object.values(ks).find((n) => n.inputs.start_at_step === 2)
  assert.deepEqual(highLightning.inputs.latent_image, ["motion", 0])
  assert.equal(highLightning.inputs.end_at_step, 4)
  assert.ok(Object.values(ks).some((n) => n.inputs.start_at_step === 4 && n.inputs.steps === 6))
  const fallback = local.localWorkflow({ ...best, imageUrl: null }, "a.png", 1, "j", { hd: true })
  assert.equal(nodes(fallback, "SeedVR2Preprocess").length, 1, "SeedVR2 without our node")
  assert.equal(nodes(fallback, "NAGuidance").length, 0)
  // 13.122: the camera holds unless the prompt moves it.
  assert.match(finished["89"].inputs.text, /static frame/, "a push-in keeps the default negative")
  const still = cast.movePlane({ id: "a", url: IMG("f"), kind: "image" }, "She texts in the rain. Camera static.", { duration: 5 })
  const held = local.localJobFor(still, { surface: "video", aspect: "16:9", quality: "best" })
  const heldGraph = local.localWorkflow({ ...held, imageUrl: null }, "a.png", 1, "j", { nag: true })
  assert.match(heldGraph["89"].inputs.text, /camera pan, camera zoom/)
  assert.doesNotMatch(heldGraph["89"].inputs.text, /static frame/)
  assert.match(heldGraph["89"].inputs.text, /^cartoon, cgi/, "the default negative stays")

  // 13.140: the face pass redraws the face at 512 px and pastes it into the finished frames.
  const smooth = { core_model: "film_net_fp16.safetensors", multiplier: 2 }
  const faced = local.localWorkflow({ ...best, imageUrl: null }, "a.png", 9, "j", { upscale1080: true, nag: true, smooth, videoFace: true })
  assert.deepEqual(faced.vf_crops.inputs.image, ["87", 0], "the decoded 480p frames")
  assert.deepEqual(faced.vf_crops.inputs.start_image, ["97", 0], "the sharp start image")
  const low = Object.values(nodes(faced, "KSamplerAdvanced")).map(([, n]) => n).find((n) => n.inputs.start_at_step === 4)
  assert.deepEqual(faced.vf.inputs.model, low.inputs.model, "the low-noise expert with Lightning and NAG")
  assert.deepEqual([faced.vf.inputs.start_at_step, faced.vf.inputs.steps, faced.vf.inputs.noise_seed], [2, 4, 9])
  assert.equal(faced.vf_cond.inputs.width, 512)
  assert.equal(faced.vf_cond.inputs.length, faced["98"].inputs.length)
  assert.deepEqual(faced.vf_smooth.inputs.images, ["vf_dec", 0], "crops smoothed like the clip")
  assert.deepEqual(faced.vf_paste.inputs.image, ["up_blend", 0], "pasted after the upscale")
  assert.deepEqual(faced.vf_paste.inputs.crops, ["vf_smooth", 0])
  assert.deepEqual(faced["108"].inputs.images, ["vf_paste", 0])
  assert.equal(finished.vf_crops, undefined, "off without our nodes")
  assert.equal(local.localWorkflow({ ...clip, imageUrl: null }, "a.png", 1, "j", { videoFace: true }).vf_crops, undefined, "best video only")
})

test("Your PC refuses prompts that suggest minors", () => {
  const plane = cast.basePlane({ ...maya, images: [], description: "a 15 year old girl" }, { aspectRatio: "3:4", imageSize: "1K" })
  assert.ok("error" in local.localJobFor(plane, { surface: "image", aspect: "3:4", quality: "fast" }))
})

test("Your PC workflows build from the bundled templates, without Artifix-only nodes", () => {
  const jobs = [
    local.localJobFor(cast.basePlane({ ...maya, images: [] }, { aspectRatio: "1:1", imageSize: "1K" }), { surface: "image", aspect: "1:1", quality: "fast" }),
    local.localJobFor(cast.basePlane(maya, { aspectRatio: "1:1", imageSize: "1K" }), { surface: "image", aspect: "1:1", quality: "best" }),
    local.localJobFor(cast.movePlane({ id: "a", url: IMG("f"), kind: "image" }, "walks", { duration: 5 }), { surface: "video", aspect: "9:16", quality: "fast" }),
  ]
  for (const job of jobs) {
    const workflow = local.localWorkflow(job, job.imageUrl ? "artifix/in.png" : null, 7, "job-1")
    const text = JSON.stringify(workflow)
    assert.doesNotMatch(text, /\{\{\w+\}\}/, `${job.workflow}: every placeholder filled`)
    assert.doesNotMatch(text, /ArtifixUpscaleFrames/, `${job.workflow}: no 1080p node`)
    if (job.imageUrl) assert.match(text, /artifix\/in\.png/)
  }
  const fast = JSON.stringify(local.localWorkflow(jobs[0], null, 7, "j"))
  assert.match(fast, /"steps":12/)
})

test("engine addresses: http(s) only, no credentials or queries", () => {
  assert.equal(local.normalizeEngineUrl("127.0.0.1:8188/"), "http://127.0.0.1:8188")
  assert.equal(local.normalizeEngineUrl(" http://192.168.1.20:8188 "), "http://192.168.1.20:8188")
  assert.equal(local.normalizeEngineUrl("ftp://x"), null)
  assert.equal(local.normalizeEngineUrl("http://u:p@127.0.0.1:8188"), null)
  assert.equal(local.normalizeEngineUrl("http://127.0.0.1:8188/?a=1"), null)
  assert.equal(local.normalizeEngineUrl("javascript:alert(1)"), null)
})

test("engine diagnosis: known failures get a title and a fix (13.85)", async () => {
  const d = await import("../lib/engines/diagnose.ts")
  assert.equal(d.diagnose("torch.OutOfMemoryError: CUDA out of memory.").id, "gpu-out-of-memory")
  assert.equal(d.diagnose("RuntimeError: [enforce fail at alloc_cpu.cpp] DefaultCPUAllocator: not enough memory").id, "pc-out-of-memory")
  assert.equal(d.diagnose("OSError: [WinError 1455] The paging file is too small").id, "pc-out-of-memory")
  assert.equal(d.diagnose("The NVIDIA driver on your system is too old (found version 11040)").severity, "blocking")
  assert.equal(d.diagnose("OSError: [WinError 126] Error loading C:/x/torch/lib/c10.dll").id, "vc-runtime-missing")
  assert.equal(d.diagnose("Value not in list: unet_name: 'a.safetensors'").id, "missing-file")
  assert.equal(d.diagnose("boom"), null)
  assert.equal(d.explainEngineFailure("boom"), "boom")
  assert.match(d.explainEngineFailure("CUDA out of memory"), /GPU ran out of memory.*--lowvram.*\(CUDA out of memory\)/)
  assert.deepEqual(
    d.failedCustomNodes("0.1 seconds: C:/c/custom_nodes/Good\n0.0 seconds (IMPORT FAILED): C:/c/custom_nodes/Broken-Pack\r\n"),
    ["Broken-Pack"]
  )
})

test("GPU pre-check: blocks unusable PCs, warns on slow ones (13.85)", async () => {
  const g = await import("../lib/engines/gpu-check.ts")
  const rtx4060 = { device: "cuda:0 NVIDIA GeForce RTX 4060 : cudaMallocAsync", vramGb: 8, ramGb: 15.8 }
  const mine = g.checkGpu(rtx4060)
  assert.equal(mine.level, "warn")
  assert.match(mine.notes[0], /16 GB of RAM/)
  assert.equal(g.checkGpu({ ...rtx4060, ramGb: 64 }).level, "ok")
  assert.equal(g.checkGpu({ device: "cpu", vramGb: null, ramGb: 32 }).level, "block")
  assert.equal(g.checkGpu({ device: "cuda:0 NVIDIA GeForce GTX 1080 Ti", vramGb: 11, ramGb: 32 }).level, "block")
  assert.equal(g.checkGpu({ device: "cuda:0 NVIDIA GeForce GTX 1650", vramGb: 4, ramGb: 32 }).level, "warn")
  assert.equal(g.checkGpu({ device: "cuda:0 NVIDIA GeForce RTX 3050", vramGb: 2, ramGb: 32 }).level, "block")
  assert.match(g.checkGpu({ device: "cuda:0 NVIDIA GeForce RTX 4060 Laptop GPU", vramGb: 8, ramGb: 32 }).notes.join(" "), /Laptop/)
})

test("out-of-memory advice names a smaller size for this job (13.86)", async () => {
  const d = await import("../lib/engines/diagnose.ts")
  assert.equal(d.memoryAdvice({ width: 1280, height: 704, frames: 121, vramGb: 8 }), "This job asked for 1280×704, 121 frames on a card with 8 GB; try 848×464 and 81 frames.")
  assert.match(d.memoryAdvice({ width: 480, height: 832, frames: 33 }), /already small.*--lowvram/)
  assert.equal(d.memoryAdvice({ width: 1024, height: 1024 }), "This job asked for 1024×1024; try 624×624.")
})

test("prompt tuning: drops SD weights and tag spam, steadies Wan's camera (13.86)", async () => {
  const t = await import("../lib/engines/prompt-tune.ts")
  assert.equal(t.tunePrompt("masterpiece, best quality, a (red:1.3) fox, ((snow)), 8k", "natural-image"), "a red fox, snow")
  assert.equal(t.tunePrompt("She walks.", "wan-video"), "She walks. The camera holds steady with natural, smooth motion.")
  assert.equal(t.tunePrompt("Slow dolly in on her face", "wan-video"), "Slow dolly in on her face")
  assert.equal(t.tunePrompt("best quality", "edit"), "best quality")
  // An emotion lasts to the end (13.158), unless the prompt turns it.
  const held = "The expression stays the same until the end."
  assert.equal(t.tunePrompt("Handheld, she looks up and smiles", "wan-video"), `Handheld, she looks up and smiles. ${held}`)
  assert.equal(t.tunePrompt("Handheld, a worried man paces", "wan-video"), `Handheld, a worried man paces. ${held}`)
  assert.equal(t.tunePrompt("Handheld, she smiles, her smile widening", "wan-video"), `Handheld, she smiles, her smile widening. ${held}`, "one feeling, said twice")
  assert.equal(t.tunePrompt("Handheld, she cries and then laughs", "wan-video"), "Handheld, she cries and then laughs", "two feelings: a shift")
  assert.equal(t.tunePrompt("Handheld, his calm face turns angry", "wan-video"), "Handheld, his calm face turns angry")
  assert.equal(t.tunePrompt("Handheld, she turns and walks away smiling", "wan-video"), `Handheld, she turns and walks away smiling. ${held}`, "a body turning is not a feeling changing")
  assert.equal(t.tunePrompt("Handheld, a dog runs", "wan-video"), "Handheld, a dog runs", "no feeling, nothing added")
  assert.equal(t.tunePrompt("Handheld, he laughs, then frowns", "wan-video"), "Handheld, he laughs, then frowns")
  assert.equal(t.tunePrompt("Handheld, she smiles until the end", "wan-video"), "Handheld, she smiles until the end")
  assert.equal(t.tunePrompt("A smiling woman", "natural-image"), "A smiling woman", "pictures are left alone")
  // 13.122: camera moves go in the negative unless the prompt asks for one.
  const base = "cartoon, static frame, blurry"
  assert.equal(t.wanNegative("She texts. Camera static, tilted dutch angle.", base), "cartoon, blurry, camera movement, camera pan, camera zoom, camera shake, handheld camera, drifting camera, tracking shot")
  assert.equal(t.wanNegative("Slow dolly in on her face", base), base)
  assert.equal(t.wanNegative("The camera follows the dog", base), base)
  assert.equal(t.wanNegative("Drone shot over the coast", base), base)
  assert.equal(t.wanNegative("The camera tracks backwards in front of them", base), base)
})

test("photo prompt enhancer, best-of picking and text routing (13.91)", async () => {
  const t = await import("../lib/engines/prompt-tune.ts")
  const out = t.enhancePhotoPrompt("A chef plating a dessert in a restaurant kitchen")
  assert.ok(out.startsWith("A chef plating a dessert in a restaurant kitchen."))
  assert.match(out, /skin/)
  assert.match(out, /background is in focus/)
  assert.match(out, /true-to-life colors/)
  // Asked-for blur and close-ups are respected.
  assert.doesNotMatch(t.enhancePhotoPrompt("A fox, bokeh background"), /background is in focus/)
  assert.match(t.enhancePhotoPrompt("Close-up portrait of a man"), /tack-sharp/)

  const pick = await import("../lib/engines/pick-best.ts")
  const flat = new Uint8ClampedArray(16 * 16 * 4).fill(128)
  const sharp = flat.map((v, i) => ((Math.floor(i / 4) % 2) ? 200 : 60))
  assert.ok(pick.imageScore(sharp, 16, 16) > pick.imageScore(flat, 16, 16))
  assert.equal(pick.bestIndex([0.1, 0.5, 0.3]), 1)

  const local = await import("../lib/engines/local-plan.ts")
  assert.ok(local.WANTS_TEXT.test('A bakery with a sign that says "Pão Quente"'))
  assert.ok(!local.WANTS_TEXT.test("A golden retriever in tall grass"))
  const job = { workflow: "z-image", output: "image", prompt: "x", imageUrl: null, width: 896, height: 1152, frames: 1, fps: 24, quality: "best", droppedReferences: 0 }
  const batch = local.localWorkflow(job, null, 1, "j", { candidates: 4 })
  assert.equal(Object.values(batch).find((n) => n.inputs.batch_size !== undefined).inputs.batch_size, 4)
  assert.equal(batch.dt, undefined)
  const finish = local.finishWorkflow(job, "artifix/best.png", 1, "j")
  assert.deepEqual(finish.dt_up.inputs.input, ["finish_in", 0])
  assert.equal(finish.dt.inputs.denoise, 0.3)
  assert.deepEqual(Object.values(finish).find((n) => n.class_type === "SaveImage").inputs.images, ["hd_post", 0])
  assert.ok(local.picksBest(job))
  assert.ok(!local.picksBest({ ...job, workflow: "qwen-image" }))
})

test("face repair (13.91): our own nodes between the render and the detail pass", async () => {
  const local = await import("../lib/engines/local-plan.ts")
  const job = { workflow: "z-image", output: "image", prompt: "x", imageUrl: null, width: 896, height: 1152, frames: 1, fps: 24, quality: "best", droppedReferences: 0 }
  const g = local.finishWorkflow(job, "artifix/best.png", 1, "j", true)
  assert.deepEqual(g.ff_crops.inputs.image, ["finish_in", 0])
  assert.deepEqual(g.ff_paste.inputs.image, ["finish_in", 0])
  assert.deepEqual(g.dt_up.inputs.input, ["ff_paste", 0])
  assert.equal(g.ff.inputs.denoise, 0.35)
  assert.equal(local.finishWorkflow(job, "a.png", 1, "j").ff_crops, undefined)
  assert.equal(local.localWorkflow({ ...job, quality: "fast" }, null, 1, "j", { hd: true, faceFix: true }).ff_crops, undefined)
})

test("hand repair (13.92): the Impact Pack detailer after face repair, before the detail pass", async () => {
  const local = await import("../lib/engines/local-plan.ts")
  const job = { workflow: "z-image", output: "image", prompt: "x", imageUrl: null, width: 896, height: 1152, frames: 1, fps: 24, quality: "best", droppedReferences: 0 }
  const g = local.localWorkflow(job, null, 1, "j", { hd: true, faceFix: true, handFix: true })
  assert.deepEqual(g.hf.inputs.image, ["ff_paste", 0])
  assert.deepEqual(g.dt_up.inputs.input, ["hf", 0])
  assert.equal(g.hf_detector.inputs.model_name, "bbox/hand_yolov8s.pt")
  assert.equal(g.hf.inputs.denoise, 0.4)
  assert.equal(local.localWorkflow(job, null, 1, "j", { hd: true }).hf, undefined)
  assert.equal(local.localWorkflow({ ...job, quality: "fast" }, null, 1, "j", { hd: true, handFix: true }).hf, undefined)
  assert.equal(local.localWorkflow({ ...job, workflow: "qwen-image" }, null, 1, "j", { hd: true, handFix: true }).hf, undefined)
})

test("MiniMax H3 on Your PC (13.141): with sound, from a frame or from words", () => {
  const withFrame = cast.movePlane({ id: "a", url: IMG("f"), kind: "image" }, "She waves", { duration: 5 })
  const i2v = local.localJobFor(withFrame, { surface: "video", aspect: "16:9", quality: "best", videoModel: "h3" })
  assert.equal(i2v.workflow, "minimax-h3-i2v")
  assert.deepEqual([i2v.width, i2v.height, i2v.frames, i2v.fps], [832, 480, 124, 24])
  const words = { ...withFrame, media: { ...withFrame.media, start: [] } }
  const t2v = local.localJobFor(words, { surface: "video", aspect: "9:16", quality: "fast", videoModel: "h3" })
  assert.equal(t2v.workflow, "minimax-h3-t2v", "no start frame needed")
  assert.deepEqual([t2v.width, t2v.height, t2v.frames], [352, 640, 73])
  assert.ok("error" in local.localJobFor(words, { surface: "video", aspect: "9:16", quality: "fast" }), "Wan still needs a frame")
  const graph = local.localWorkflow({ ...t2v, imageUrl: null }, null, 3, "j")
  const latent = Object.values(graph).find((n) => n.inputs.width === 352)
  assert.ok(latent, "the H3 graph takes the low size")
})

test("Max quality (13.143): best video at 576p, the rest as best", () => {
  const move = cast.movePlane({ id: "a", url: IMG("f"), kind: "image" }, "He walks", { duration: 5 })
  const max = local.localJobFor(move, { surface: "video", aspect: "16:9", quality: "max" })
  assert.equal(max.workflow, "wan22-14b-i2v-lightning")
  assert.deepEqual([max.width, max.height, max.frames], [1024, 576, 81])
  assert.equal(max.quality, "best", "every best pass still runs")
  assert.deepEqual(local.localJobFor(move, { surface: "video", aspect: "9:16", quality: "max" }).width, 576)
})

test("Auto video model (13.144): H3 from words, Wan from a picture", () => {
  const withFrame = cast.movePlane({ id: "a", url: IMG("f"), kind: "image" }, "She waves", { duration: 5 })
  const words = { ...withFrame, media: { ...withFrame.media, start: [] } }
  assert.equal(local.localJobFor(withFrame, { surface: "video", aspect: "16:9", quality: "best", videoModel: "auto" }).workflow, "minimax-h3-i2v", "pictures to H3 while testing (13.160)")
  assert.equal(local.localJobFor(withFrame, { surface: "video", aspect: "16:9", quality: "best", videoModel: "wan" }).workflow, "wan22-14b-i2v-lightning")
  assert.equal(local.localJobFor(words, { surface: "video", aspect: "16:9", quality: "best", videoModel: "auto" }).workflow, "minimax-h3-t2v")
})

test("Max with H3 (13.143): 1024×576, the rest as best", () => {
  const words = { prompt: { text: "A chef tastes a sauce" }, media: { start: [] }, settings: { duration: 5 } }
  const job = local.localJobFor(words, { surface: "video", aspect: "16:9", quality: "max", videoModel: "auto" })
  assert.equal(job.workflow, "minimax-h3-t2v")
  assert.deepEqual([job.width, job.height, job.frames, job.quality], [1024, 576, 124, "best"])
})

test("engine power (13.155): Auto follows the card, each step a bigger native size", () => {
  assert.equal(local.powerForVram(8), "standard")
  assert.equal(local.powerForVram(null), "standard")
  assert.equal(local.powerForVram(11.9), "high", "a 12 GB card reports about 11.9")
  assert.equal(local.powerForVram(16), "high")
  assert.equal(local.powerForVram(31.8), "ultra", "a 5090")
  assert.equal(local.resolvePower("auto", 23.9), "ultra")
  assert.equal(local.resolvePower("high", 8), "high", "a manual pick wins")
  const move = cast.movePlane({ id: "a", url: IMG("f"), kind: "image" }, "He walks", { duration: 5 })
  const size = (opts) => {
    const job = local.localJobFor(move, { surface: "video", aspect: "16:9", ...opts })
    return [job.width, job.height]
  }
  assert.deepEqual(size({ quality: "best" }), [832, 480], "Standard is unchanged")
  assert.deepEqual(size({ quality: "best", power: "standard" }), [832, 480])
  assert.deepEqual(size({ quality: "best", power: "high" }), [1024, 576])
  assert.deepEqual(size({ quality: "max", power: "high" }), [1280, 720])
  assert.deepEqual(size({ quality: "best", power: "ultra" }), [1280, 720])
  assert.deepEqual(size({ quality: "max", power: "ultra" }), [1280, 720], "720p is Wan's top")
  const words = { prompt: { text: "A fox in snow" }, media: { start: [] }, settings: { duration: 5 } }
  const h3 = (opts) => {
    const job = local.localJobFor(words, { surface: "video", aspect: "16:9", videoModel: "auto", ...opts })
    return [job.width, job.height, job.frames]
  }
  assert.deepEqual(h3({ quality: "fast" }), [640, 352, 73])
  assert.deepEqual(h3({ quality: "fast", power: "high" }), [832, 480, 124], "a bigger card gets the full 5 s")
  assert.deepEqual(h3({ quality: "max", power: "high" }), [1280, 704, 124])
  assert.deepEqual(h3({ quality: "best", power: "ultra" }), [1280, 704, 124])
})

test("H3 realism (13.159): LoRAtech's realism LoRAs at 10 steps, no turbo, H3 only", () => {
  const words = { prompt: { text: "A fox in snow" }, media: { start: [] }, settings: { duration: 5 } }
  const job = local.localJobFor(words, { surface: "video", aspect: "16:9", quality: "best", videoModel: "auto" })
  const g = local.localWorkflow(job, null, 1, "j", { h3Realism: true })
  const unet = Object.keys(g).find((id) => g[id].class_type === "UNETLoader")
  assert.deepEqual(g.h3_real0.inputs.model, [unet, 0])
  assert.deepEqual([g.h3_real0, g.h3_real1, g.h3_real2].map((n) => n.inputs.strength_model), [0.75, 0.75, 1])
  assert.equal(g.h3_attention.inputs.attention, "comfy kitchen attention")
  assert.ok(!Object.values(g).some((n) => /turbo/.test(String(n.inputs.lora_name)) || n.class_type === "MiniMaxH3SigmaShift"), "no turbo: it turned the sound to hiss")
  const sched = Object.values(g).find((n) => n.class_type === "BasicScheduler")
  assert.equal(sched.inputs.steps, 10)
  assert.deepEqual(sched.inputs.model, ["h3_attention", 0], "the sampler takes the patched model")
  assert.equal(Object.values(g).filter((n) => Array.isArray(n.inputs.model) && n.inputs.model[0] === unet).length, 1, "only the first LoRA reads the raw model")
  assert.equal(local.localWorkflow(job, null, 1, "j").h3_real0, undefined, "off unless installed")
  const frame = cast.movePlane({ id: "a", url: IMG("f"), kind: "image" }, "She laughs", { duration: 5 })
  const i2v = local.localJobFor(frame, { surface: "video", aspect: "16:9", quality: "best", videoModel: "h3" })
  assert.ok(local.localWorkflow(i2v, "f.png", 1, "j", { h3Realism: true }).h3_real0, "from a picture too")
  const move = cast.movePlane({ id: "a", url: IMG("f"), kind: "image" }, "He walks", { duration: 5 })
  const wan = local.localJobFor(move, { surface: "video", aspect: "16:9", quality: "best" })
  assert.equal(local.localWorkflow(wan, "f.png", 1, "j", { h3Realism: true }).h3_real0, undefined, "Wan is untouched")
})

test("H3 hiss filter (13.161): decoded sound through our node at 7 dB", () => {
  const words = { prompt: { text: "Rain on a street" }, media: { start: [] }, settings: { duration: 5 } }
  const job = local.localJobFor(words, { surface: "video", aspect: "16:9", quality: "best", videoModel: "auto" })
  const g = local.localWorkflow(job, null, 1, "j", { cleanAudio: true })
  const decode = Object.keys(g).find((id) => g[id].class_type === "VAEDecodeAudio")
  assert.deepEqual(g.clean_audio.inputs, { audio: [decode, 0], reduction: 7 })
  const save = Object.values(g).find((n) => n.class_type === "VHS_VideoCombine")
  assert.deepEqual(save.inputs.audio, ["clean_audio", 0])
  assert.equal(local.localWorkflow(job, null, 1, "j").clean_audio, undefined, "off unless installed")
})

test("upscale blend in our node (13.145): no ImageBlend over the whole clip", () => {
  const words = { prompt: { text: "A fox in snow" }, media: { start: [] }, settings: { duration: 5 } }
  const job = local.localJobFor(words, { surface: "video", aspect: "16:9", quality: "best", videoModel: "auto" })
  const g = local.localWorkflow(job, null, 1, "j", { upscale1080: true, upscaleInNode: true })
  assert.equal(g.up_blend, undefined)
  assert.equal(g.up_frames.inputs.strength, 0.3)
  const combine = Object.values(g).find((n) => n.class_type === "VHS_VideoCombine")
  assert.deepEqual(combine.inputs.images, ["up_frames", 0])
  const old = local.localWorkflow(job, null, 1, "j", { upscale1080: true })
  assert.equal(old.up_blend.inputs.blend_factor, 0.7, "older nodes keep ImageBlend")
})

test("Qwen Edit in 4 steps with the Lightning LoRA (13.147)", () => {
  const shot = cast.shotPlane({ character: { ...maya }, look: null, location: null, products: [], scene: "At a café" }, { aspectRatio: "3:4", imageSize: "1K" })
  const job = local.localJobFor(shot, { surface: "image", aspect: "3:4", quality: "fast" })
  assert.equal(job.workflow, "qwen-edit")
  const g = local.localWorkflow(job, "ref.png", 1, "j", { editLightning: true })
  assert.equal(g.edit_lightning.inputs.lora_name, "Qwen-Image-Edit-2511-Lightning-4steps-V1.0-bf16.safetensors")
  const unet = Object.keys(g).find((k) => g[k].class_type === "UNETLoader")
  assert.deepEqual(g.edit_lightning.inputs.model, [unet, 0])
  const samplers = Object.values(g).filter((n) => n.inputs.steps !== undefined && n.inputs.cfg !== undefined)
  assert.ok(samplers.length && samplers.every((n) => n.inputs.steps === 4 && n.inputs.cfg === 1))
  assert.ok(!Object.entries(g).some(([k, n]) => k !== "edit_lightning" && Object.values(n.inputs).some((v) => Array.isArray(v) && v[0] === unet)), "everything reads the LoRA")
  assert.equal(local.localWorkflow(job, "ref.png", 1, "j").edit_lightning, undefined, "off without the LoRA")
})

test("references for Qwen Edit (13.148): one per member, face first", () => {
  const ref = (owner, n) => ({ id: `${owner}:${n}:u${n}`, url: `${owner}-${n}` })
  const picked = local.pickReferences([ref("char", 0), ref("char", 1), ref("outfit", 0), ref("place", 0), ref("product", 0)], 3)
  assert.deepEqual(picked.map((r) => r.url), ["char-0", "outfit-0", "place-0"], "never the same face twice")
  assert.deepEqual(local.pickReferences([ref("char", 0), ref("char", 1)], 3).map((r) => r.url), ["char-0"])
  const g = local.localWorkflow({ workflow: "qwen-edit", output: "image", prompt: "x", imageUrl: null, width: 896, height: 1152, frames: 1, fps: 24, quality: "fast", droppedReferences: 0 }, "a.png", 1, "j", { moreImages: ["b.png", "c.png"] })
  assert.equal(g.ref2.inputs.image, "b.png")
  assert.equal(g.ref3.inputs.image, "c.png")
  for (const n of Object.values(g).filter((n) => n.class_type === "TextEncodeQwenImageEditPlus"))
    assert.deepEqual([n.inputs.image2, n.inputs.image3], [["ref2_scaled", 0], ["ref3_scaled", 0]])
})

test("photo pass on best reference pictures (13.152): Z-Image redraw, the edit's faces pasted back", () => {
  const job = { workflow: "qwen-edit", output: "image", prompt: "A woman in a garden", imageUrl: null, width: 896, height: 1152, frames: 1, fps: 24, quality: "best", droppedReferences: 0 }
  const g = local.localWorkflow(job, "a.png", 5, "j", { editLightning: true, photoPass: true })
  const save = Object.values(g).find((n) => n.class_type === "SaveImage")
  assert.deepEqual(save.inputs.images, ["pp_paste", 0])
  const edited = g.pp_faces.inputs.image
  assert.deepEqual(g.pp_encode.inputs.pixels, edited, "the redraw starts from the edit")
  const zs = Object.entries(g).find(([k, n]) => k.startsWith("pp_") && n.class_type === "KSampler")[1]
  assert.equal(zs.inputs.denoise, 0.5)
  assert.deepEqual(zs.inputs.latent_image, ["pp_encode", 0])
  assert.ok(Object.values(g).some((n) => n.class_type === "UNETLoader" && /krea2/.test(n.inputs.unet_name)))
  assert.equal(local.localWorkflow({ ...job, quality: "fast" }, "a.png", 5, "j", { photoPass: true }).pp_paste, undefined, "best only")
})

test("hand repair after the photo pass (13.153)", () => {
  const job = { workflow: "qwen-edit", output: "image", prompt: "A woman at a café", imageUrl: null, width: 896, height: 1152, frames: 1, fps: 24, quality: "best", droppedReferences: 0 }
  const g = local.localWorkflow(job, "a.png", 5, "j", { photoPass: true, photoDetail: true })
  assert.equal(g.pd_face, undefined, "faces stay as pasted")
  assert.equal(g.pd_hand.inputs.denoise, 0.45)
  assert.deepEqual(g.pd_hand.inputs.image, ["pp_paste", 0])
  assert.deepEqual(Object.values(g).find((n) => n.class_type === "SaveImage").inputs.images, ["pd_hand", 0])
  assert.equal(local.localWorkflow(job, "a.png", 5, "j", { photoPass: true }).pd_hand, undefined, "off without the Impact Pack")
})

test("prompt tidy keeps the space after a full stop (13.162)", async () => {
  const t = await import("../lib/engines/prompt-tune.ts")
  assert.equal(t.tunePrompt("She waves. He laughs.", "natural-image"), "She waves. He laughs.")
  assert.equal(t.tunePrompt("best quality, A fox. , snow", "natural-image"), "A fox. snow")
})
