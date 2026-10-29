"use client"

import { useCallback, useEffect, useRef, useState } from "react"

import {
  Badge,
  FIELD,
  Panel,
  PILL,
  PRIMARY,
  TEXTAREA,
} from "@/components/admin/admin-ui"
import {
  ARCHITECTURE_LABELS,
  ARCHITECTURES,
  checkCompatibility,
  effectiveDetection,
  modelArchitecture,
  type Architecture,
} from "@/lib/local-gpu/lora-compat"
import {
  CAMERA_LABELS,
  CAMERA_MOVES,
  type CameraMove,
} from "@/lib/local-gpu/motion"
import {
  estimateSeconds,
  planScenes,
  SCENE_LENGTHS,
  type ScenePlan,
} from "@/lib/local-gpu/scenes"

import { HardwareNote, type HardwareInfo } from "./hardware-note"
import { LoraLibrary, type LoraEntry } from "./lora-library"
import { LoraTraining, type TrainingSummary } from "./lora-training"
import { PromptAssistant } from "./prompt-assistant"
import { ToolGuide } from "./tool-guide"
import { IMAGE_GUIDE } from "./tool-guides"

/**
 * The /admin/local-gpu client: connection, generator (image, text to video,
 * image to video), batch production, long videos, long-form, presets, the LoRA
 * library, and the queue with live progress, previews and export.
 */

export type StudioWorkflow = {
  id: string
  label: string
  output: "image" | "video"
  modelSource: "checkpoints" | "unets" | "gguf"
  needsImage: boolean
  defaults: Record<string, unknown>
  architecture: {
    family: Parameters<typeof modelArchitecture>[0]
    default: Architecture
  }
}

type Mode = "image" | "t2v" | "i2v"

const MODES: { id: Mode; label: string }[] = [
  { id: "t2v", label: "Text to video" },
  { id: "i2v", label: "Image to video" },
  { id: "image", label: "Image" },
]

function modeOf(workflow: StudioWorkflow): Mode {
  if (workflow.output === "image") return "image"
  return workflow.needsImage ? "i2v" : "t2v"
}

/** The model the selector shows: the default when listed, else the first. */
function shownModel(workflow: StudioWorkflow, options: string[] | undefined) {
  const fallback = String(workflow.defaults.model ?? "")
  if (!options?.length || options.includes(fallback)) return fallback
  return options[0]!
}

function targetArchitecture(workflow: StudioWorkflow, model: string) {
  return modelArchitecture(
    workflow.architecture.family,
    workflow.architecture.default,
    model
  )
}

type Models = {
  checkpoints: string[]
  unets: string[]
  gguf: string[]
  loras: string[]
  upscalers: string[]
}

type Status = {
  connection?: {
    ok: boolean
    error?: string
    comfyui?: string | null
    devices?: { name: string; vramTotal: number; vramFree: number }[]
  }
  models?: Models
  missing?: Record<string, string | null>
  ffmpeg?: string | null
  hardware?: HardwareInfo
  faceDetailer?: boolean
  smoother?: boolean
  characters?: CharacterSummary[]
  presets?: ScenePreset[]
  loraLibrary?: LoraEntry[]
  trainings?: TrainingSummary[]
  trainingOff?: string | null
  /** The owner paused the queue (13.87). */
  queuePaused?: boolean
  exportDir?: string
}

type ScenePreset = {
  id: string
  name: string
  workflow?: string
  prompt: string
  negative: string
  motion: string
  camera: CameraMove
  settings: Record<string, number>
}

type Job = {
  id: string
  kind: "single" | "longform" | "batch" | "scenes"
  workflow: string
  status: string
  error?: string
  outputs: string[]
  labelVisible: boolean
  labelDrawn?: boolean
  attestation?: { acceptedAt: string }
  character?: { name: string }
  params: { prompt: string; seed: number }
  steps: {
    index: number
    status: string
    outputs: string[]
    workflow?: string
    role?: "keyframe" | "clip"
    submittedAt?: string
    finishedAt?: string
  }[]
  scenes?: { clips: number; targetSeconds: number }
  source?: { job: string; file: string }
  warnings?: string[]
  /** ComfyUI's live progress for the running step (decision 13.65). */
  live?: {
    node: string | null
    value?: number
    max?: number
    nodesSeen: number
    nodeCount?: number
    step: number
  }
  /** Place in the local queue while waiting for the GPU. */
  position?: number
  createdAt: string
}

const API = "/api/admin/local-gpu"
const GB = 1024 ** 3

function fileUrl(job: string, name: string, download = false) {
  return `${API}/file?${new URLSearchParams({
    job,
    name,
    ...(download ? { download: "1" } : {}),
  })}`
}

function tone(status: string) {
  if (status === "done") return "good" as const
  if (status === "failed") return "bad" as const
  if (status === "canceled") return "neutral" as const
  return "info" as const
}

async function post(form: FormData): Promise<string | null> {
  const response = await fetch(API, { method: "POST", body: form })
  if (response.ok) return null
  const body = (await response.json().catch(() => null)) as {
    error?: string
  } | null
  return body?.error ?? `Request failed (${response.status}).`
}

function Field({
  label,
  children,
}: {
  label: string
  children: React.ReactNode
}) {
  return (
    <label className="flex min-w-0 flex-col gap-1 text-xs font-medium text-muted-foreground">
      {label}
      {children}
    </label>
  )
}

function ModelSelect({
  name,
  options,
  fallback,
  onChange,
}: {
  name: string
  options: string[] | undefined
  fallback: string
  onChange?: (value: string) => void
}) {
  if (!options?.length)
    return (
      <input
        name={name}
        defaultValue={fallback}
        onChange={(e) => onChange?.(e.target.value)}
        className={FIELD}
      />
    )
  return (
    <select
      name={name}
      defaultValue={options.includes(fallback) ? fallback : options[0]}
      onChange={(e) => onChange?.(e.target.value)}
      className={FIELD}
    >
      {options.map((option) => (
        <option key={option}>{option}</option>
      ))}
    </select>
  )
}

function ImageUpload({ attestation }: { attestation: string }) {
  const [chosen, setChosen] = useState(false)
  return (
    <div className="flex flex-col gap-2">
      <Field label="Face / reference / source image (PNG, JPEG, WebP)">
        <input
          type="file"
          name="image"
          accept="image/png,image/jpeg,image/webp"
          onChange={(event) => setChosen(Boolean(event.target.files?.length))}
          className="text-sm"
        />
      </Field>
      <label className="flex items-start gap-2 text-sm">
        <input
          type="checkbox"
          name="attest"
          value="yes"
          required={chosen}
          className="mt-1"
        />
        <span>
          {attestation} Real people without consent and public figures are
          prohibited.
        </span>
      </label>
    </div>
  )
}

function Settings({ workflow }: { workflow: StudioWorkflow }) {
  const d = workflow.defaults
  const value = (key: string, fallback: number) =>
    String((d[key] as number | undefined) ?? fallback)
  return (
    <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
      <Field label="Width">
        <input
          name="width"
          type="number"
          defaultValue={value("width", 1024)}
          className={FIELD}
        />
      </Field>
      <Field label="Height">
        <input
          name="height"
          type="number"
          defaultValue={value("height", 1024)}
          className={FIELD}
        />
      </Field>
      <Field label="Steps">
        <input
          name="steps"
          type="number"
          defaultValue={value("steps", 25)}
          className={FIELD}
        />
      </Field>
      <Field label={workflow.id === "flux-gguf" ? "Guidance" : "CFG"}>
        <input
          name="cfg"
          type="number"
          step="0.1"
          defaultValue={value("cfg", 6)}
          className={FIELD}
        />
      </Field>
      <Field label="Seed (empty = random)">
        <input name="seed" type="number" min={0} className={FIELD} />
      </Field>
      {workflow.id === "sdxl-i2i" || workflow.id === "upscale" ? (
        <Field label="Denoise">
          <input
            name="denoise"
            type="number"
            step="0.05"
            min={0}
            max={1}
            defaultValue={value("denoise", 0.5)}
            className={FIELD}
          />
        </Field>
      ) : null}
      {workflow.id === "sdxl-faceid" ? (
        <Field label="Face weight">
          <input
            name="faceWeight"
            type="number"
            step="0.05"
            defaultValue={value("faceWeight", 0.85)}
            className={FIELD}
          />
        </Field>
      ) : null}
      {workflow.output === "video" ? (
        <>
          <Field label="Frames (4n+1, 81 ≈ 5 s)">
            <input
              name="frames"
              type="number"
              defaultValue={value("frames", 81)}
              className={FIELD}
            />
          </Field>
          <Field label="FPS">
            <input
              name="fps"
              type="number"
              defaultValue={value("fps", 16)}
              className={FIELD}
            />
          </Field>
        </>
      ) : null}
      {workflow.id === "upscale" ? (
        <Field label="Upscale by (2 ≈ 2K, 4 ≈ 4K)">
          <input
            name="upscaleBy"
            type="number"
            step="0.5"
            min={1}
            max={4}
            defaultValue={value("upscaleBy", 2)}
            className={FIELD}
          />
        </Field>
      ) : null}
    </div>
  )
}

type CharacterSummary = {
  id: string
  name: string
  modelSource: string
  model?: string
  loras: { name: string; strength: number }[]
  face?: { attestation: { acceptedAt: string } }
  prompt: string
  seed: { mode: string; seed: number; count?: number }
  isDefault?: boolean
}

/**
 * Two LoRA slots for the chosen model. Each option says what its header
 * says it is; LoRAs that cannot apply are disabled (the server refuses
 * them too), unverified ones are marked.
 */
function LoraPicker({
  slot,
  loras,
  library,
  target,
  wan22,
}: {
  slot: "lora" | "lora2"
  loras: string[] | undefined
  library: LoraEntry[]
  target: Architecture
  wan22: boolean
}) {
  const [chosen, setChosen] = useState("")
  const entry = library.find((e) => e.name === chosen)
  const verdict = (name: string) =>
    checkCompatibility(
      name,
      effectiveDetection(
        library.find((e) => e.name === name),
        name
      ),
      target,
      wan22
    )
  const current = chosen ? verdict(chosen) : null
  return (
    <>
      <Field label={slot === "lora" ? "LoRA (character)" : "LoRA 2 (style)"}>
        <select
          name={slot}
          value={chosen}
          onChange={(e) => setChosen(e.target.value)}
          className={FIELD}
        >
          <option value="">None</option>
          {(loras ?? []).map((name) => {
            const v = verdict(name)
            const arch =
              ARCHITECTURE_LABELS[
                effectiveDetection(
                  library.find((e) => e.name === name),
                  name
                ).architecture
              ]
            return (
              <option
                key={name}
                value={name}
                disabled={v.status === "incompatible"}
              >
                {name} ·{" "}
                {v.status === "compatible"
                  ? arch
                  : v.status === "incompatible"
                    ? `${arch}, not for this model`
                    : "unverified"}
              </option>
            )
          })}
        </select>
      </Field>
      <Field label="Strength">
        <input
          key={chosen}
          name={`${slot}Strength`}
          type="number"
          step="0.05"
          min={-2}
          max={2}
          defaultValue={String(entry?.defaultStrength ?? 0.8)}
          className={FIELD}
        />
      </Field>
      {current && current.status !== "compatible" ? (
        <p className="col-span-2 text-xs text-[#f5b94a] md:col-span-4">
          {current.message}
        </p>
      ) : current?.note ? (
        <p className="col-span-2 text-xs text-[#f5b94a] md:col-span-4">
          {current.note}
        </p>
      ) : null}
      {entry?.triggerWords ? (
        <p className="col-span-2 text-xs text-muted-foreground md:col-span-4">
          {chosen} trigger words: {entry.triggerWords} (add them to the prompt)
        </p>
      ) : null}
    </>
  )
}

function LoraAndLabel({
  loras,
  library,
  target,
  wan22,
  characters,
  faceDetailer,
  video,
  smoother,
}: {
  loras: string[] | undefined
  library: LoraEntry[]
  target: Architecture
  wan22: boolean
  characters: CharacterSummary[]
  faceDetailer: boolean | undefined
  video: boolean
  smoother: boolean | undefined
}) {
  return (
    <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
      <Field label="Character preset">
        {/* The default character is preselected (13.66); None opts out. */}
        <select
          key={characters.find((c) => c.isDefault)?.id ?? "none"}
          name="character"
          defaultValue={characters.find((c) => c.isDefault)?.id ?? ""}
          className={FIELD}
        >
          <option value="">None</option>
          {characters.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name}
            </option>
          ))}
        </select>
      </Field>
      <p className="self-end pb-2 text-xs text-muted-foreground md:col-span-3">
        LoRAs below are checked for {ARCHITECTURE_LABELS[target]}: other
        architectures are disabled.
      </p>
      {(["lora", "lora2"] as const).map((slot) => (
        <LoraPicker
          key={`${slot}-${target}`}
          slot={slot}
          loras={loras}
          library={library}
          target={target}
          wan22={wan22}
        />
      ))}
      <label className="col-span-2 flex items-center gap-2 self-end text-sm">
        {/* Off by default (owner, 2026-10-26); the file metadata still says AI-generated. */}
        <input type="checkbox" name="labelVisible" value="on" />
        Visible &ldquo;AI-generated&rdquo; corner label (the file is always
        tagged as AI-generated inside)
      </label>
      <label className="col-span-2 flex items-center gap-2 text-sm">
        <input
          key={String(faceDetailer)}
          type="checkbox"
          name="faceDetail"
          value="on"
          defaultChecked={Boolean(faceDetailer)}
          disabled={!faceDetailer}
        />
        Face detail pass (Impact Pack FaceDetailer, SDXL)
        {faceDetailer ? "" : ": not installed"}
      </label>
      {video ? (
        <label className="col-span-2 flex items-center gap-2 text-sm">
          {/* On by default when installed (13.69, quality first). */}
          <input
            key={String(smoother)}
            type="checkbox"
            name="smooth"
            value="on"
            defaultChecked={Boolean(smoother)}
            disabled={!smoother}
          />
          Smooth motion: twice the frames, 16 → 32 fps (RIFE)
          {smoother ? "" : ": install ComfyUI-Frame-Interpolation"}
        </label>
      ) : null}
    </div>
  )
}

function Characters({
  characters,
  models,
  attestation,
  onChange,
}: {
  characters: CharacterSummary[]
  models: Models | undefined
  attestation: string
  onChange: (message: string | null) => void
}) {
  async function save(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const target = event.currentTarget
    const form = new FormData(target)
    form.set("action", "character-save")
    const error = await post(form)
    if (!error) target.reset()
    onChange(error ?? "Character saved.")
  }
  async function makeDefault(id: string | null) {
    const form = new FormData()
    form.set("action", "character-default")
    form.set("id", id ?? "")
    onChange((await post(form)) ?? (id ? "Default character set." : null))
  }
  async function remove(id: string) {
    const form = new FormData()
    form.set("action", "character-delete")
    form.set("id", id)
    onChange(await post(form))
  }
  return (
    <Panel title="Character presets">
      {characters.length ? (
        <ul className="flex flex-col gap-2 text-sm">
          {characters.map((c) => (
            <li key={c.id} className="flex flex-wrap items-center gap-2">
              <span className="font-medium">{c.name}</span>
              <span className="text-muted-foreground">
                {c.model ?? c.modelSource} ·{" "}
                {c.loras.map((l) => `${l.name} ${l.strength}`).join(", ") ||
                  "no LoRA"}{" "}
                · seed {c.seed.mode} {c.seed.seed}
                {c.seed.count ? ` ×${c.seed.count}` : ""}
              </span>
              {c.face ? <Badge>face attested</Badge> : null}
              {c.isDefault ? <Badge tone="good">default</Badge> : null}
              <button
                type="button"
                className={PILL}
                onClick={() => void makeDefault(c.isDefault ? null : c.id)}
              >
                {c.isDefault ? "Stop using by default" : "Use by default"}
              </button>
              <button
                type="button"
                className={PILL}
                onClick={() => void remove(c.id)}
              >
                Delete
              </button>
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-sm text-muted-foreground">
          No characters yet. A character bundles a model, LoRAs, a face
          reference, base prompts, a seed policy and sampler defaults, applied
          to any workflow (model and LoRAs only to the same architecture).
        </p>
      )}
      <form className="flex flex-col gap-3" onSubmit={(e) => void save(e)}>
        <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
          <Field label="Name">
            <input name="name" required maxLength={60} className={FIELD} />
          </Field>
          <Field label="Model family">
            <select name="family" defaultValue="checkpoints" className={FIELD}>
              <option value="checkpoints">SDXL checkpoint</option>
              <option value="gguf">Flux GGUF</option>
              <option value="unets">Wan video</option>
            </select>
          </Field>
          <Field label="Architecture (LoRA compatibility)">
            <select name="architecture" defaultValue="" className={FIELD}>
              <option value="">From the model file</option>
              {ARCHITECTURES.filter((a) => a !== "unknown").map((a) => (
                <option key={a} value={a}>
                  {ARCHITECTURE_LABELS[a]}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Model file (optional)">
            <input
              name="model"
              list="lg-checkpoints"
              className={FIELD}
              placeholder="realism checkpoint"
            />
            <datalist id="lg-checkpoints">
              {[
                ...(models?.checkpoints ?? []),
                ...(models?.gguf ?? []),
                ...(models?.unets ?? []),
              ].map((m) => (
                <option key={m} value={m} />
              ))}
            </datalist>
          </Field>
          <Field label="LoRAs (name:weight, one per line)">
            <textarea
              name="loras"
              className={TEXTAREA}
              placeholder={models?.loras?.[0] ? `${models.loras[0]}:0.8` : ""}
            />
          </Field>
          <Field label="Base prompt (trigger word first)">
            <textarea name="prompt" className={TEXTAREA} />
          </Field>
          <Field label="Base negative prompt">
            <textarea name="negative" className={TEXTAREA} />
          </Field>
          <Field label="Seed policy">
            <select name="seedMode" defaultValue="fixed" className={FIELD}>
              <option value="fixed">Fixed seed</option>
              <option value="variations">Locked variations</option>
            </select>
          </Field>
          <Field label="Seed (empty = random)">
            <input name="seed" type="number" min={0} className={FIELD} />
          </Field>
          <Field label="Variations (seed … seed+n-1)">
            <input
              name="count"
              type="number"
              min={1}
              max={64}
              defaultValue="8"
              className={FIELD}
            />
          </Field>
          <Field label="Sampler">
            <input name="sampler" placeholder="dpmpp_2m" className={FIELD} />
          </Field>
          <Field label="Scheduler">
            <input name="scheduler" placeholder="karras" className={FIELD} />
          </Field>
          <Field label="Steps">
            <input
              name="steps"
              type="number"
              placeholder="30"
              className={FIELD}
            />
          </Field>
          <Field label="CFG">
            <input
              name="cfg"
              type="number"
              step="0.1"
              placeholder="5.5"
              className={FIELD}
            />
          </Field>
        </div>
        <ImageUpload attestation={attestation} />
        <div>
          <button type="submit" className={PRIMARY}>
            Save character
          </button>
        </div>
      </form>
    </Panel>
  )
}

function MotionFields() {
  return (
    <div className="grid grid-cols-1 gap-3 md:grid-cols-[2fr_1fr]">
      <Field label="Subject motion (what moves, how)">
        <textarea
          name="motion"
          placeholder="she turns her head toward the camera and smiles, hair moving in the breeze"
          className={TEXTAREA}
        />
      </Field>
      <Field label="Camera movement">
        <select name="camera" defaultValue="none" className={FIELD}>
          {(Object.keys(CAMERA_MOVES) as CameraMove[]).map((move) => (
            <option key={move} value={move}>
              {CAMERA_LABELS[move]}
            </option>
          ))}
        </select>
      </Field>
    </div>
  )
}

/** Fields a scene preset fills (and the Save button reads). */
const PRESET_FIELDS = [
  "prompt",
  "negative",
  "motion",
  "camera",
  "width",
  "height",
  "frames",
  "fps",
  "steps",
  "cfg",
] as const

function setField(form: HTMLFormElement, name: string, value: string) {
  const element = form.elements.namedItem(name)
  if (
    element instanceof HTMLInputElement ||
    element instanceof HTMLTextAreaElement ||
    element instanceof HTMLSelectElement
  )
    element.value = value
}

function ScenePresets({
  presets,
  formRef,
  onLoad,
  onChange,
}: {
  presets: ScenePreset[]
  formRef: React.RefObject<HTMLFormElement | null>
  onLoad: (preset: ScenePreset) => void
  onChange: (message: string | null) => void
}) {
  const [selected, setSelected] = useState("")
  const [name, setName] = useState("")

  async function save() {
    const source = formRef.current
    if (!source) return
    const all = new FormData(source)
    const form = new FormData()
    form.set("action", "preset-save")
    form.set("presetName", name)
    form.set("workflow", String(all.get("workflow") ?? ""))
    for (const key of PRESET_FIELDS) form.set(key, String(all.get(key) ?? ""))
    const error = await post(form)
    if (!error) setName("")
    onChange(error ?? "Preset saved.")
  }

  async function remove() {
    const form = new FormData()
    form.set("action", "preset-delete")
    form.set("id", selected)
    setSelected("")
    onChange((await post(form)) ?? "Preset deleted.")
  }

  return (
    <div className="grid grid-cols-1 gap-3 md:grid-cols-[2fr_auto_2fr_auto]">
      <Field label="Scene preset">
        <select
          value={selected}
          onChange={(e) => {
            setSelected(e.target.value)
            const preset = presets.find((p) => p.id === e.target.value)
            if (preset) onLoad(preset)
          }}
          className={FIELD}
        >
          <option value="">
            {presets.length ? "Load a preset…" : "No presets yet"}
          </option>
          {presets.map((p) => (
            <option key={p.id} value={p.id}>
              {p.name}
            </option>
          ))}
        </select>
      </Field>
      <button
        type="button"
        className={`${PILL} self-end`}
        disabled={!selected}
        onClick={() => void remove()}
      >
        Delete
      </button>
      <Field label="Save these settings as">
        <input
          value={name}
          onChange={(e) => setName(e.target.value)}
          maxLength={60}
          placeholder="Preset name"
          className={FIELD}
        />
      </Field>
      <button
        type="button"
        className={`${PILL} self-end`}
        disabled={!name.trim()}
        onClick={() => void save()}
      >
        Save preset
      </button>
    </div>
  )
}

type Filter = "all" | "video" | "image" | "failed"

function isVideo(name: string) {
  return /\.(mp4|webm)$/i.test(name)
}

/** Average seconds this PC took per step of `workflow`, from history. */
function measuredSeconds(jobs: Job[], workflow: string): number | undefined {
  const times = jobs
    .flatMap((j) => j.steps)
    .filter((s) => s.workflow === workflow && s.submittedAt && s.finishedAt)
    .map((s) => (Date.parse(s.finishedAt!) - Date.parse(s.submittedAt!)) / 1000)
    .filter((t) => t > 0)
  return times.length
    ? times.reduce((a, b) => a + b, 0) / times.length
    : undefined
}

function formatDuration(seconds: number): string {
  if (seconds < 3600) return `${Math.max(1, Math.round(seconds / 60))} min`
  if (seconds < 86400) return `${(seconds / 3600).toFixed(1)} hours`
  return `${(seconds / 86400).toFixed(1)} days`
}

const SCENE_VIDEO = [
  "wan22-14b-i2v-lightning",
  "wan22-14b-i2v",
  "wan22-i2v",
  "wan-i2v",
  "minimax-h3-i2v",
]

const KEYFRAME_SOURCES: { id: string; label: string }[] = [
  {
    id: "qwen-edit",
    label:
      "Reference photo: the same person placed in each scene (Qwen Image Edit, any AI model photo)",
  },
  { id: "z-image", label: "Z-Image with the character's Z-Image LoRA" },
  { id: "sdxl-faceid", label: "SDXL face reference (IP-Adapter FaceID)" },
  { id: "sdxl-t2i", label: "SDXL with the character's SDXL LoRA" },
  { id: "flux-gguf", label: "Flux with the character's Flux LoRA" },
]

/**
 * Long videos (decision 13.66): scene lines → keyframes of the character →
 * clips → one seamless file. Shows the plan and, once this PC has finished
 * clips of the chosen model, how long it will take here.
 */
function ScenesPanel({
  workflows,
  models,
  library,
  characters,
  faceDetailer,
  smoother,
  attestation,
  jobs,
  busy,
  onSubmit,
}: {
  workflows: StudioWorkflow[]
  models: Models | undefined
  library: LoraEntry[]
  characters: CharacterSummary[]
  faceDetailer: boolean | undefined
  smoother: boolean | undefined
  attestation: string
  jobs: Job[]
  busy: boolean
  onSubmit: (event: React.FormEvent<HTMLFormElement>) => void
}) {
  const [videoId, setVideoId] = useState(SCENE_VIDEO[0]!)
  const [keyId, setKeyId] = useState(KEYFRAME_SOURCES[0]!.id)
  const [plan, setPlan] = useState<ScenePlan | string | null>(null)
  const video =
    workflows.find((w) => w.id === videoId) ??
    workflows.find((w) => SCENE_VIDEO.includes(w.id))!
  const keyframe = workflows.find((w) => w.id === keyId)

  function recompute(form: HTMLFormElement) {
    const data = new FormData(form)
    const n = (key: string, fallback: number) => {
      const v = Number(data.get(key))
      return Number.isFinite(v) && v > 0 ? v : fallback
    }
    const frames = n("frames", Number(video.defaults.frames ?? 81))
    const fps = n("fps", Number(video.defaults.fps ?? 16))
    try {
      setPlan(
        planScenes({
          scenes: String(data.get("scenes") ?? "").split(/\r?\n/),
          targetSeconds: n("targetSeconds", 300),
          clipSeconds: frames / fps,
          chain: n("chain", 3),
          crossfade: Number(data.get("crossfade") ?? 0.5),
        })
      )
    } catch (error) {
      setPlan((error as Error).message)
    }
  }

  const perClip = measuredSeconds(jobs, video.id)
  const perKey = keyframe ? measuredSeconds(jobs, keyframe.id) : undefined
  const estimate =
    plan && typeof plan !== "string"
      ? estimateSeconds(plan, { clip: perClip, keyframe: perKey })
      : null

  return (
    <Panel title="Long video (scenes)">
      <form
        className="flex flex-col gap-3"
        onSubmit={onSubmit}
        onInput={(e) => recompute(e.currentTarget)}
        onChange={(e) => recompute(e.currentTarget)}
      >
        <p className="text-sm text-muted-foreground">
          For 1 to 20 minute videos with one consistent face. Each scene line
          becomes keyframes of your character (from her reference photo or her
          image LoRA). Each keyframe starts a few clips that continue
          seamlessly, and keyframes join with a short crossfade, so the face is
          renewed every few clips instead of drifting. Failed clips retry by
          themselves; finished clips are kept.
        </p>
        <Field label="Scenes (one per line, in order; each gets an equal share of the length)">
          <textarea
            name="scenes"
            required
            className={`${TEXTAREA} min-h-32`}
            placeholder={
              "an adult woman sits in the back seat of a parked car at night, city lights\nclose-up, she looks out of the window and smiles"
            }
          />
        </Field>
        <MotionFields />
        <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
          <Field label="Length">
            <select name="targetSeconds" defaultValue="300" className={FIELD}>
              {SCENE_LENGTHS.map((s) => (
                <option key={s} value={s}>
                  {s < 60 ? `${s} s` : `${s / 60} min`}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Clips per keyframe (1 renews the face every clip)">
            <input
              name="chain"
              type="number"
              min={1}
              max={6}
              defaultValue="3"
              className={FIELD}
            />
          </Field>
          <Field label="Crossfade between keyframes (s)">
            <input
              name="crossfade"
              type="number"
              step="0.25"
              min={0}
              max={2}
              defaultValue="0.5"
              className={FIELD}
            />
          </Field>
          <Field label="Video model">
            <select
              name="videoWorkflow"
              value={video.id}
              onChange={(e) => setVideoId(e.target.value)}
              className={FIELD}
            >
              {workflows
                .filter((w) => SCENE_VIDEO.includes(w.id))
                .map((w) => (
                  <option key={w.id} value={w.id}>
                    {w.label}
                  </option>
                ))}
            </select>
          </Field>
        </div>
        <Field label="Keyframes (the face)">
          <select
            name="keyframeWorkflow"
            value={keyId}
            onChange={(e) => setKeyId(e.target.value)}
            className={FIELD}
          >
            {KEYFRAME_SOURCES.filter((k) =>
              workflows.some((w) => w.id === k.id)
            ).map((k) => (
              <option key={k.id} value={k.id}>
                {k.label}
              </option>
            ))}
          </select>
        </Field>
        <LoraAndLabel
          loras={models?.loras}
          library={library}
          target={targetArchitecture(video, String(video.defaults.model ?? ""))}
          wan22={video.id.startsWith("wan22")}
          characters={characters}
          faceDetailer={faceDetailer}
          video
          smoother={smoother}
        />
        {keyframe?.needsImage ? (
          <ImageUpload attestation={attestation} />
        ) : null}
        <Settings key={video.id} workflow={video} />
        <div className="rounded-[10px] bg-white/5 p-3 text-sm" role="status">
          {plan === null ? (
            <span className="text-muted-foreground">
              Write the scenes to see the plan.
            </span>
          ) : typeof plan === "string" ? (
            <span className="text-[#f5b94a]">{plan}</span>
          ) : (
            <>
              {plan.clips} clips in {plan.segments} keyframe segments over{" "}
              {plan.scenes} scene{plan.scenes === 1 ? "" : "s"}: about{" "}
              {formatDuration(plan.totalSeconds)} of video.{" "}
              {plan.capped ? (
                <span className="text-[#f5b94a]">
                  That is the {plan.clips}-clip limit: fewer crossfades or
                  longer clips reach more.{" "}
                </span>
              ) : null}
              {estimate !== null ? (
                <>
                  This PC took about {formatDuration(perClip!)} per clip of this
                  model, so expect about {formatDuration(estimate)}.
                </>
              ) : (
                <span className="text-muted-foreground">
                  The time estimate appears once this PC has finished a clip of
                  this model.
                </span>
              )}
            </>
          )}
        </div>
        <div>
          <button type="submit" disabled={busy} className={PRIMARY}>
            Queue long video
          </button>
        </div>
      </form>
    </Panel>
  )
}

function Progress({ job }: { job: Job }) {
  if (job.live) {
    const { value, max, nodesSeen, nodeCount, node } = job.live
    const pct = max ? Math.round(((value ?? 0) / max) * 100) : null
    return (
      <div className="flex flex-col gap-1 text-xs text-muted-foreground">
        {pct !== null ? (
          <div
            className="h-1.5 w-full max-w-md overflow-hidden rounded bg-white/10"
            role="progressbar"
            aria-valuenow={pct}
            aria-valuemin={0}
            aria-valuemax={100}
          >
            <div className="h-full bg-primary" style={{ width: `${pct}%` }} />
          </div>
        ) : null}
        <span>
          {job.kind === "single"
            ? ""
            : `${job.steps[job.live.step]?.role === "keyframe" ? "Keyframe" : "Clip"} at step ${job.live.step + 1}: `}
          {node ? `node ${node}` : "starting"}
          {max ? ` · step ${value ?? 0}/${max}` : ""}
          {nodeCount ? ` · ${nodesSeen}/${nodeCount} nodes` : ""}
        </span>
      </div>
    )
  }
  if (job.status === "running")
    return (
      <span className="text-xs text-muted-foreground">
        Sent to ComfyUI; waiting for its progress…
      </span>
    )
  if (job.position)
    return (
      <span className="text-xs text-muted-foreground">
        #{job.position} in the queue (one GPU job at a time)
      </span>
    )
  return null
}

export function LocalGpuStudio({
  workflows,
  attestation,
}: {
  workflows: StudioWorkflow[]
  attestation: string
}) {
  const [status, setStatus] = useState<Status>({})
  const [jobs, setJobs] = useState<Job[]>([])
  const [workflowId, setWorkflowId] = useState(
    (workflows.find((w) => modeOf(w) === "t2v") ?? workflows[0]!).id
  )
  const [model, setModel] = useState("")
  const [batchWorkflowId, setBatchWorkflowId] = useState(
    (workflows.find((w) => w.id === "z-image") ?? workflows[0]!).id
  )
  const batchWorkflow =
    workflows.find((w) => w.id === batchWorkflowId) ?? workflows[0]!
  const [message, setMessage] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [filter, setFilter] = useState<Filter>("all")
  const [source, setSource] = useState<{ job: string; file: string } | null>(
    null
  )
  const formRef = useRef<HTMLFormElement>(null)
  const pendingPreset = useRef<ScenePreset | null>(null)
  const [presetLoads, setPresetLoads] = useState(0)
  const workflow = workflows.find((w) => w.id === workflowId) ?? workflows[0]!
  const mode = modeOf(workflow)
  const [videoFamily, setVideoFamily] = useState<"wan22" | "h3" | "wan21">(
    "wan22"
  )
  // The long-form settings show the chosen family's continuation defaults.
  const chainId = {
    wan22: "wan22-i2v",
    h3: "minimax-h3-i2v",
    wan21: "wan-i2v",
  }[videoFamily]
  const chainWorkflow =
    workflows.find((w) => w.id === chainId) ??
    workflows.find((w) => w.id === "wan-i2v")!

  const loadStatus = useCallback(async () => {
    const response = await fetch(`${API}?status=1`, { cache: "no-store" })
    const body = (await response.json()) as Status & {
      jobs?: Job[]
      error?: string
    }
    if (!response.ok) return setMessage(body.error ?? "Not available.")
    setStatus(body)
    setJobs(body.jobs ?? [])
  }, [])

  const loadJobs = useCallback(async () => {
    const response = await fetch(API, { cache: "no-store" })
    if (!response.ok) return
    const body = (await response.json()) as {
      jobs: Job[]
      presets?: ScenePreset[]
      loraLibrary?: LoraEntry[]
      trainings?: TrainingSummary[]
      queuePaused?: boolean
    }
    setJobs(body.jobs)
    setStatus((current) => ({
      ...current,
      queuePaused: body.queuePaused ?? current.queuePaused,
      presets: body.presets ?? current.presets,
      loraLibrary: body.loraLibrary ?? current.loraLibrary,
      trainings: body.trainings ?? current.trainings,
    }))
  }, [])

  useEffect(() => {
    // Initial fetch from an effect is the intended pattern here.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void loadStatus()
    const timer = setInterval(() => void loadJobs(), 3000)
    return () => clearInterval(timer)
  }, [loadStatus, loadJobs])

  // A loaded preset fills the form after its workflow's fields render.
  useEffect(() => {
    const preset = pendingPreset.current
    const form = formRef.current
    if (!preset || !form) return
    pendingPreset.current = null
    const values: Record<string, string> = {
      prompt: preset.prompt,
      negative: preset.negative,
      motion: preset.motion,
      camera: preset.camera,
    }
    for (const [key, value] of Object.entries(preset.settings))
      values[key] = String(value)
    for (const [key, value] of Object.entries(values))
      setField(form, key, value)
  }, [presetLoads, workflowId])

  function pickWorkflow(id: string) {
    setWorkflowId(id)
    setModel("")
  }

  function pickMode(next: Mode) {
    const first = workflows.find((w) => modeOf(w) === next)
    if (first && next !== mode) pickWorkflow(first.id)
  }

  function animate(job: string, file: string) {
    setSource({ job, file })
    // The first image-to-video workflow ComfyUI has every node and file for.
    if (mode !== "i2v") {
      const i2v = workflows.filter((w) => modeOf(w) === "i2v")
      pickWorkflow(
        (i2v.find((w) => status.missing && !status.missing[w.id]) ?? i2v[0]!).id
      )
    }
    formRef.current?.scrollIntoView({ behavior: "smooth", block: "start" })
    setMessage("Animating the chosen image: describe the motion and queue it.")
  }

  async function submit(
    event: React.FormEvent<HTMLFormElement>,
    action: string
  ) {
    event.preventDefault()
    setBusy(true)
    setMessage(null)
    const form = new FormData(event.currentTarget)
    form.set("action", action)
    if (!form.get("labelVisible")) form.set("labelVisible", "off")
    const response = await fetch(API, { method: "POST", body: form })
    const body = (await response.json().catch(() => null)) as {
      error?: string
      warnings?: string[]
    } | null
    setBusy(false)
    if (!response.ok)
      return setMessage(body?.error ?? `Request failed (${response.status}).`)
    const queued = "Queued."
    setMessage(
      body?.warnings?.length ? `${queued} ${body.warnings.join(" ")}` : queued
    )
    void loadJobs()
  }

  async function jobAction(
    action:
      | "cancel"
      | "retry"
      | "export"
      | "move-up"
      | "move-down"
      | "queue-pause"
      | "queue-resume",
    id = ""
  ) {
    const form = new FormData()
    form.set("action", action)
    form.set("id", id)
    const response = await fetch(API, { method: "POST", body: form })
    const body = (await response.json().catch(() => null)) as {
      error?: string
      exported?: string[]
      skipped?: string[]
      dir?: string
    } | null
    if (!response.ok) setMessage(body?.error ?? "Request failed.")
    else if (action === "export")
      setMessage(
        `Exported ${body?.exported?.length ?? 0} file(s) to ${body?.dir}${
          body?.skipped?.length ? ` (${body.skipped.length} already there)` : ""
        }.`
      )
    else setMessage(null)
    void loadJobs()
  }

  const models = status.models
  const connection = status.connection
  const missing = status.missing?.[workflow.id]
  const characters = status.characters ?? []
  const library = status.loraLibrary ?? []
  const target = targetArchitecture(
    workflow,
    model || shownModel(workflow, models?.[workflow.modelSource])
  )
  const chainTarget = targetArchitecture(
    chainWorkflow,
    String(chainWorkflow.defaults.model ?? "")
  )
  const shownJobs = jobs.filter((job) => {
    if (filter === "failed") return job.status === "failed"
    if (filter === "all") return true
    const files = job.outputs.length
      ? job.outputs
      : job.steps.flatMap((s) => s.outputs)
    const video = files.length
      ? files.some(isVideo)
      : workflows.find((w) => w.id === job.workflow)?.output === "video"
    return filter === "video" ? video : !video
  })
  return (
    <div className="flex flex-col gap-5">
      <ToolGuide guide={IMAGE_GUIDE} />
      <PromptAssistant characters={characters} />
      <Panel
        title="Connection"
        action={
          <button
            type="button"
            className={PILL}
            onClick={() => void loadStatus()}
          >
            Refresh
          </button>
        }
      >
        {!connection ? (
          <p className="text-sm text-muted-foreground">Checking ComfyUI…</p>
        ) : connection.ok ? (
          <div className="flex flex-wrap gap-4 text-sm">
            <Badge tone="good">Connected</Badge>
            <span>ComfyUI {connection.comfyui ?? "?"}</span>
            {connection.devices?.map((d) => (
              <span key={d.name}>
                {d.name}: {(d.vramFree / GB).toFixed(1)} /{" "}
                {(d.vramTotal / GB).toFixed(1)} GB VRAM free
              </span>
            ))}
            <span>ffmpeg: {status.ffmpeg ?? "not found (video off)"}</span>
          </div>
        ) : (
          <p className="text-sm text-[#ff8a8a]">{connection.error}</p>
        )}
        <ul className="mt-2 space-y-1 text-sm">
          <HardwareNote hardware={status.hardware} />
        </ul>
      </Panel>

      {message ? (
        <p role="status" className="text-sm">
          {message}
        </p>
      ) : null}

      <Panel title="Generate">
        <form
          ref={formRef}
          className="flex flex-col gap-3"
          onSubmit={(e) => void submit(e, "submit")}
        >
          <div
            role="radiogroup"
            aria-label="Mode"
            className="flex flex-wrap gap-2"
          >
            {MODES.map((m) => (
              <button
                key={m.id}
                type="button"
                role="radio"
                aria-checked={mode === m.id}
                className={mode === m.id ? PRIMARY : PILL}
                onClick={() => pickMode(m.id)}
              >
                {m.label}
              </button>
            ))}
          </div>
          <ScenePresets
            presets={status.presets ?? []}
            formRef={formRef}
            onLoad={(preset) => {
              const wf = workflows.find((w) => w.id === preset.workflow)
              if (wf && wf.id !== workflowId) pickWorkflow(wf.id)
              pendingPreset.current = preset
              setPresetLoads((n) => n + 1)
            }}
            onChange={(m) => {
              setMessage(m)
              void loadJobs()
            }}
          />
          <Field label="Workflow">
            <select
              name="workflow"
              value={workflowId}
              onChange={(event) => pickWorkflow(event.target.value)}
              className={FIELD}
            >
              {workflows
                .filter((w) => modeOf(w) === mode)
                .map((w) => (
                  <option key={w.id} value={w.id}>
                    {w.label}
                  </option>
                ))}
            </select>
          </Field>
          {missing ? <p className="text-sm text-[#f5b94a]">{missing}</p> : null}
          <Field label={mode === "image" ? "Prompt" : "Scene prompt"}>
            <textarea name="prompt" required className={TEXTAREA} />
          </Field>
          <Field label="Negative prompt">
            {/* Each model's tuned negative (13.60): a generic default here
                used to replace e.g. RealVisXL's realism negative. */}
            <textarea
              key={workflow.id}
              name="negative"
              defaultValue={String(workflow.defaults.negative ?? "")}
              className={TEXTAREA}
            />
          </Field>
          {mode !== "image" ? <MotionFields /> : null}
          <Field label="Model">
            <ModelSelect
              key={workflow.id}
              name="model"
              options={models?.[workflow.modelSource]}
              fallback={String(workflow.defaults.model ?? "")}
              onChange={setModel}
            />
          </Field>
          <LoraAndLabel
            loras={models?.loras}
            library={library}
            target={target}
            wan22={workflow.id.startsWith("wan22")}
            characters={characters}
            faceDetailer={status.faceDetailer}
            video={workflow.output === "video"}
            smoother={status.smoother}
          />
          {workflow.needsImage && source ? (
            <div className="flex flex-wrap items-center gap-3">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={fileUrl(source.job, source.file)}
                alt="Image to animate"
                className="h-24 rounded-lg"
              />
              <input type="hidden" name="sourceJob" value={source.job} />
              <input type="hidden" name="sourceFile" value={source.file} />
              <span className="text-sm text-muted-foreground">
                Animating a generated image (its attestation carries over).
              </span>
              <button
                type="button"
                className={PILL}
                onClick={() => setSource(null)}
              >
                Upload an image instead
              </button>
            </div>
          ) : workflow.needsImage ? (
            <ImageUpload attestation={attestation} />
          ) : null}
          <Settings key={workflow.id} workflow={workflow} />
          <div>
            <button type="submit" disabled={busy} className={PRIMARY}>
              Queue job
            </button>
          </div>
        </form>
      </Panel>

      <ScenesPanel
        workflows={workflows}
        models={models}
        library={library}
        characters={characters}
        faceDetailer={status.faceDetailer}
        smoother={status.smoother}
        attestation={attestation}
        jobs={jobs}
        busy={busy}
        onSubmit={(e) => void submit(e, "scenes")}
      />
      <Panel title="Batch production (overnight)">
        <form
          className="flex flex-col gap-3"
          onSubmit={(e) => void submit(e, "batch")}
        >
          <p className="text-sm text-muted-foreground">
            One prompt per line; each line runs as several variations with
            different seeds, one job at a time on this PC. A failed variation is
            skipped and the rest carry on; Retry redoes only the failed ones.
            Ask the assistant for a list of prompts for your character.
          </p>
          <Field label="Workflow">
            <select
              name="workflow"
              value={batchWorkflowId}
              onChange={(event) => setBatchWorkflowId(event.target.value)}
              className={FIELD}
            >
              {workflows.map((w) => (
                <option key={w.id} value={w.id}>
                  {w.label}
                </option>
              ))}
            </select>
          </Field>
          {status.missing?.[batchWorkflow.id] ? (
            <p className="text-sm text-[#f5b94a]">
              {status.missing[batchWorkflow.id]}
            </p>
          ) : null}
          <Field label="Prompts (one per line)">
            <textarea name="prompts" required rows={5} className={TEXTAREA} />
          </Field>
          <Field label="Negative prompt">
            <textarea
              key={batchWorkflow.id}
              name="negative"
              defaultValue={String(batchWorkflow.defaults.negative ?? "")}
              className={TEXTAREA}
            />
          </Field>
          <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
            <Field label="Variations per prompt">
              <input
                name="variations"
                type="number"
                min={1}
                max={20}
                defaultValue="4"
                className={FIELD}
              />
            </Field>
            <Field label="Model">
              <ModelSelect
                key={batchWorkflow.id}
                name="model"
                options={models?.[batchWorkflow.modelSource]}
                fallback={String(batchWorkflow.defaults.model ?? "")}
              />
            </Field>
          </div>
          <LoraAndLabel
            loras={models?.loras}
            library={library}
            target={targetArchitecture(
              batchWorkflow,
              shownModel(batchWorkflow, models?.[batchWorkflow.modelSource])
            )}
            wan22={batchWorkflow.id.startsWith("wan22")}
            characters={characters}
            faceDetailer={status.faceDetailer}
            video={batchWorkflow.output === "video"}
            smoother={status.smoother}
          />
          {batchWorkflow.needsImage ? (
            <ImageUpload attestation={attestation} />
          ) : null}
          <Settings key={batchWorkflow.id} workflow={batchWorkflow} />
          <div>
            <button type="submit" disabled={busy} className={PRIMARY}>
              Queue batch
            </button>
          </div>
        </form>
      </Panel>

      <Panel title="Long-form builder">
        <form
          className="flex flex-col gap-3"
          onSubmit={(e) => void submit(e, "longform")}
        >
          <p className="text-sm text-muted-foreground">
            Clips of ~5 s: clip 1 from the prompt (or the start image), each
            next clip continues from the previous clip&apos;s last frame, then
            ffmpeg stitches them here (up to 240 clips, about 20 minutes).
            Quality comes first: long videos run for hours or days; finished
            clips are kept on cancel and retry.
          </p>
          <Field label="Prompts (one per clip; the last line repeats)">
            <textarea name="prompts" required className={TEXTAREA} />
          </Field>
          <MotionFields />
          <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
            <Field label="Clips">
              <input
                name="clips"
                type="number"
                min={1}
                max={240}
                defaultValue="6"
                className={FIELD}
              />
            </Field>
            <Field label="Crossfade (s, 0 = cut)">
              <input
                name="crossfade"
                type="number"
                step="0.25"
                min={0}
                max={2}
                defaultValue="0.5"
                className={FIELD}
              />
            </Field>
            <Field label="Video model">
              <select
                name="videoFamily"
                value={videoFamily}
                onChange={(e) =>
                  setVideoFamily(e.target.value as "wan22" | "h3" | "wan21")
                }
                className={FIELD}
              >
                <option value="wan22">Wan 2.2 (1080p, best tested)</option>
                <option value="h3">
                  MiniMax H3 (1080p, with sound; needs its model files)
                </option>
                <option value="wan21">Wan 2.1 (480p, fastest)</option>
              </select>
            </Field>
          </div>
          <LoraAndLabel
            loras={models?.loras}
            library={library}
            target={chainTarget}
            wan22={chainWorkflow.id.startsWith("wan22")}
            characters={characters}
            faceDetailer={status.faceDetailer}
            video
            smoother={status.smoother}
          />
          <ImageUpload attestation={attestation} />
          <Settings key={chainWorkflow.id} workflow={chainWorkflow} />
          <div>
            <button type="submit" disabled={busy} className={PRIMARY}>
              Queue long-form
            </button>
          </div>
        </form>
      </Panel>

      <LoraLibrary
        loras={models?.loras}
        library={library}
        post={post}
        onChange={(m) => {
          setMessage(m)
          void loadJobs()
        }}
      />

      <LoraTraining
        trainings={status.trainings ?? []}
        off={status.trainingOff}
        attestation={attestation}
        post={post}
        onChange={(m) => {
          setMessage(m)
          void loadJobs()
        }}
      />

      <Characters
        characters={characters}
        models={models}
        attestation={attestation}
        onChange={(m) => {
          setMessage(m)
          void loadStatus()
        }}
      />

      <Panel
        title="Queue and history"
        action={
          <div className="flex items-center gap-2">
            <button
              type="button"
              className={PILL}
              onClick={() =>
                void jobAction(status.queuePaused ? "queue-resume" : "queue-pause")
              }
              title="Running work finishes; nothing new starts while paused."
            >
              {status.queuePaused ? "Resume queue" : "Pause queue"}
            </button>
          <select
            value={filter}
            onChange={(e) => setFilter(e.target.value as Filter)}
            className={FIELD}
            aria-label="Show"
          >
            <option value="all">All jobs</option>
            <option value="video">Videos</option>
            <option value="image">Images</option>
            <option value="failed">Failed</option>
          </select>
          </div>
        }
      >
        {status.queuePaused ? (
          <p className="text-sm text-amber-300">
            Queue paused: the running job finishes, then nothing new starts
            until you resume.
          </p>
        ) : null}
        {status.exportDir ? (
          <p className="text-xs text-muted-foreground">
            Export copies outputs to {status.exportDir} under unique names;
            Download saves one file through the browser.
          </p>
        ) : null}
        {shownJobs.length === 0 ? (
          <p className="text-sm text-muted-foreground">
            {jobs.length ? "No jobs match this filter." : "No jobs yet."}
          </p>
        ) : (
          <ul className="flex flex-col gap-4">
            {shownJobs.map((job) => {
              const done = job.steps.filter((s) => s.status === "done").length
              const active = ["queued", "running", "stitching"].includes(
                job.status
              )
              // A long job shows its latest few outputs while it runs.
              const files =
                job.status === "done"
                  ? job.outputs
                  : job.steps.flatMap((s) => s.outputs).slice(-6)
              return (
                <li
                  key={job.id}
                  className="flex flex-col gap-2 border-b border-white/[0.06] pb-4"
                >
                  <div className="flex flex-wrap items-center gap-2 text-sm">
                    <Badge tone={tone(job.status)}>{job.status}</Badge>
                    <span className="font-medium">{job.workflow}</span>
                    <span className="text-muted-foreground">
                      {job.kind === "scenes"
                        ? `${job.steps.filter((s) => s.role !== "keyframe" && s.status === "done").length}/${job.scenes?.clips ?? 0} clips, ${job.steps.filter((s) => s.role === "keyframe" && s.status === "done").length}/${job.steps.filter((s) => s.role === "keyframe").length} keyframes`
                        : job.kind === "longform"
                          ? `clip ${done}/${job.steps.length}`
                          : job.kind === "batch"
                            ? `${done}/${job.steps.length} variations` +
                              (job.steps.some((s) => s.status === "failed")
                                ? `, ${job.steps.filter((s) => s.status === "failed").length} failed`
                                : "")
                            : `${done}/${job.steps.length}`}
                    </span>
                    <span className="text-muted-foreground">
                      seed {job.params.seed}
                    </span>
                    <span className="max-w-md truncate text-muted-foreground">
                      {job.params.prompt}
                    </span>
                    {job.attestation ? <Badge>attested</Badge> : null}
                    {job.source ? <Badge>animated output</Badge> : null}
                    {job.character ? <Badge>{job.character.name}</Badge> : null}
                    {job.labelVisible && job.labelDrawn === false ? (
                      <Badge tone="warn">no visible label</Badge>
                    ) : null}
                    {active ? (
                      <button
                        type="button"
                        className={PILL}
                        onClick={() => void jobAction("cancel", job.id)}
                      >
                        Cancel
                      </button>
                    ) : null}
                    {job.status === "queued" &&
                    job.steps.every((s) => s.status === "pending") ? (
                      <>
                        <button
                          type="button"
                          className={PILL}
                          onClick={() => void jobAction("move-up", job.id)}
                        >
                          Run sooner
                        </button>
                        <button
                          type="button"
                          className={PILL}
                          onClick={() => void jobAction("move-down", job.id)}
                        >
                          Run later
                        </button>
                      </>
                    ) : null}
                    {job.status === "failed" || job.status === "canceled" ? (
                      <button
                        type="button"
                        className={PILL}
                        onClick={() => void jobAction("retry", job.id)}
                      >
                        Retry
                      </button>
                    ) : null}
                    {job.status === "done" ? (
                      <button
                        type="button"
                        className={PILL}
                        onClick={() => void jobAction("export", job.id)}
                      >
                        Export
                      </button>
                    ) : null}
                  </div>
                  {active ? <Progress job={job} /> : null}
                  {job.warnings?.map((w) => (
                    <p key={w} className="text-xs text-[#f5b94a]">
                      {w}
                    </p>
                  ))}
                  {job.error ? (
                    <p className="text-sm text-[#ff8a8a]">{job.error}</p>
                  ) : null}
                  {files.length ? (
                    <div className="flex flex-wrap gap-3">
                      {files.map((name) => (
                        <figure key={name} className="flex flex-col gap-1">
                          {isVideo(name) ? (
                            <video
                              src={fileUrl(job.id, name)}
                              controls
                              preload="metadata"
                              className="h-40 rounded-lg"
                            />
                          ) : (
                            // eslint-disable-next-line @next/next/no-img-element
                            <img
                              src={fileUrl(job.id, name)}
                              alt="AI-generated output"
                              className="h-40 rounded-lg"
                            />
                          )}
                          <figcaption className="flex gap-2">
                            <a
                              href={fileUrl(job.id, name, true)}
                              className={`${PILL} h-7`}
                              download
                            >
                              Download
                            </a>
                            {!isVideo(name) && job.status === "done" ? (
                              <button
                                type="button"
                                className={`${PILL} h-7`}
                                onClick={() => animate(job.id, name)}
                              >
                                Animate
                              </button>
                            ) : null}
                          </figcaption>
                        </figure>
                      ))}
                    </div>
                  ) : null}
                </li>
              )
            })}
          </ul>
        )}
      </Panel>
    </div>
  )
}
