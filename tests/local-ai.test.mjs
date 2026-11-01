import assert from "node:assert/strict"
import { test } from "node:test"

import { registerTsResolver } from "./catalog-harness.mjs"

registerTsResolver()

const ai = await import("../lib/local-ai/assistant.ts")
const wf = await import("../lib/local-gpu/workflows.ts")

test("assistant config defaults to local Ollama and Qwen3-VL 8B (13.55)", () => {
  assert.deepEqual(ai.localAiConfig({}), {
    url: "http://127.0.0.1:11434",
    model: "qwen3-vl:8b",
  })
  assert.deepEqual(
    ai.localAiConfig({
      LOCAL_AI_URL: "http://pc:11434/",
      LOCAL_AI_MODEL: "gemma3:12b",
    }),
    {
      url: "http://pc:11434",
      model: "gemma3:12b",
    }
  )
})

test("system prompt teaches the pipeline, the rules and keeps the character's identity", () => {
  const base = ai.buildSystemPrompt()
  for (const phrase of [
    "Z-Image",
    "Qwen Image Edit",
    "Wan 2.2 14B",
    "Keep the same person from image 1",
    "21 or older",
    "No sexually explicit",
  ])
    assert.ok(base.includes(phrase), phrase)
  const withCharacter = ai.buildSystemPrompt({
    name: "Lena",
    prompt: "24-year-old woman, long straight black hair, dark brown eyes",
    negative: "tattoos",
  })
  assert.match(withCharacter, /"Lena"/)
  assert.match(withCharacter, /long straight black hair/)
  assert.match(withCharacter, /Things to avoid for this character: tattoos/)
})

test("prompt blocks are pulled out of a reply", () => {
  const reply =
    "Here you go:\n```photo\nLena, car selfie\n```\n```video\nShe smiles\n```\n```json\n{}\n```\nTip: keep the seed."
  assert.deepEqual(ai.extractPrompts(reply), [
    { kind: "photo", text: "Lena, car selfie" },
    { kind: "video", text: "She smiles" },
  ])
})

test("askAssistant calls Ollama locally, without thinking, and frees VRAM soon", async () => {
  let sent
  const fake = async (url, init) => {
    sent = { url, body: JSON.parse(init.body) }
    return new Response(
      JSON.stringify({
        message: {
          content: "```edit\nKeep the same person from image 1: beach\n```",
        },
      }),
      { status: 200 }
    )
  }
  const out = await ai.askAssistant(
    {
      messages: [
        { role: "user", content: "beach photo", images: ["aGVsbG8="] },
      ],
      character: { name: "Lena", prompt: "black hair" },
    },
    { url: "http://127.0.0.1:11434", model: "qwen3-vl:8b" },
    fake
  )
  assert.equal(sent.url, "http://127.0.0.1:11434/api/chat")
  assert.equal(sent.body.think, false)
  assert.equal(sent.body.stream, false)
  assert.equal(sent.body.keep_alive, "2m")
  assert.equal(sent.body.messages[0].role, "system")
  assert.match(sent.body.messages[0].content, /black hair/)
  assert.deepEqual(sent.body.messages[1].images, ["aGVsbG8="])
  assert.deepEqual(out.prompts, [
    { kind: "edit", text: "Keep the same person from image 1: beach" },
  ])
})

test("askAssistant explains a missing model and a stopped Ollama", async () => {
  const missing = async () =>
    new Response(
      JSON.stringify({
        error: 'model "qwen3-vl:8b" not found, try pulling it first',
      }),
      { status: 404 }
    )
  await assert.rejects(
    ai.askAssistant(
      { messages: [{ role: "user", content: "hi" }] },
      undefined,
      missing
    ),
    /ollama pull qwen3-vl:8b/
  )
  const down = async () => {
    throw new TypeError("fetch failed")
  }
  await assert.rejects(
    ai.askAssistant(
      { messages: [{ role: "user", content: "hi" }] },
      undefined,
      down
    ),
    /Start Ollama/
  )
  const status = await ai.assistantStatus(undefined, down)
  assert.equal(status.running, false)
  const listed = async () =>
    new Response(JSON.stringify({ models: [{ name: "qwen3-vl:8b" }] }))
  assert.equal((await ai.assistantStatus(undefined, listed)).installed, true)
})

test("AI OFM workflows follow the official templates (13.54)", () => {
  const z = wf.resolveParams("z-image", { prompt: "x" })
  assert.deepEqual(
    [z.width, z.height, z.steps, z.cfg, z.sampler, z.refine],
    [896, 1152, 25, 4, "res_multistep", true]
  )
  const zg = wf.buildWorkflow("z-image", z, "j")
  assert.equal(
    Object.values(zg).find((n) => n.class_type === "CLIPLoader").inputs.type,
    "lumina2"
  )
  assert.ok(
    Object.values(zg).some((n) => n.class_type === "LatentUpscaleBy"),
    "hires pass"
  )

  const q = wf.resolveParams("qwen-edit", {
    prompt: "same woman at the beach",
    image: "hero.png",
  })
  assert.deepEqual(
    [q.steps, q.cfg, q.sampler, q.refine],
    [40, 4, "euler", false]
  )
  const qg = wf.buildWorkflow("qwen-edit", q, "j")
  assert.equal(qg["41"].inputs.image, "hero.png")
  assert.equal(qg["151"].inputs.prompt, "same woman at the beach")

  const w = wf.resolveParams("wan22-14b-i2v", {
    prompt: "she smiles",
    image: "photo.png",
  })
  assert.deepEqual(
    [w.width, w.height, w.frames, w.fps, w.steps, w.cfg],
    [720, 1280, 81, 16, 40, 3.5]
  )
  const wg = wf.buildWorkflow("wan22-14b-i2v", w, "j")
  assert.equal(wg["86"].inputs.end_at_step, 20)
  assert.equal(wg["85"].inputs.start_at_step, 20)
  assert.equal(
    wg["95"].inputs.unet_name,
    "wan2.2_i2v_high_noise_14B_fp8_scaled.safetensors"
  )
  assert.equal(
    wg["96"].inputs.unet_name,
    "wan2.2_i2v_low_noise_14B_fp8_scaled.safetensors"
  )
  assert.deepEqual(
    Object.values(wg).find((n) => n.class_type === "VHS_VideoCombine").inputs
      .images,
    ["up_blend", 0]
  )
  assert.equal(wf.missingFiles("wan22-14b-i2v", {}).missing.length, 4)
  assert.equal(wf.missingFiles("z-image", {}).missing.length, 3)
})

test("Wan 2.2 14B Lightning: 4 steps, CFG 1, a speed LoRA on each expert (13.59)", () => {
  const p = wf.resolveParams("wan22-14b-i2v-lightning", {
    prompt: "she smiles",
    image: "maya.png",
  })
  assert.deepEqual([p.steps, p.cfg], [4, 1])
  const g = wf.buildWorkflow("wan22-14b-i2v-lightning", p, "j")
  assert.deepEqual(g["104"].inputs.model, ["lightning_high", 0])
  assert.deepEqual(g["103"].inputs.model, ["lightning_low", 0])
  assert.deepEqual(g.lightning_high.inputs.model, ["95", 0])
  assert.equal(
    g.lightning_low.inputs.lora_name,
    "wan2.2_i2v_lightx2v_4steps_lora_v1_low_noise.safetensors"
  )
  assert.equal(g["86"].inputs.end_at_step, 2)
  assert.equal(g["85"].inputs.start_at_step, 2)
  assert.equal(wf.missingFiles("wan22-14b-i2v-lightning", {}).missing.length, 6)
  // The full-quality workflow keeps no speed LoRA.
  assert.equal(
    wf.buildWorkflow(
      "wan22-14b-i2v",
      wf.resolveParams("wan22-14b-i2v", { prompt: "x", image: "m.png" }),
      "j"
    ).lightning_high,
    undefined
  )
})

test("assistant knows batches and Lightning, and returns a batch block", () => {
  const prompt = ai.buildSystemPrompt()
  assert.match(prompt, /Batch production/)
  assert.match(prompt, /Lightning 4-step/)
  assert.match(prompt, /labelled batch/)
  assert.deepEqual(
    ai.extractPrompts(
      "```batch\nmayaxr woman at a cafe\nmayaxr woman at the gym\n```"
    ),
    [{ kind: "batch", text: "mayaxr woman at a cafe\nmayaxr woman at the gym" }]
  )
})

test("clip headlines: short teasers, never a line of dialogue (13.62)", async () => {
  const hl = await import("../lib/clipper/headline.ts")
  const said = "You guys eat this shit? Oh, maybe the new guy might like it, huh?"
  assert.equal(hl.cleanHeadline('"Soldier Rates Korean Store Snacks 🍩."', said), "Soldier Rates Korean Store Snacks")
  assert.equal(hl.cleanHeadline("Headline: The New Guy Taste Test\nmore text", said), "The New Guy Taste Test")
  assert.equal(hl.cleanHeadline("You guys eat this", said), null, "copies the dialogue")
  assert.equal(hl.cleanHeadline("Wow", said), null)
  assert.equal(hl.cleanHeadline("one two three four five six seven eight nine", said), null)
  const calls = []
  const fake = async (url, init) => {
    calls.push({ url, body: JSON.parse(init.body) })
    return new Response(JSON.stringify({ message: { content: "Snack Run Goes Wrong" } }))
  }
  assert.equal(await hl.writeHeadline(said, { url: "http://ai", model: "m" }, fake), "Snack Run Goes Wrong")
  assert.equal(calls[0].url, "http://ai/api/chat")
  assert.equal(calls[0].body.keep_alive, "30s")
  const down = async () => { throw new Error("ECONNREFUSED") }
  assert.equal(await hl.writeHeadline(said, { url: "http://ai", model: "m" }, down), null)
})

test("shot director (13.162): beats in, one H3 prompt per 10 s segment", async () => {
  const sp = await import("../lib/local-ai/shot-planner.ts")
  assert.equal(sp.segmentCount(30), 3)
  assert.equal(sp.segmentCount(60), 6)
  assert.equal(sp.segmentCount(4), 1)
  assert.equal(sp.segmentCount(9999), sp.MAX_SEGMENTS)
  assert.ok(sp.hardAction("She walks barefoot on the sand"))
  assert.ok(sp.hardAction("he takes off his jacket"))
  assert.ok(!sp.hardAction("She sits on the bench and smiles"))
  assert.equal(sp.parseBeats("not json", 2), null)
  assert.equal(sp.parseBeats('{"shots":[{"opening":"a","action":"b"}]}', 2), null, "too few shots")
  const beat = { opening: "medium shot, she stands at the boardwalk railing", action: "she turns and walks slowly toward the camera, smiling", ending: "walking", camera: "handheld, moving back with her", sound: "waves and gulls" }
  const prompt = sp.composeShot(beat, { character: "A young woman with shoulder-length brown hair and a denim jacket", style: "photoreal, sunny afternoon" })
  assert.match(prompt, /^Facial Realism\. Photoreal, sunny afternoon\. A young woman with shoulder-length brown hair and a denim jacket\. Medium shot/)
  assert.match(prompt, /The expression stays the same until the end\. Sound: Waves and gulls\.$/)
  const reply = JSON.stringify({ shots: [beat, { ...beat, action: "she walks barefoot on the sand" }] })
  let calls = 0
  const fake = async () => { calls++; return new Response(JSON.stringify({ message: { content: calls < 2 ? reply : JSON.stringify({ shots: [beat, beat] }) } })) }
  const shots = await sp.planShots({ idea: "A walk", seconds: 20, character: "A woman" }, { url: "http://x", model: "m" }, fake)
  assert.equal(calls, 2, "a beat H3 cannot draw is planned again")
  assert.equal(shots.length, 2)
  assert.equal(shots[0].frames, 243)
})
