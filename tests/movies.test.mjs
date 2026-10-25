import assert from "node:assert/strict"
import fs, { mkdtemp, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import path from "node:path"
import { registerHooks } from "node:module"
import { test } from "node:test"

import { registerTsResolver } from "./catalog-harness.mjs"

// The lean admin movie creator (decision 13.43): plan validation and the
// heuristic fallback, the cost preview, last-frame continuation planning
// from the catalog roles, the ffmpeg join/mix argument snapshots, the
// production refusal and admin-only access through the real guard.

registerTsResolver()
const USER_STUB = `data:text/javascript,${encodeURIComponent(
  "export async function getCurrentUser() { return globalThis.__movieUser ?? null }"
)}`
registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier === "@/lib/auth/current-user")
      return { url: USER_STUB, shortCircuit: true }
    return nextResolve(specifier, context)
  },
})

const plan = await import("../lib/movies/plan.ts")
const models = await import("../lib/movies/models.ts")
const cost = await import("../lib/movies/cost.ts")
const assemble = await import("../lib/movies/assemble.ts")
const config = await import("../lib/movies/config.ts")
const access = await import("../lib/movies/access.ts")
const localAudio = await import("../lib/movies/local-audio.ts")
const { MODELS, getModel } = await import("../generation/catalog/index.ts")
const { priceFor } = await import("../lib/billing/price.ts")
const { resolvePlane } = await import("../generation/to-platform.ts")

const ADMIN = { id: "64f000000000000000000001", role: "admin", isAdmin: true }
const SUPPORT = { id: "64f000000000000000000002", role: "support", isAdmin: false }
const RANGE = { min: 4, max: 30, step: 1 }

test("plan: LLM JSON is validated, durations snapped into the model's range", () => {
  const scenes = plan.validatePlan(
    {
      scenes: [
        { prompt: " A fox at dawn ", duration: 2, camera: "wide", narration: "It began." },
        { prompt: "The fox runs", duration: 45.4, camera: "", narration: "Then ran." },
      ],
    },
    RANGE,
    true
  )
  assert.deepEqual(scenes, [
    { id: "s001", prompt: "A fox at dawn", duration: 4, camera: "wide", narration: "It began." },
    { id: "s002", prompt: "The fox runs", duration: 30, camera: "", narration: "Then ran." },
  ])
  assert.equal(plan.validatePlan({ scenes: [] }, RANGE, true), null)
  assert.equal(plan.validatePlan({ scenes: [{ prompt: "x", duration: 5 }] }, RANGE, true), null)
  assert.equal(plan.validatePlan("nope", RANGE, true), null)
  const silent = plan.validatePlan(
    { scenes: [{ prompt: "x", duration: 5, camera: "", narration: "words" }] },
    RANGE,
    false
  )
  assert.equal(silent[0].narration, "")
  // Enum durations (Kling-style 5 | 10) snap to the nearest value.
  assert.equal(plan.snapDuration({ min: 5, max: 10, step: 1, values: [5, 10] }, 8), 10)
  assert.equal(plan.snapDuration({ min: 5, max: 10, step: 1, values: [5, 10] }, 7), 5)
  // Edited scenes keep the same rules and get ids in the new order.
  const edited = plan.parseEditedScenes(
    [scenes[1], scenes[0]].map((s) => ({ ...s, id: undefined })),
    RANGE
  )
  assert.deepEqual(edited.map((s) => [s.id, s.prompt]), [
    ["s001", "The fox runs"],
    ["s002", "A fox at dawn"],
  ])
  assert.equal(plan.parseEditedScenes([{ prompt: "", duration: 5, camera: "", narration: "" }], RANGE), null)
})

test("plan: heuristic fallback splits the logline into N equal scenes", () => {
  const request = {
    idea: "A robot wakes up. It finds a garden. It decides to stay.",
    style: "Pixar-like",
    targetSeconds: 60,
    range: RANGE,
    narration: true,
  }
  const scenes = plan.heuristicPlan(request)
  assert.equal(scenes.length, plan.sceneCount(60, RANGE))
  assert.equal(scenes.length, 8)
  assert.ok(scenes.every((s) => s.duration === 8))
  assert.equal(plan.totalSeconds(scenes), 64)
  assert.match(scenes[0].prompt, /^Opening, scene 1 of 8: A robot wakes up\. Pixar-like\./)
  assert.match(scenes[7].prompt, /It decides to stay/)
  // Narration only where the logline moves on to its next sentence.
  assert.deepEqual(
    scenes.map((s) => s.narration).filter(Boolean),
    ["A robot wakes up.", "It finds a garden.", "It decides to stay."]
  )
  assert.equal(plan.sceneCount(30 * 60, RANGE), 225)
  assert.equal(plan.sceneCount(99999, RANGE), plan.MAX_SCENES)
  const fixed = plan.heuristicPlan({ ...request, range: models.LOCAL_WAN.range, narration: false })
  assert.equal(fixed.length, 12)
  assert.ok(fixed.every((s) => s.duration === 5 && s.narration === ""))
})

test("continuation: start-frame and reference support comes from the catalog roles", () => {
  const seedance = models.shotModelInfo(getModel("seedance-2.5"))
  assert.equal(seedance.startFrame, true)
  assert.equal(seedance.references, 30)
  assert.equal(seedance.startWithReferences, false)
  assert.deepEqual(seedance.range, { min: 4, max: 30, step: 1 })
  assert.deepEqual(seedance.resolutions, ["480p", "720p", "1080p"])
  // Edit-only entries cannot shoot a movie.
  assert.equal(models.shotModelInfo(getModel("seedance-2.5-edit")), null)
  for (const entry of MODELS) {
    const info = models.shotModelInfo(entry)
    if (!info) continue
    assert.equal(entry.surface, "video")
    const start = models.shotWorkflow(entry, ["start"])
    assert.equal(info.startFrame, Boolean(start?.media.start), entry.id)
  }

  assert.deepEqual(models.continuityPlan(seedance, 3, { references: 2, lastFrame: true }), [
    { start: "none", references: true },
    { start: "previous", references: false },
    { start: "previous", references: false },
  ])
  assert.deepEqual(models.continuityPlan(seedance, 2, { references: 2, lastFrame: false }), [
    { start: "none", references: true },
    { start: "none", references: true },
  ])
  assert.deepEqual(models.continuityPlan(seedance, 2, { references: 0, lastFrame: true }), [
    { start: "none", references: false },
    { start: "previous", references: false },
  ])
  const startOnly = { ...seedance, references: 0 }
  assert.deepEqual(models.continuityPlan(startOnly, 2, { references: 1, lastFrame: true }), [
    { start: "reference", references: false },
    { start: "previous", references: false },
  ])
  const textOnly = { ...seedance, startFrame: false, references: 0 }
  assert.deepEqual(models.continuityPlan(textOnly, 2, { references: 1, lastFrame: true }), [
    { start: "none", references: false },
    { start: "none", references: false },
  ])

  // The planes route and validate through the real catalog pipeline.
  const entry = getModel("seedance-2.5")
  const next = models.shotPlane(entry, seedance, {
    prompt: "The fox runs",
    duration: 8,
    inputs: { start: "previous", references: false },
    startUrl: "https://media.example/u/frame.png",
    referenceUrls: [],
    resolution: "720p",
    aspect: "16:9",
  })
  assert.equal(next.inputMode, "frames")
  assert.deepEqual(next.settings, { duration: 8, resolution: "720p", generateAudio: false })
  assert.equal(resolvePlane(next).workflow.id, "image-to-video")
  const first = models.shotPlane(entry, seedance, {
    prompt: "A fox at dawn",
    duration: 8,
    inputs: { start: "none", references: true },
    referenceUrls: ["https://media.example/a.png", "https://media.example/b.png"],
    resolution: "720p",
    aspect: "9:16",
  })
  assert.equal(resolvePlane(first).workflow.id, "reference-to-video")
  assert.equal(first.media.reference.length, 2)
  assert.equal(first.settings.aspectRatio, "9:16")
})

test("cost preview: priceFor per shot, unpriced items counted, time estimate", () => {
  const rules = {
    markup: 1.5,
    creditUsd: 0.01,
    targetShare: 0.7,
    floorCreditsPerUsd: 0,
    models: {
      "seedance-2.5": {
        enabled: true,
        rule: {
          type: "per_second",
          rates: [{ when: { resolution: "720p" }, usd: 0.05 }],
          durationSetting: "duration",
        },
      },
    },
  }
  const entry = getModel("seedance-2.5")
  const model = models.shotModelInfo(entry)
  const scenes = [
    { id: "s001", prompt: "a", duration: 8, camera: "", narration: "Hello there." },
    { id: "s002", prompt: "b", duration: 5, camera: "", narration: "" },
  ]
  const inputs = models.continuityPlan(model, 2, { references: 0, lastFrame: true })
  const preview = cost.costPreview({
    entry,
    model,
    scenes,
    inputs,
    resolution: "720p",
    aspect: "16:9",
    narration: { on: true },
    music: true,
    rules,
  })
  const one = (d, media) =>
    priceFor(entry, { duration: d, resolution: "720p", aspectRatio: "16:9", generateAudio: false }, media, rules)
  const expected = one(8, []).credits + one(5, [{ role: "start", kind: "image" }]).credits
  assert.equal(preview.credits, expected)
  assert.ok(preview.credits > 0)
  assert.equal(preview.usd, 0.65)
  assert.equal(preview.clips, 2)
  assert.equal(preview.seconds, 13)
  assert.equal(preview.narrationLines, 1)
  // TTS and music have no price in these rules.
  assert.equal(preview.unpriced, 2)
  assert.equal(preview.estimatedMinutes, Math.ceil(2 * cost.SHOT_MINUTES.cloud + (13 / 60) * 0.5 + 2))
  const local = cost.costPreview({
    entry: null,
    model: models.LOCAL_WAN,
    scenes,
    inputs,
    aspect: "16:9",
    narration: { on: false },
    music: false,
    rules,
  })
  assert.equal(local.credits, 0)
  assert.equal(local.unpriced, 0)
})

test("ffmpeg: normalize, join (cuts and crossfades) and the audio mix", () => {
  assert.deepEqual(assemble.frameSize("16:9", "720p"), { width: 1280, height: 720 })
  assert.deepEqual(assemble.frameSize("9:16", "1080p"), { width: 1080, height: 1920 })
  assert.deepEqual(
    assemble.normalizeArgs({ input: "shot-s001.mp4", output: "norm-s001.mp4", width: 1280, height: 720 }),
    [
      "-hide_banner", "-y", "-loglevel", "error", "-i", "shot-s001.mp4", "-vf",
      "scale=1280:720:force_original_aspect_ratio=decrease,pad=1280:720:(ow-iw)/2:(oh-ih)/2:color=black,setsar=1,fps=24,format=yuv420p",
      "-an", "-c:v", "libx264", "-preset", "veryfast", "-crf", "18", "norm-s001.mp4",
    ]
  )
  const files = ["a.mp4", "b.mp4", "c.mp4"]
  const fade = assemble.joinArgs({ files, durations: [8, 5, 6], crossfade: 0.5, output: "video.mp4" })
  assert.equal(
    fade[fade.indexOf("-filter_complex") + 1],
    "[0:v][1:v]xfade=transition=fade:duration=0.5:offset=7.5[x1];[x1][2:v]xfade=transition=fade:duration=0.5:offset=12[v]"
  )
  const cut = assemble.joinArgs({ files, durations: [8, 5, 6], crossfade: 0, output: "video.mp4" })
  assert.equal(cut[cut.indexOf("-filter_complex") + 1], "[0:v][1:v][2:v]concat=n=3:v=1:a=0[v]")
  assert.deepEqual(assemble.sceneStarts([8, 5, 6], 0.5), [0, 7.5, 12])
  assert.equal(assemble.movieSeconds([8, 5, 6], 0.5), 18)
  assert.equal(assemble.effectiveCrossfade([8, 1], 1), 0.5)

  const mix = assemble.mixArgs({
    video: "video.mp4",
    output: "movie.mp4",
    seconds: 18,
    narration: [
      { file: "narr-s001.mp3", start: 0.3 },
      { file: "narr-s003.mp3", start: 12.3 },
    ],
    music: "music.mp3",
    subtitles: "captions.ass",
  })
  assert.deepEqual(mix.slice(0, 15), [
    "-hide_banner", "-y", "-loglevel", "error",
    "-i", "video.mp4", "-i", "narr-s001.mp3", "-i", "narr-s003.mp3",
    "-stream_loop", "-1", "-i", "music.mp3", "-filter_complex",
  ])
  assert.equal(
    mix[15],
    [
      "[0:v]subtitles=captions.ass[vout]",
      "[1:a]adelay=300|300,aformat=channel_layouts=stereo[n0]",
      "[2:a]adelay=12300|12300,aformat=channel_layouts=stereo[n1]",
      "[n0][n1]amix=inputs=2:normalize=0:duration=longest,apad,atrim=0:18[narr]",
      "[3:a]atrim=0:18,asetpts=PTS-STARTPTS,aformat=channel_layouts=stereo,volume=0.35,afade=t=out:st=16:d=2[mus]",
      "[narr]asplit=2[voice][key]",
      "[mus][key]sidechaincompress=threshold=0.05:ratio=8:attack=20:release=400[ducked]",
      "[ducked][voice]amix=inputs=2:normalize=0:duration=first[aout]",
    ].join(";")
  )
  assert.deepEqual(mix.slice(16, 22), ["-map", "[vout]", "-map", "[aout]", "-c:a", "aac"])
  assert.ok(mix.includes("libx264"))
  assert.equal(mix[mix.indexOf("-t") + 1], "18")
  assert.equal(mix.at(-1), "movie.mp4")
  assert.ok(mix.some((a) => a.startsWith("comment=")), "AI-generated metadata")

  const silent = assemble.mixArgs({
    video: "video.mp4", output: "movie.mp4", seconds: 10, narration: [], music: null, subtitles: null,
  })
  assert.ok(!silent.includes("-filter_complex"))
  assert.deepEqual(silent.slice(6, 11), ["-map", "0:v", "-an", "-c:v", "copy"])

  const words = assemble.narrationWords([{ text: "Hello brave world", start: 2, duration: 5 }])
  assert.deepEqual(words.map((w) => [w.word, w.start, w.end]), [
    ["Hello", 2.3, 2.7],
    ["brave", 2.7, 3.1],
    ["world", 3.1, 3.5],
  ])
})

test("refused in production; admin with verified 2FA only", async (t) => {
  assert.deepEqual(config.movieAvailability({ NODE_ENV: "production" }), {
    ok: false,
    reason: "production",
  })
  const dev = config.movieAvailability({ NODE_ENV: "development", LOCAL_GPU_DATA_DIR: "/tmp/x" })
  assert.equal(dev.ok, true)
  assert.equal(dev.config.openai, undefined)
  // Local-only by default (13.44): no OpenAI plan, Piper voices and own music under the data dir.
  assert.equal(dev.config.localOnly, true)
  assert.equal(dev.config.voicesDir, path.join("/tmp/x", "voices"))
  assert.equal(dev.config.musicDir, path.join("/tmp/x", "music"))
  assert.equal(config.movieAvailability({ OPENAI_API_KEY: "sk-test" }).config.openai, undefined)
  const paid = config.movieAvailability({ OPENAI_API_KEY: "sk-test", LOCAL_TOOLS_PAID_APIS: "1" })
  assert.equal(paid.config.localOnly, false)
  assert.equal(paid.config.openai.model, "gpt-5-mini")
  assert.equal(
    config.movieAvailability({ LOCAL_CLIPPER_PYTHON: "C:/venv/python.exe" }).config.ttsPython,
    "C:/venv/python.exe"
  )
  assert.equal(access.decideMovieAccess(null, dev).status, 404)
  assert.equal(access.decideMovieAccess(SUPPORT, dev).status, 404)
  assert.equal(access.decideMovieAccess({ ...ADMIN, role: "user" }, dev).status, 404)
  const prod = access.decideMovieAccess(ADMIN, { ok: false, reason: "production" })
  assert.equal(prod.status, 503)
  assert.match(prod.message, /production/)

  t.after(() => delete globalThis.__movieUser)
  globalThis.__movieUser = null
  assert.equal((await access.movieAccess()).status, 404)
  globalThis.__movieUser = SUPPORT
  assert.equal((await access.movieAccess()).status, 404)
  globalThis.__movieUser = ADMIN
  assert.equal((await access.movieAccess()).ok, true)
})

test("local audio (13.44): installed Piper voices and music files by plain name only", async () => {
  const dir = await mkdtemp(path.join(tmpdir(), "artifix-movie-audio-"))
  const voicesDir = path.join(dir, "voices")
  const musicDir = path.join(dir, "music")
  await Promise.all([fs.mkdir(voicesDir), fs.mkdir(musicDir)])
  await writeFile(path.join(voicesDir, "en_US-ryan-high.onnx"), "")
  await writeFile(path.join(voicesDir, "en_US-ryan-high.onnx.json"), "{}")
  await writeFile(path.join(voicesDir, "half-installed.onnx"), "")
  await writeFile(path.join(musicDir, "score.mp3"), "")
  await writeFile(path.join(musicDir, "notes.txt"), "")
  const cfg = { voicesDir, musicDir }
  assert.deepEqual(await localAudio.localVoices(cfg), ["en_US-ryan-high"])
  assert.deepEqual(await localAudio.musicFiles(cfg), ["score.mp3"])
  assert.deepEqual(await localAudio.localVoices({ voicesDir: path.join(dir, "missing") }), [])
  const music = await localAudio.musicFiles(cfg)
  assert.equal(localAudio.pickName("score.mp3", music), "score.mp3")
  assert.equal(localAudio.pickName("../score.mp3", music), null)
  assert.equal(localAudio.pickName("other.mp3", music), null)
  assert.equal(localAudio.pickName(42, music), null)
})
