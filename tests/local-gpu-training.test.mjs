import assert from "node:assert/strict"
import { spawnSync } from "node:child_process"
import { cp, mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { fileURLToPath } from "node:url"
import { after, before, test } from "node:test"

import { PNG_1x1 } from "../scripts/mock-comfyui/mock.mjs"
import { registerTsResolver } from "./catalog-harness.mjs"

// LoRA training from photos (decision 13.68): names, steps, captions, the
// owner's AI Toolkit config adapted (never invented), progress parsing,
// versions that never overwrite, and the trainer run end to end against a
// stand-in run.py (ok, slow then canceled, out of memory then retried,
// interrupted by a restart), plus the Local GPU queue pausing meanwhile.

registerTsResolver()
const training = await import("../lib/local-gpu/training.ts")
const runnerModule = await import("../lib/local-gpu/runner.ts")
const { createJobStore } = await import("../lib/local-gpu/jobs.ts")
const wf = await import("../lib/local-gpu/workflows.ts")

const FIXTURE = fileURLToPath(new URL("./fixtures/fake-ai-toolkit/", import.meta.url))
const hasPython = spawnSync("python3", ["--version"]).status === 0

let dir
let toolkit
before(async () => {
  dir = await mkdtemp(join(tmpdir(), "artifix-training-"))
  toolkit = join(dir, "ai-toolkit")
  await cp(FIXTURE, toolkit, { recursive: true })
  await cp(join(FIXTURE, "maya_zimage.yaml"), join(toolkit, "config", "maya_zimage.yaml"), { recursive: true }).catch(async () => {
    await (await import("node:fs/promises")).mkdir(join(toolkit, "config"), { recursive: true })
    await cp(join(FIXTURE, "maya_zimage.yaml"), join(toolkit, "config", "maya_zimage.yaml"))
  })
})
after(async () => {
  if (dir) await rm(dir, { recursive: true, force: true })
})

const TEMPLATE = await readFile(new URL("./fixtures/fake-ai-toolkit/maya_zimage.yaml", import.meta.url), "utf8")

test("config: off without LOCAL_TRAIN_DIR; defaults follow the toolkit folder", () => {
  assert.equal(training.trainingConfig({}).ok, false)
  const win = training.trainingConfig({ LOCAL_TRAIN_DIR: "C:\\AI\\ai-toolkit" }, "win32")
  assert.ok(win.ok)
  assert.match(win.config.python, /venv.Scripts.python\.exe$/)
  assert.match(win.config.template, /config.maya_zimage\.yaml$/)
  const linux = training.trainingConfig({ LOCAL_TRAIN_DIR: "/ai/ai-toolkit", LOCAL_LORA_DIR: "/comfy/models/loras" }, "linux")
  assert.equal(linux.config.python, "/ai/ai-toolkit/venv/bin/python")
  assert.equal(linux.config.datasetsDir, "/ai/datasets")
  assert.equal(linux.config.loraDir, "/comfy/models/loras")
})

test("names, steps, captions, progress and versions", () => {
  assert.equal(training.checkCharacterNames("lena", "lenaxr"), null)
  assert.match(training.checkCharacterNames("Lena!", "lenaxr"), /Name/)
  assert.match(training.checkCharacterNames("lena", "x"), /Trigger/)
  assert.match(training.checkCharacterNames("teen", "lenaxr"), /minor/)
  assert.deepEqual([10, 15, 22, 40, 60].map(training.stepsFor), [1500, 1500, 2200, 3000, 3000])
  assert.equal(
    training.captionFor("lenaxr", "woman", " red dress, cafe, window light. "),
    "lenaxr woman, red dress, cafe, window light"
  )
  assert.equal(training.captionFor("lenaxr", "man", ""), "lenaxr man")
  assert.match(training.CAPTION_PROMPT, /Do not describe the face/)
  const log = "loading\nlena_zimage_v1:  10%|#  | 150/1500 [00:10<01:30]\r lena_zimage_v1:  20%|## | 300/1500 [00:20<01:20]"
  assert.deepEqual(training.parseProgress(log), { step: 300, total: 1500 })
  assert.equal(training.parseProgress("caching latents 3/18 [00:01]"), null, "small counters are not training steps")
  assert.equal(training.nextVersionName("lena", []), "lena_zimage_v1")
  assert.equal(training.nextVersionName("lena", ["lena_zimage_v1", "lena_zimage_v2.safetensors"]), "lena_zimage_v3")
})

test("the owner's config is adapted, never invented", () => {
  const out = training.adaptTemplate(TEMPLATE, {
    name: "lena_zimage_v1",
    trigger: "lenaxr",
    folder: "C:\\Users\\josia\\AI\\datasets\\lena_zimage_v1",
    steps: 2200,
  })
  assert.match(out, /^ {2}name: "lena_zimage_v1"$/m)
  assert.match(out, /^ {2}name: "\[name\]"$/m, "meta name untouched")
  assert.match(out, /trigger_word: "lenaxr"/)
  assert.match(out, /folder_path: "C:\/Users\/josia\/AI\/datasets\/lena_zimage_v1"/)
  assert.match(out, /^ +steps: 2200$/m)
  assert.match(out, /- "lenaxr woman, sitting in a cafe/)
  assert.doesNotMatch(out, /mayaxr|datasets\/maya"/)
  // Everything else (rank, lr, optimizer, resolution, sampling) is the owner's.
  for (const line of ["linear: 32", "lr: 1e-4", 'optimizer: "adamw8bit"', "resolution: [ 768, 1024 ]", "sample_steps: 25"])
    assert.ok(out.includes(line), line)
  assert.equal(training.trainingFolderOf(TEMPLATE), "output")
  assert.throws(() => training.adaptTemplate(TEMPLATE.replace(/^\s+trigger_word:.*$/m, ""), { name: "a", trigger: "b", folder: "c", steps: 1 }), /trigger_word/)
  assert.throws(() => training.adaptTemplate(TEMPLATE.replace("steps: 2500", "steps: 2500\n        steps: 100"), { name: "a", trigger: "b", folder: "c", steps: 1 }), /steps/)
  assert.throws(() => training.adaptTemplate("job: x\n", { name: "a", trigger: "b", folder: "c", steps: 1 }), /config: name/)
})

function photos(n) {
  return Array.from({ length: n }, () => ({ bytes: PNG_1x1, ext: "png" }))
}

async function waitFor(fn, ms = 10000) {
  const end = Date.now() + ms
  while (Date.now() < end) {
    const v = await fn()
    if (v) return v
    await new Promise((r) => setTimeout(r, 50))
  }
  return fn()
}

function trainer(extra = {}) {
  return training.createTrainer({
    dataDir: join(dir, "data"),
    config: {
      toolkitDir: toolkit,
      python: "python3",
      template: join(toolkit, "config", "maya_zimage.yaml"),
      datasetsDir: join(dir, "datasets"),
      loraDir: join(dir, "loras"),
      ...extra,
    },
    describe: async () => {
      describeCalls += 1
      if (describeCalls === 2) throw new Error("ollama down")
      if (describeCalls === 3) return "a schoolgirl outfit" // dropped by the minor filter
      return "red dress, sitting in a cafe, window light"
    },
  })
}
let describeCalls = 0

test("train from photos end to end: dataset, captions, config, progress, checkpoints, install", async (t) => {
  if (!hasPython) return t.skip("python3 not installed")
  const tr = trainer()
  const base = { name: "lena", trigger: "lenaxr", classWord: "woman", adminId: "a1", attestation: "AI-generated", autoCaption: true }
  await assert.rejects(tr.start({ ...base, photos: photos(5) }), /10–60 photos/)
  const started = await tr.start({ ...base, photos: photos(12) })
  assert.equal(started.run, "lena_zimage_v1")
  assert.equal(started.steps, 1500)
  assert.equal(tr.running(), true)
  await assert.rejects(tr.start({ ...base, photos: photos(12) }), /already running/)
  const done = await waitFor(async () => (await tr.list()).find((x) => x.id === started.id && x.status !== "running"))
  assert.equal(done.status, "done", done.error)
  assert.equal(done.step, 1500)
  assert.deepEqual(done.checkpoints, ["lena_zimage_v1.safetensors", "lena_zimage_v1_000000250.safetensors", "lena_zimage_v1_000000500.safetensors"])
  // Dataset: 12 photos + captions; a failed or filtered caption falls back to the trigger.
  const files = (await readdir(started.datasetDir)).sort()
  assert.equal(files.filter((f) => f.endsWith(".png")).length, 12)
  assert.equal(await readFile(join(started.datasetDir, "01.txt"), "utf8"), "lenaxr woman, red dress, sitting in a cafe, window light")
  assert.equal(await readFile(join(started.datasetDir, "02.txt"), "utf8"), "lenaxr woman")
  assert.equal(await readFile(join(started.datasetDir, "03.txt"), "utf8"), "lenaxr woman")
  const config = await readFile(started.configFile, "utf8")
  assert.match(config, /trigger_word: "lenaxr"/)
  assert.match(config, /steps: 1500/)
  // The original template is untouched.
  assert.match(await readFile(join(toolkit, "config", "maya_zimage.yaml"), "utf8"), /trigger_word: "mayaxr"/)

  assert.equal(await tr.install(done.id, "lena_zimage_v1.safetensors"), "lena_zimage_v1.safetensors")
  assert.equal(await tr.install(done.id, "lena_zimage_v1_000000250.safetensors"), "lena_zimage_v1_s250.safetensors")
  await assert.rejects(tr.install(done.id, "lena_zimage_v1.safetensors"), /already in the LoRA folder/)
  await assert.rejects(tr.install(done.id, "../../etc/passwd"), /Unknown checkpoint/)
  assert.deepEqual((await readdir(join(dir, "loras"))).sort(), ["lena_zimage_v1.safetensors", "lena_zimage_v1_s250.safetensors"])
  assert.match(await tr.logTail(done.id), /Done/)

  // The next run of the same character is v2; nothing is overwritten.
  const second = await tr.start({ ...base, photos: photos(10) })
  assert.equal(second.run, "lena_zimage_v2")
  await waitFor(async () => (await tr.list()).find((x) => x.id === second.id && x.status !== "running"))
  await assert.rejects(trainer({ loraDir: undefined }).install(second.id, "lena_zimage_v2.safetensors"), /LOCAL_LORA_DIR/)
})

test("cancel stops the run; out of memory fails with a reason and retry runs again", async (t) => {
  if (!hasPython) return t.skip("python3 not installed")
  const tr = trainer()
  const base = { trigger: "novaxr", classWord: "woman", adminId: "a1", attestation: "AI-generated", autoCaption: false }
  await writeFile(join(toolkit, "mode.txt"), "slow")
  const slow = await tr.start({ ...base, name: "nova", photos: photos(10) })
  await waitFor(async () => ((await tr.list()).find((x) => x.id === slow.id)?.step ?? 0) > 0, 8000)
  assert.equal(await tr.cancel(slow.id), true)
  const canceled = await waitFor(async () => (await tr.list()).find((x) => x.id === slow.id && x.status !== "running"))
  assert.equal(canceled.status, "canceled")
  assert.equal(await tr.cancel(slow.id), false)

  await writeFile(join(toolkit, "mode.txt"), "oom")
  const oom = await tr.start({ ...base, name: "ivy", trigger: "ivyxr", photos: photos(10) })
  const failed = await waitFor(async () => (await tr.list()).find((x) => x.id === oom.id && x.status !== "running"))
  assert.equal(failed.status, "failed")
  assert.match(failed.error, /ran out of memory/)
  await writeFile(join(toolkit, "mode.txt"), "ok")
  assert.equal(await tr.retry(oom.id), true)
  const retried = await waitFor(async () => (await tr.list()).find((x) => x.id === oom.id && x.status !== "running"))
  assert.equal(retried.status, "done", retried.error)
  assert.equal(await tr.retry(oom.id), false, "done trainings do not retry")
})

test("a run left 'running' by a restart reads as interrupted", async (t) => {
  if (!hasPython) return t.skip("python3 not installed")
  await writeFile(join(toolkit, "mode.txt"), "slow")
  const first = trainer()
  const run = await first.start({ name: "zoe", trigger: "zoexr", classWord: "woman", photos: photos(10), adminId: "a1", attestation: "x", autoCaption: false })
  // A fresh trainer is what Artifix has after a restart: it did not start the run.
  const afterRestart = trainer()
  const seen = (await afterRestart.list()).find((x) => x.id === run.id)
  assert.equal(seen.status, "interrupted")
  await first.cancel(run.id)
  await writeFile(join(toolkit, "mode.txt"), "ok")
})

test("the image/video queue starts nothing while a training runs", async () => {
  const store = createJobStore(join(dir, "queue"))
  let paused = true
  const fakeClient = { submit: async () => { throw new Error("must not submit while paused") } }
  const runner = runnerModule.createRunner({ store, client: fakeClient, ffmpeg: async () => null, paused: () => paused })
  const job = await store.add({
    kind: "single",
    workflow: "sdxl-t2i",
    params: wf.resolveParams("sdxl-t2i", { prompt: "x" }),
    steps: [{ index: 0, workflow: "sdxl-t2i", prompt: "x", status: "pending", outputs: [] }],
    outputs: [],
    labelVisible: false,
  })
  await runner.tick()
  assert.equal((await store.get(job.id)).steps[0].status, "pending")
  paused = false
  await runner.tick()
  assert.equal((await store.get(job.id)).status, "failed", "once unpaused it submits (and this fake client refuses)")
})
