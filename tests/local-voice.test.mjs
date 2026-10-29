import assert from "node:assert/strict"
import { test } from "node:test"

import { registerTsResolver } from "./catalog-harness.mjs"

// Decision 13.70: the local voice creator's settings, rules and finishing.

registerTsResolver()
const v = await import("../lib/local-voice/voice.ts")

test("config: off without LOCAL_VOICE_DIR; venv and models follow the folder", () => {
  assert.equal(v.voiceConfig({}).ok, false)
  const win = v.voiceConfig({ LOCAL_VOICE_DIR: "C:\\AI\\voice" }, "win32")
  assert.ok(win.ok)
  assert.equal(win.config.python, "C:\\AI\\voice\\venv\\Scripts\\python.exe")
  assert.equal(win.config.designModel, "C:\\AI\\voice\\models\\Qwen3-TTS-12Hz-1.7B-VoiceDesign")
  assert.equal(win.config.speakModel, "C:\\AI\\voice\\models\\Qwen3-TTS-12Hz-1.7B-Base")
  const linux = v.voiceConfig({ LOCAL_VOICE_DIR: "/ai/voice", LOCAL_VOICE_PYTHON: "/usr/bin/python3" }, "linux")
  assert.equal(linux.config.python, "/usr/bin/python3")
  assert.match(linux.config.script, /scripts.voice.artifix_voice\.py$/)
})

test("text, names and languages are checked; minors are refused", () => {
  assert.equal(v.checkText("A warm voice.", 300, "voice description"), null)
  assert.match(v.checkText("", 300, "voice description"), /Write the voice description/)
  assert.match(v.checkText("x".repeat(301), 300, "voice description"), /under 300/)
  assert.ok(v.checkText("a 12 year old girl voice", 300, "voice description"))
  assert.equal(v.checkVoiceName("Maya"), null)
  assert.ok(v.checkVoiceName("<script>"))
  assert.ok(v.isLanguage("English"))
  assert.equal(v.isLanguage("Klingon"), false)
  assert.ok(v.CLIP_NAME.test("0b5b6f2e-1c2d-4e5f-8a9b-0c1d2e3f4a5b.wav"))
  assert.equal(v.CLIP_NAME.test("../secrets.wav"), false)
})

test("finishing: phone mic range, compressor, room tone, -16 LUFS; clean is loudness only", () => {
  const phone = v.finishArgs("in.wav", "out.wav", "phone", 3.2)
  const graph = phone[phone.indexOf("-filter_complex") + 1]
  assert.match(graph, /highpass=f=120,lowpass=f=9000,acompressor/)
  assert.match(graph, /amix=inputs=2:duration=first:normalize=0,loudnorm=I=-16/)
  assert.ok(phone.includes("anoisesrc=d=3.70:c=brown:r=48000:a=0.004"))
  const clean = v.finishArgs("in.wav", "out.wav", "clean", 3.2)
  assert.deepEqual(clean, ["-hide_banner", "-y", "-i", "in.wav", "-af", "loudnorm=I=-16:TP=-1.5:LRA=11", "-ar", "48000", "out.wav"])
  assert.equal(clean.includes("-filter_complex"), false)
})

test("talking video: one continuous piece up to 10 s, then fresh chunks from the photo", async () => {
  const t = await import("../lib/local-voice/talking.ts")
  assert.deepEqual([0.5, 4.8, 7.12, 10, 10.1, 12, 99].map(t.chunksFor), [1, 1, 1, 1, 3, 3, 8])
  // One piece on Wan's 4n+1 grid, never shorter than the template's 77.
  assert.deepEqual([0.5, 4.8, 7.12, 10, 12].map(t.chunkFramesFor), [77, 77, 117, 161, 77])
  const single = t.buildTalkingVideo({ image: "p.png", audio: "a.wav", prompt: "x", seconds: 7.12, seed: 7, jobId: "j" })
  assert.equal(single.start0.inputs.length, 117)
  assert.equal(single.frames0.inputs.length, 117)
  assert.equal(single.start1, undefined, "no join")
  const one = t.buildTalkingVideo({ image: "p.png", audio: "a.wav", prompt: "She talks.", seconds: 3, seed: 7, jobId: "j" })
  assert.equal(one.unet.inputs.unet_name, "wan2.2_s2v_14B_fp8_scaled.safetensors")
  assert.equal(one.model.inputs.shift, 8)
  assert.deepEqual(one.start0.inputs.ref_image, ["photo", 0])
  assert.deepEqual(one.start0.inputs.audio_encoder_output, ["features0", 0])
  assert.equal(one.sample0.inputs.steps, 20)
  assert.equal(one.sample0.inputs.cfg, 6)
  assert.deepEqual(one.video.inputs.images, ["frames0", 0])
  assert.deepEqual(one.video.inputs.audio, ["audio", 0])
  assert.equal(one.video.inputs.trim_to_audio, true)
  const three = t.buildTalkingVideo({ image: "p.png", audio: "a.wav", prompt: "x", seconds: 12, seed: 7, jobId: "j" })
  const types = Object.values(three).map((n) => n.class_type)
  assert.equal(types.filter((c) => c === "WanSoundImageToVideoExtend").length, 0)
  assert.equal(types.filter((c) => c === "WanSoundImageToVideo").length, 3)
  assert.equal(three.voice0, undefined, "the first chunk reads the whole line")
  assert.deepEqual(three.features0.inputs.audio, ["audio", 0])
  for (const i of [0, 1, 2]) {
    assert.deepEqual(three[`start${i}`].inputs.ref_image, ["photo", 0])
    if (i > 0) {
      assert.deepEqual(three[`features${i}`].inputs.audio, [`voice${i}`, 0])
      assert.equal(three[`voice${i}`].inputs.start_index, (i * 77) / 16)
      assert.equal(three[`voice${i}`].inputs.duration, 77 / 16)
    }
    assert.equal(three[`sample${i}`].inputs.seed, 7 + i)
    assert.equal(three[`frames${i}`].inputs.length, 77)
  }
  assert.deepEqual(three.joined2.inputs.image1, ["joined1", 0])
  assert.deepEqual(three.video.inputs.images, ["joined2", 0])
  // Every link points at a node in the graph.
  for (const node of Object.values(three))
    for (const value of Object.values(node.inputs))
      if (Array.isArray(value)) assert.ok(three[value[0]], `missing ${value[0]}`)
})
