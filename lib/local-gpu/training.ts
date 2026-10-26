import { spawn, type ChildProcess } from "node:child_process"
import { randomUUID } from "node:crypto"
import {
  copyFile,
  mkdir,
  open,
  readdir,
  readFile,
  stat,
  writeFile,
} from "node:fs/promises"
import { join, posix, resolve, win32 } from "node:path"

import { createJsonFile } from "./jobs"
import { checkPromptForMinors } from "./prompt-filter"

/**
 * Train a character LoRA from uploaded photos (decision 13.68). The owner
 * drops 10–60 photos of one character; Artifix writes the dataset (each
 * photo + a caption: trigger word, class word and what varies in the
 * photo, from the local vision model when it runs), adapts the owner's own
 * AI Toolkit config (the one the playbook trains Maya with, so no trainer
 * setting is invented here: only the name, trigger word, dataset folder,
 * step count and sample prompts change), runs AI Toolkit on this PC, shows
 * its progress, and installs a chosen checkpoint as `<name>_zimage_v<n>`
 * in ComfyUI's LoRA folder without overwriting anything. While it trains,
 * the Local GPU queue starts nothing new: training needs the whole GPU.
 */

export type TrainingConfig = {
  /** AI Toolkit folder (with run.py). */
  toolkitDir: string
  python: string
  /** The owner's working config to adapt (e.g. config/maya_zimage.yaml). */
  template: string
  /** Where datasets are written (<datasets>/<name>/). */
  datasetsDir: string
  /** ComfyUI's models/loras, for installing a checkpoint. */
  loraDir?: string
}

export type TrainingAvailability =
  { ok: true; config: TrainingConfig } | { ok: false; reason: string }

type Source = Record<string, string | undefined>

export function trainingConfig(
  source: Source = process.env,
  platform: NodeJS.Platform = process.platform
): TrainingAvailability {
  const dir = source.LOCAL_TRAIN_DIR?.trim()
  if (!dir)
    return {
      ok: false,
      reason:
        "Set LOCAL_TRAIN_DIR to your AI Toolkit folder (e.g. C:\\Users\\you\\AI\\ai-toolkit) in .env.local to train from photos.",
    }
  // Paths follow the target platform, not the machine running this.
  const path = platform === "win32" ? win32 : posix
  const toolkitDir = path.resolve(dir)
  return {
    ok: true,
    config: {
      toolkitDir,
      python:
        source.LOCAL_TRAIN_PYTHON?.trim() ||
        path.join(
          toolkitDir,
          "venv",
          platform === "win32" ? "Scripts\\python.exe" : "bin/python"
        ),
      template:
        source.LOCAL_TRAIN_TEMPLATE?.trim() ||
        path.join(toolkitDir, "config", "maya_zimage.yaml"),
      datasetsDir:
        source.LOCAL_TRAIN_DATASETS?.trim() ||
        path.join(toolkitDir, "..", "datasets"),
      loraDir: source.LOCAL_LORA_DIR?.trim() || undefined,
    },
  }
}

// ---------------------------------------------------------------- pure rules

export const MIN_PHOTOS = 10
export const MAX_PHOTOS = 60
export const CLASS_WORDS = ["woman", "man", "person"] as const
export type ClassWord = (typeof CLASS_WORDS)[number]

const NAME = /^[a-z][a-z0-9]{1,30}$/
const TRIGGER = /^[a-z][a-z0-9]{2,30}$/

/** Name and trigger rules, plus the minor filter; null when fine. */
export function checkCharacterNames(
  name: string,
  trigger: string
): string | null {
  if (!NAME.test(name))
    return "Name: 2–31 lowercase letters or digits, starting with a letter (e.g. lena)."
  if (!TRIGGER.test(trigger))
    return "Trigger word: 3–31 lowercase letters or digits, a made-up word (e.g. lenaxr)."
  for (const text of [name, trigger]) {
    const check = checkPromptForMinors(text)
    if (!check.ok) return check.reason
  }
  return null
}

/** The playbook's rule: about 100 steps per photo, 1,500 to 3,000. */
export function stepsFor(photos: number): number {
  return Math.min(3000, Math.max(1500, Math.round(photos * 100)))
}

/**
 * The caption next to each photo: the trigger word and class word first
 * (that is what the LoRA learns to attach the face to), then only what
 * varies in the photo, so the face is not tied to an outfit or a place.
 */
export function captionFor(
  trigger: string,
  classWord: ClassWord,
  description: string
): string {
  const clean = description
    .replace(/\s+/g, " ")
    .replace(/^[\s,.;:-]+|[\s,.;:-]+$/g, "")
    .slice(0, 300)
  return clean ? `${trigger} ${classWord}, ${clean}` : `${trigger} ${classWord}`
}

/** What the vision model is asked for each photo. */
export const CAPTION_PROMPT =
  "Write one short training caption for this photo: clothing, pose, setting, lighting and camera angle, comma-separated, under 25 words. Do not describe the face, eyes, hair colour, skin, body or identity, and do not mention age or names."

export type TemplateEdit = {
  name: string
  trigger: string
  folder: string
  steps: number
}

/**
 * The owner's config with this character's name, trigger word, dataset
 * folder and step count. Each key must appear exactly once where the
 * playbook's config has it; anything else is refused rather than guessed.
 * Sample prompts that spell the old trigger word get the new one.
 */
export function adaptTemplate(yaml: string, edit: TemplateEdit): string {
  const one = (re: RegExp, label: string) => {
    const hits = yaml.match(new RegExp(re.source, "gm")) ?? []
    if (hits.length !== 1)
      throw new Error(
        `The training config template must have exactly one "${label}" line (found ${hits.length}).`
      )
    return hits[0]!
  }
  // The run name is config.name (a `meta:` block may hold its own name).
  const config = /^config:[ \t]*\r?\n((?:[ \t]+.*\r?\n|[ \t]*\r?\n)*)/m.exec(
    yaml
  )
  const nameMatch = config ? /^ {2}name:[ \t]*.+$/m.exec(config[1]!) : null
  if (!config || !nameMatch)
    throw new Error('The training config template has no "config: name:" line.')
  const nameAt = config.index + config[0].indexOf(config[1]!) + nameMatch.index
  const triggerLine = one(/^\s+trigger_word:\s*.+$/, "trigger_word")
  one(/^\s+-?\s*folder_path:\s*.+$/, "folder_path")
  one(/^\s+steps:\s*\d+\s*$/, "steps")
  const oldTrigger = triggerLine
    .split(":")
    .slice(1)
    .join(":")
    .trim()
    .replace(/^["']|["']$/g, "")
  let out =
    yaml.slice(0, nameAt) +
    `  name: "${edit.name}"` +
    yaml.slice(nameAt + nameMatch[0].length)
  out = out
    .replace(/^(\s+trigger_word:)\s*.+$/m, `$1 "${edit.trigger}"`)
    .replace(
      /^(\s+-?\s*folder_path:)\s*.+$/m,
      `$1 "${edit.folder.replace(/\\/g, "/")}"`
    )
    .replace(/^(\s+steps:)\s*\d+\s*$/m, `$1 ${edit.steps}`)
  // Sample prompts (list strings) that spell the old trigger get the new one.
  if (oldTrigger && oldTrigger !== edit.trigger)
    out = out.replace(/^(\s*-\s*["'].*)$/gm, (line) =>
      line.split(oldTrigger).join(edit.trigger)
    )
  return out
}

/** The output folder AI Toolkit trains into (`training_folder`, default output). */
export function trainingFolderOf(yaml: string): string {
  const m = /^\s+training_folder:\s*["']?([^"'\n]+?)["']?\s*$/m.exec(yaml)
  return m?.[1] ?? "output"
}

/** The last "<done>/<total>" step counter AI Toolkit's progress bar printed. */
export function parseProgress(
  text: string
): { step: number; total: number } | null {
  let found: { step: number; total: number } | null = null
  for (const m of text.matchAll(/(\d+)\/(\d+)\s*\[/g)) {
    const step = Number(m[1])
    const total = Number(m[2])
    if (total >= 100 && step <= total) found = { step, total }
  }
  return found
}

/** The next free `<name>_zimage_v<n>`, given names already taken. */
export function nextVersionName(name: string, taken: string[]): string {
  let n = 1
  const used = new Set(taken.map((t) => t.toLowerCase()))
  while (
    used.has(`${name}_zimage_v${n}`) ||
    used.has(`${name}_zimage_v${n}.safetensors`)
  )
    n += 1
  return `${name}_zimage_v${n}`
}

// ---------------------------------------------------------------- the trainer

export type TrainingStatus =
  "running" | "done" | "failed" | "canceled" | "interrupted"

export type Training = {
  id: string
  /** Character name (lena) and run name (lena_zimage_v1). */
  name: string
  run: string
  trigger: string
  classWord: ClassWord
  photos: number
  steps: number
  status: TrainingStatus
  step?: number
  error?: string
  datasetDir: string
  configFile: string
  outputDir: string
  logFile: string
  /** Checkpoint files AI Toolkit has saved so far. */
  checkpoints: string[]
  installed?: string[]
  attestation: { statement: string; acceptedAt: string; adminId: string }
  startedAt: string
  finishedAt?: string
}

export type PhotoUpload = { bytes: Uint8Array; ext: "png" | "jpg" | "webp" }

export function createTrainer(deps: {
  dataDir: string
  config: TrainingConfig
  /** Describes one photo (the local vision model); null when it is off. */
  describe?: (image: Uint8Array) => Promise<string | null>
  spawnImpl?: typeof spawn
  platform?: NodeJS.Platform
}) {
  const { readAll, mutate } = createJsonFile<Training>(
    deps.dataDir,
    "trainings.json"
  )
  const children = new Map<string, ChildProcess>()
  const spawnImpl = deps.spawnImpl ?? spawn
  const platform = deps.platform ?? process.platform

  async function update(id: string, fn: (t: Training) => void) {
    return mutate((all) => {
      const t = all.find((x) => x.id === id)
      if (t) fn(t)
      return t ? structuredClone(t) : undefined
    })
  }

  async function checkpointsOf(t: Training): Promise<string[]> {
    const files = await readdir(t.outputDir).catch(() => [] as string[])
    return files.filter((f) => f.endsWith(".safetensors")).sort()
  }

  /** A run this process did not start (Artifix restarted) is interrupted. */
  async function list(): Promise<Training[]> {
    const all = await readAll()
    for (const t of all)
      if (t.status === "running" && !children.has(t.id))
        await update(t.id, (x) => {
          x.status = "interrupted"
          x.error =
            "Artifix restarted while this was training. Retry runs it again."
          x.finishedAt = new Date().toISOString()
        })
    const fresh = await readAll()
    for (const t of fresh) t.checkpoints = await checkpointsOf(t)
    return fresh.sort((a, b) => b.startedAt.localeCompare(a.startedAt))
  }

  const running = () => children.size > 0

  function launch(t: Training) {
    const child = spawnImpl(deps.config.python, ["run.py", t.configFile], {
      cwd: deps.config.toolkitDir,
      // Its own process group, so cancel stops the whole tree.
      detached: platform !== "win32",
      windowsHide: true,
      stdio: ["ignore", "pipe", "pipe"],
      env: { ...process.env, PYTHONUNBUFFERED: "1" },
    })
    children.set(t.id, child)
    let tail = ""
    let lastSaved = 0
    const onData = async (chunk: Buffer) => {
      const text = chunk.toString()
      tail = (tail + text).slice(-4000)
      const log = await open(t.logFile, "a").catch(() => null)
      await log?.appendFile(text)
      await log?.close()
      const progress = parseProgress(tail)
      if (progress && Date.now() - lastSaved > 3000) {
        lastSaved = Date.now()
        await update(t.id, (x) => {
          x.step = progress.step
        })
      }
    }
    child.stdout?.on("data", onData)
    child.stderr?.on("data", onData)
    // The child stays in `children` until its final status is saved, so a
    // list() in between never mistakes a finishing run for an interrupted one.
    child.on("error", async (error) => {
      await update(t.id, (x) => {
        x.status = "failed"
        x.error = `Could not start AI Toolkit (${deps.config.python}): ${error.message}`
        x.finishedAt = new Date().toISOString()
      })
      children.delete(t.id)
    })
    child.on("exit", async (code) => {
      const canceled = (child as ChildProcess & { canceled?: boolean }).canceled
      const progress = parseProgress(tail)
      await update(t.id, (x) => {
        x.finishedAt = new Date().toISOString()
        if (progress) x.step = progress.step
        if (canceled) {
          x.status = "canceled"
          return
        }
        x.status = code === 0 ? "done" : "failed"
        if (code !== 0)
          x.error = /out of memory|OutOfMemory/i.test(tail)
            ? "The GPU ran out of memory. Close ComfyUI jobs and other GPU apps, or set the template's resolution to 768 only, then retry."
            : `AI Toolkit stopped (exit ${code}). Last output: ${tail.trim().split("\n").slice(-3).join(" ").slice(0, 400)}`
      })
      if (children.get(t.id) === child) children.delete(t.id)
    })
  }

  return {
    list,
    running,
    /** Writes the dataset and config, then starts AI Toolkit. */
    async start(input: {
      name: string
      trigger: string
      classWord: ClassWord
      photos: PhotoUpload[]
      adminId: string
      attestation: string
      autoCaption: boolean
    }): Promise<Training> {
      const invalid = checkCharacterNames(input.name, input.trigger)
      if (invalid) throw new Error(invalid)
      if (input.photos.length < MIN_PHOTOS || input.photos.length > MAX_PHOTOS)
        throw new Error(
          `Upload ${MIN_PHOTOS}–${MAX_PHOTOS} photos of the character (15–25 varied photos work best).`
        )
      if (running())
        throw new Error("A training is already running; one at a time.")
      const template = await readFile(deps.config.template, "utf8").catch(
        () => {
          throw new Error(
            `Training config template not found: ${deps.config.template}. Set LOCAL_TRAIN_TEMPLATE to your working config (e.g. config/maya_zimage.yaml).`
          )
        }
      )
      const trainingFolder = resolve(
        /* turbopackIgnore: true */ deps.config.toolkitDir,
        trainingFolderOf(template)
      )
      const taken = [
        ...(await readdir(trainingFolder).catch(() => [] as string[])),
        ...(deps.config.loraDir
          ? await readdir(deps.config.loraDir).catch(() => [] as string[])
          : []),
      ]
      const run = nextVersionName(input.name, taken)
      const datasetDir = join(deps.config.datasetsDir, run)
      if (await stat(datasetDir).catch(() => null))
        throw new Error(`The dataset folder ${datasetDir} already exists.`)
      await mkdir(datasetDir, { recursive: true })
      for (const [i, photo] of input.photos.entries()) {
        const base = String(i + 1).padStart(2, "0")
        await writeFile(join(datasetDir, `${base}.${photo.ext}`), photo.bytes)
        const description =
          input.autoCaption && deps.describe
            ? await deps.describe(photo.bytes).catch(() => null)
            : null
        const caption = captionFor(
          input.trigger,
          input.classWord,
          description ?? ""
        )
        // A caption that trips the minor filter is dropped to the bare trigger.
        const safe = checkPromptForMinors(caption).ok
          ? caption
          : captionFor(input.trigger, input.classWord, "")
        await writeFile(join(datasetDir, `${base}.txt`), safe)
      }
      const steps = stepsFor(input.photos.length)
      const configFile = join(deps.config.toolkitDir, "config", `${run}.yaml`)
      await writeFile(
        configFile,
        adaptTemplate(template, {
          name: run,
          trigger: input.trigger,
          folder: datasetDir,
          steps,
        })
      )
      await mkdir(join(deps.dataDir, "training"), { recursive: true })
      const training: Training = {
        id: randomUUID(),
        name: input.name,
        run,
        trigger: input.trigger,
        classWord: input.classWord,
        photos: input.photos.length,
        steps,
        status: "running",
        step: 0,
        datasetDir,
        configFile,
        outputDir: join(trainingFolder, run),
        logFile: join(deps.dataDir, "training", `${run}.log`),
        checkpoints: [],
        attestation: {
          statement: input.attestation,
          acceptedAt: new Date().toISOString(),
          adminId: input.adminId,
        },
        startedAt: new Date().toISOString(),
      }
      await mutate((all) => {
        all.push(training)
      })
      launch(training)
      return training
    },

    async cancel(id: string): Promise<boolean> {
      const child = children.get(id)
      if (!child?.pid) return false
      ;(child as ChildProcess & { canceled?: boolean }).canceled = true
      if (platform === "win32")
        spawnImpl("taskkill", ["/pid", String(child.pid), "/T", "/F"], {
          windowsHide: true,
        })
      else {
        try {
          process.kill(-child.pid, "SIGTERM")
        } catch {
          child.kill("SIGTERM")
        }
      }
      return true
    },

    /** Runs a failed, canceled or interrupted training again (same dataset). */
    async retry(id: string): Promise<boolean> {
      if (running())
        throw new Error("A training is already running; one at a time.")
      const t = (await readAll()).find((x) => x.id === id)
      if (!t || !["failed", "canceled", "interrupted"].includes(t.status))
        return false
      const next = await update(id, (x) => {
        x.status = "running"
        x.error = undefined
        x.finishedAt = undefined
      })
      if (next) launch(next)
      return Boolean(next)
    },

    /** Copies a checkpoint into ComfyUI's LoRA folder; never overwrites. */
    async install(id: string, checkpoint: string): Promise<string> {
      if (!deps.config.loraDir)
        throw new Error(
          "Set LOCAL_LORA_DIR to ComfyUI's models/loras folder to install LoRAs."
        )
      const t = (await readAll()).find((x) => x.id === id)
      if (!t) throw new Error("Unknown training.")
      const files = await checkpointsOf(t)
      if (!files.includes(checkpoint)) throw new Error("Unknown checkpoint.")
      // The final file keeps the run name; an earlier checkpoint adds its step.
      const step = /_(\d{5,})\.safetensors$/.exec(checkpoint)?.[1]
      const target = step
        ? `${t.run}_s${Number(step)}.safetensors`
        : `${t.run}.safetensors`
      await mkdir(deps.config.loraDir, { recursive: true })
      try {
        await copyFile(
          join(t.outputDir, checkpoint),
          join(deps.config.loraDir, target),
          1 // COPYFILE_EXCL
        )
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code === "EEXIST")
          throw new Error(`${target} is already in the LoRA folder.`)
        throw error
      }
      await update(id, (x) => {
        x.installed = [...(x.installed ?? []), target]
      })
      return target
    },

    async logTail(id: string, chars = 2000): Promise<string> {
      const t = (await readAll()).find((x) => x.id === id)
      if (!t) return ""
      const text = await readFile(t.logFile, "utf8").catch(() => "")
      return text.slice(-chars)
    },
  }
}

export type Trainer = ReturnType<typeof createTrainer>
