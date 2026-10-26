import assert from "node:assert/strict"
import { spawnSync } from "node:child_process"
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { fileURLToPath } from "node:url"
import { after, before, test } from "node:test"

import { createMockComfy } from "../scripts/mock-comfyui/mock.mjs"
import * as pkg from "../scripts/owner-install.mjs"
import { registerTsResolver } from "./catalog-harness.mjs"

// Long videos and the owner package (decision 13.66): the scene planner,
// seamless/crossfade stitching with real ffmpeg (chunked), scene jobs
// through the runner, automatic retries, the owner lock and the encrypted
// owner package.

registerTsResolver()

const scenes = await import("../lib/local-gpu/scenes.ts")
const longform = await import("../lib/local-gpu/longform.ts")
const wf = await import("../lib/local-gpu/workflows.ts")
const lock = await import("../lib/local-gpu/owner-lock.ts")
const chars = await import("../lib/local-gpu/characters.ts")
const client = await import("../lib/local-gpu/comfy-client.ts")
const runnerModule = await import("../lib/local-gpu/runner.ts")
const { createJobStore } = await import("../lib/local-gpu/jobs.ts")
const { detectFfmpeg, runFfmpeg, probeDuration } = await import(
  "../lib/local-gpu/ffmpeg.ts"
)

const SAMPLE = fileURLToPath(new URL("./fixtures/mock-media/sample.mp4", import.meta.url))

let mock
let dir
let ff
before(async () => {
  mock = await createMockComfy().listen()
  dir = await mkdtemp(join(tmpdir(), "artifix-scenes-"))
  ff = await detectFfmpeg()
})
after(async () => {
  await mock?.close()
  if (dir) await rm(dir, { recursive: true, force: true })
})

test("scene plan: keyframe per segment, clips chained inside it, length reached", () => {
  const clipSeconds = 81 / 16
  const plan = scenes.planScenes({
    scenes: ["in a parked car at night", "", "close-up by the window", "walking away"],
    targetSeconds: 300,
    clipSeconds,
    chain: 3,
    crossfade: 0.5,
  })
  assert.equal(plan.scenes, 3)
  assert.ok(plan.totalSeconds >= 300, String(plan.totalSeconds))
  assert.ok(plan.totalSeconds < 300 + clipSeconds)
  assert.equal(plan.transitions.length, plan.clips - 1)
  const clipsOnly = plan.steps.filter((s) => s.role === "clip")
  assert.equal(clipsOnly.length, plan.clips)
  // Every segment: one keyframe, then at most 3 clips, the first from it.
  for (const [i, step] of plan.steps.entries()) {
    if (step.role === "keyframe") continue
    const from = plan.steps[step.from.step]
    assert.equal(from.segment, step.segment)
    if (step.from.frame === "image") assert.equal(from.role, "keyframe")
    else assert.equal(step.from.step, i - 1)
  }
  const perSegment = new Map()
  for (const s of clipsOnly) perSegment.set(s.segment, (perSegment.get(s.segment) ?? 0) + 1)
  assert.ok([...perSegment.values()].every((n) => n >= 1 && n <= 3))
  assert.equal(plan.segments, perSegment.size)
  // Crossfades only where a new keyframe starts; seamless cuts inside.
  assert.equal(plan.transitions.filter((t) => t > 0).length, plan.segments - 1)
  // 20 minutes: 238 clips of 5.06 s; never more than the 260-clip cap.
  const long = scenes.planScenes({ scenes: ["a"], targetSeconds: 1200, clipSeconds, chain: 6, crossfade: 0 })
  assert.equal(long.clips, 238)
  assert.ok(long.totalSeconds >= 1200)
  const capped = scenes.planScenes({ scenes: ["a"], targetSeconds: 1200, clipSeconds: 3, chain: 6, crossfade: 0 })
  assert.deepEqual([capped.clips, capped.capped, long.capped], [260, true, false])
  // With the default crossfades 20 minutes still fits.
  const faded = scenes.planScenes({ scenes: ["a", "b", "c"], targetSeconds: 1200, clipSeconds, chain: 3, crossfade: 0.5 })
  assert.ok(faded.totalSeconds >= 1200 && !faded.capped, String(faded.totalSeconds))
  assert.equal(longform.MAX_CLIPS, 240) // the long-form builder keeps its own cap
  assert.throws(() => scenes.planScenes({ scenes: [" "], targetSeconds: 60, clipSeconds, chain: 3, crossfade: 0 }), /at least one scene/)
  // 30 s, the quick consistency check: 6 clips would end at 29.9 s after
  // the crossfade, so 7 clips in three keyframe segments.
  const short = scenes.planScenes({ scenes: ["a"], targetSeconds: 30, clipSeconds, chain: 3, crossfade: 0.5 })
  assert.deepEqual([short.clips, short.segments], [7, 3])
  assert.ok(short.totalSeconds >= 30)
  assert.ok(scenes.SCENE_LENGTHS.includes(30))
  assert.equal(scenes.estimateSeconds(plan, {}), null)
  assert.equal(scenes.estimateSeconds({ clips: 10, segments: 4 }, { clip: 3600, keyframe: 60 }), 36240)
})

test("stitching: seamless cuts and crossfades in one graph, real ffmpeg, exact length", async (t) => {
  if (!ff) return t.skip("ffmpeg not installed")
  const d = await probeDuration(ff.path, SAMPLE)
  assert.ok(Math.abs(d - 2.05) < 0.05, String(d))
  const args = longform.stitchSequenceArgs({
    files: [SAMPLE, SAMPLE, SAMPLE, SAMPLE],
    durations: [d, d, d, d],
    transitions: [0, 0.5, 0],
    fps: 16,
    out: join(dir, "seq.mp4"),
    label: false,
    dropFirstFrame: [false, true, false, true],
  })
  const graph = args[args.indexOf("-filter_complex") + 1]
  assert.match(graph, /\[1:v\]trim=start_frame=1,fps=16/)
  assert.match(graph, /\[n0\]\[n1\]concat=n=2:v=1:a=0\[j1\]/)
  assert.match(graph, /\[j1\]\[n2\]xfade=transition=fade:duration=0\.5:offset=/)
  await runFfmpeg(ff.path, args)
  const out = await probeDuration(ff.path, join(dir, "seq.mp4"))
  const expected = 4 * d - 2 / 16 - 0.5
  assert.ok(Math.abs(out - expected) < 0.15, `${out} vs ${expected}`)
  await runFfmpeg(ff.path, runnerModule.verifyVideoArgs(join(dir, "seq.mp4")))
  assert.throws(() => longform.stitchSequenceArgs({ files: [SAMPLE], durations: [], transitions: [], fps: 16, out: "x", label: false }), /One duration/)
  assert.deepEqual(longform.planStitchChunks(50), [
    { start: 0, end: 24 },
    { start: 24, end: 48 },
    { start: 48, end: 50 },
  ])
})

const step = (index, extra) => ({ index, status: "pending", outputs: [], ...extra })

/** A scenes job as the route builds it, from a plan. */
function scenesJob(store, plan, video = "wan22-i2v", prompts = {}) {
  const params = wf.resolveParams(video, { prompt: "x", image: "pending.png", seed: 10, upscale1080: false })
  params.image = undefined
  return store.add({
    kind: "scenes",
    workflow: video,
    params,
    steps: plan.steps.map((p, i) =>
      p.role === "keyframe"
        ? step(i, {
            workflow: "z-image",
            role: "keyframe",
            prompt: prompts[i] ?? `an adult woman, ${p.prompt}`,
            overrides: { ...wf.WORKFLOWS["z-image"].defaults, loras: [], width: params.width, height: params.height },
          })
        : step(i, { workflow: video, role: "clip", prompt: prompts[i] ?? p.prompt, from: p.from })
    ),
    outputs: [],
    labelVisible: false,
    scenes: {
      scenes: plan.scenes,
      clips: plan.clips,
      clipSeconds: params.frames / params.fps,
      transitions: plan.transitions,
      targetSeconds: 60,
    },
  })
}

async function runUntil(runner, store, id, statuses, max = 400) {
  for (let i = 0; i < max; i++) {
    const job = await store.get(id)
    if (statuses.includes(job.status)) return job
    await runner.tick()
  }
  return store.get(id)
}

test("scenes job: keyframes start segments, clips chain, chunked stitch decodes", async (t) => {
  if (!ff) return t.skip("ffmpeg not installed")
  const store = createJobStore(join(dir, "scenes"))
  const c = client.createComfyClient({ url: mock.url })
  const runner = runnerModule.createRunner({ store, client: c, ffmpeg: async () => ff, stitchChunk: 4 })
  const plan = scenes.planScenes({ scenes: ["in a car", "by a window"], targetSeconds: 60, clipSeconds: 81 / 16, chain: 3, crossfade: 0.5 })
  // Keep the test short: the first 7 clips of the plan.
  const keep = plan.steps.findIndex((s, i) => plan.steps.slice(0, i + 1).filter((x) => x.role === "clip").length === 7)
  const small = { ...plan, steps: plan.steps.slice(0, keep + 1), clips: 7, transitions: plan.transitions.slice(0, 6) }
  const job = await scenesJob(store, small)
  const done = await runUntil(runner, store, job.id, ["done", "failed"])
  assert.equal(done.status, "done", done.error)
  assert.deepEqual(done.outputs, ["scenes.mp4"])
  // Keyframes went to z-image with its own settings, not the video's.
  const keyPrompts = [...mock.state.prompts.values()].map((p) => p.prompt).filter((p) => Object.values(p).some((n) => n.class_type === "SaveImage"))
  assert.ok(keyPrompts.length >= 3)
  const kSampler = Object.values(keyPrompts[0]).find((n) => n.class_type === "KSampler")
  assert.equal(kSampler.inputs.steps, 25)
  // Clips started from keyframe PNGs and from last frames.
  const uploads = [...mock.state.uploads.keys()].filter((k) => k.includes(job.id))
  assert.ok(uploads.some((k) => /key-\d+\.png$/.test(k)))
  assert.ok(uploads.some((k) => /last-\d+\.png$/.test(k)))
  const out = join(store.jobDir(job.id), "scenes.mp4")
  await runFfmpeg(ff.path, runnerModule.verifyVideoArgs(out))
  const d = await probeDuration(ff.path, SAMPLE)
  const length = await probeDuration(ff.path, out)
  const drops = small.steps.filter((s) => s.role === "clip" && s.from.frame === "last").length
  const expected = 7 * d - drops / 16 - small.transitions.reduce((a, b) => a + b, 0)
  assert.ok(Math.abs(length - expected) < 0.3, `${length} vs ${expected}`)
  // Chunks are removed after the final file is verified.
  const left = spawnSync("ls", [store.jobDir(job.id)], { encoding: "utf8" }).stdout
  assert.doesNotMatch(left, /chunk-/)
  // Steps carry timing for this PC's estimates.
  assert.ok(done.steps.every((s) => s.finishedAt && s.submittedAt))
})

test("long jobs retry a failed step twice by themselves, keeping finished steps", async () => {
  const store = createJobStore(join(dir, "retry"))
  const c = client.createComfyClient({ url: mock.url })
  const runner = runnerModule.createRunner({ store, client: c, ffmpeg: async () => null })
  const plan = { steps: [{ role: "keyframe", scene: 0, segment: 0, prompt: "ok" }, { role: "keyframe", scene: 0, segment: 1, prompt: "[mock:oom]" }], scenes: 1, clips: 0, transitions: [] }
  const job = await scenesJob(store, plan, "wan22-i2v", { 1: "[mock:oom]" })
  const failed = await runUntil(runner, store, job.id, ["failed", "done"])
  assert.equal(failed.status, "failed")
  assert.equal(failed.steps[0].status, "done")
  assert.equal(failed.steps[1].attempts, runnerModule.AUTO_RETRIES)
  assert.match(failed.error, /GPU ran out of memory/)
  const before = failed.steps[0].outputs
  assert.equal(await runner.retry(job.id), true)
  const requeued = await store.get(job.id)
  assert.equal(requeued.steps[1].attempts, 0)
  assert.deepEqual(requeued.steps[0].outputs, before)
  assert.equal(requeued.steps[0].status, "done")
})

test("default character: one at most, preselected", async () => {
  const store = chars.createCharacterStore(join(dir, "chars"))
  const base = { modelSource: "unets", loras: [], prompt: "maya, adult woman", negative: "", seed: { mode: "fixed", seed: 1 } }
  const a = await store.add({ ...base, name: "Maya" })
  const b = await store.add({ ...base, name: "Lena" })
  assert.equal(await store.setDefault(a.id), true)
  assert.equal(await store.setDefault(b.id), true)
  const all = await store.list()
  assert.deepEqual(all.map((c) => [c.name, Boolean(c.isDefault)]), [["Maya", false], ["Lena", true]])
  assert.equal(await store.setDefault("nope"), false)
  assert.equal(await store.setDefault(null), true)
  assert.ok((await store.list()).every((c) => !c.isDefault))
})

test("owner lock: only the owner's account, only on the owner's PC", async () => {
  const machine = lock.hashMachine("ABC-123")
  assert.equal(machine, pkg.hashMachine(" abc-123 ")) // installer and app agree
  const locked = { kind: "locked", lock: { version: 1, ownerEmail: "Owner@Example.com", machine, createdAt: "x" } }
  assert.deepEqual(lock.checkOwnerLock(locked, "owner@example.com", machine, "nf"), { ok: true })
  assert.equal(lock.checkOwnerLock(locked, "other@example.com", machine, "nf").status, 404)
  const elsewhere = lock.checkOwnerLock(locked, "owner@example.com", lock.hashMachine("other-pc"), "nf")
  assert.equal(elsewhere.status, 503)
  assert.match(elsewhere.message, /locked to the PC/)
  assert.equal(lock.checkOwnerLock(locked, "owner@example.com", null, "nf").status, 503)
  assert.equal(lock.checkOwnerLock({ kind: "corrupt" }, "owner@example.com", machine, "nf").status, 503)
  assert.deepEqual(lock.checkOwnerLock({ kind: "none" }, "x@y.z", null, "nf"), { ok: true })

  const lockDir = join(dir, "lock")
  await mkdir(lockDir, { recursive: true })
  assert.deepEqual(await lock.readOwnerLock(lockDir), { kind: "none" })
  await writeFile(join(lockDir, "owner.lock"), "{not json")
  assert.deepEqual(await lock.readOwnerLock(lockDir), { kind: "corrupt" })
  await writeFile(join(lockDir, "owner.lock"), JSON.stringify({ version: 1, ownerEmail: "a@b.c", machine: "short" }))
  assert.deepEqual(await lock.readOwnerLock(lockDir), { kind: "corrupt" })
  // This machine's id is readable here, and both sides read the same one.
  assert.equal(await lock.rawMachineId(), await pkg.rawMachineId())
})

test("owner package: encrypted, tamper-evident, owner-only install with the lock", async () => {
  const files = [
    { path: "package.json", data: Buffer.from('{"name":"artifix"}') },
    { path: "lib/local-gpu/x.ts", data: Buffer.from("export const x = 1\n") },
    { path: ".data/local-gpu/jobs.json", data: Buffer.from("[]") },
  ]
  const meta = { owner: "owner@example.com", createdAt: "now", commit: "abc" }
  const plain = pkg.packArchive(meta, files)
  const sealed = await pkg.encryptPackage(plain, "correct horse battery", 14)
  assert.ok(sealed.subarray(0, 11).equals(pkg.MAGIC))
  assert.equal(sealed.includes(Buffer.from("export const x")), false) // not readable
  assert.deepEqual(await pkg.decryptPackage(sealed, "correct horse battery"), plain)
  await assert.rejects(pkg.decryptPackage(sealed, "wrong password!!"), /Wrong password/)
  const tampered = Buffer.from(sealed)
  tampered[tampered.length - 5] ^= 1
  await assert.rejects(pkg.decryptPackage(tampered, "correct horse battery"), /damaged/)
  await assert.rejects(pkg.encryptPackage(plain, "short"), /12 characters/)
  await assert.rejects(pkg.decryptPackage(Buffer.from("hello"), "x"), /Not an Artifix/)

  for (const bad of ["../evil", "/etc/passwd", "C:\\Windows\\x", "a/../../b"])
    assert.throws(() => pkg.safeTarget(join(dir, "root"), bad), /unsafe path/, bad)

  const file = join(dir, "ArtifixOwner.pkg")
  await writeFile(file, sealed)
  const target = join(dir, "install")
  await assert.rejects(
    pkg.installPackage({ pkg: file, dir: target, password: "correct horse battery", ownerEmail: "thief@example.com", machineRaw: "pc-1" }),
    /not the owner/
  )
  const done = await pkg.installPackage({ pkg: file, dir: target, password: "correct horse battery", ownerEmail: "OWNER@example.com", machineRaw: "pc-1" })
  assert.equal(await readFile(join(target, "lib/local-gpu/x.ts"), "utf8"), "export const x = 1\n")
  // Packaged .data never lands; the lock is written for this PC.
  const state = await lock.readOwnerLock(join(target, ".data", "local-gpu"))
  assert.equal(state.kind, "locked")
  assert.equal(state.lock.machine, lock.hashMachine("pc-1"))
  assert.equal(done.lock.ownerEmail, "owner@example.com")
  await assert.rejects(readFile(join(target, ".data/local-gpu/jobs.json")))
  assert.deepEqual(lock.checkOwnerLock(state, "owner@example.com", lock.hashMachine("pc-1"), "nf"), { ok: true })
  // A second install needs --update, which keeps .env.local and .data.
  await writeFile(join(target, ".env.local"), "LOCAL_GPU_URL=http://127.0.0.1:8188\n")
  await assert.rejects(
    pkg.installPackage({ pkg: file, dir: target, password: "correct horse battery", ownerEmail: "owner@example.com", machineRaw: "pc-1" }),
    /not empty/
  )
  await pkg.installPackage({ pkg: file, dir: target, password: "correct horse battery", ownerEmail: "owner@example.com", machineRaw: "pc-1", update: true })
  assert.match(await readFile(join(target, ".env.local"), "utf8"), /LOCAL_GPU_URL/)
})

test("access: the studio refuses everyone but the owner when locked", async () => {
  const server = await import("../lib/local-gpu/server.ts")
  const admin = { id: "1", email: "owner@example.com", role: "admin", isAdmin: true }
  const available = { ok: true, config: { url: "http://x", dataDir: dir, exportDir: dir, maxInFlight: 1 } }
  const machine = lock.hashMachine("pc-1")
  const state = { kind: "locked", lock: { version: 1, ownerEmail: "owner@example.com", machine, createdAt: "x" } }
  assert.equal(server.decideLocalGpuAccess(admin, available, { state, machine }).ok, true)
  assert.equal(server.decideLocalGpuAccess({ ...admin, email: "admin2@example.com" }, available, { state, machine }).status, 404)
  assert.equal(server.decideLocalGpuAccess(admin, available, { state, machine: lock.hashMachine("pc-2") }).status, 503)
  // Unlocked checkouts keep the admin rule.
  assert.equal(server.decideLocalGpuAccess({ ...admin, email: "admin2@example.com" }, available).ok, true)
})
