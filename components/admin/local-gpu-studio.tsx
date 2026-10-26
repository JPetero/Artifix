"use client"

import { useCallback, useEffect, useState } from "react"

import {
  Badge,
  FIELD,
  Panel,
  PILL,
  PRIMARY,
  TEXTAREA,
} from "@/components/admin/admin-ui"
import { HardwareNote, type HardwareInfo } from "./hardware-note"
import { PromptAssistant } from "./prompt-assistant"
import { ToolGuide } from "./tool-guide"
import { IMAGE_GUIDE } from "./tool-guides"

/** The /admin/local-gpu client: connection, generator, long-form, queue. */

export type StudioWorkflow = {
  id: string
  label: string
  output: "image" | "video"
  modelSource: "checkpoints" | "unets" | "gguf"
  needsImage: boolean
  defaults: Record<string, unknown>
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
  characters?: CharacterSummary[]
}

type Job = {
  id: string
  kind: "single" | "longform" | "batch"
  workflow: string
  status: string
  error?: string
  outputs: string[]
  labelVisible: boolean
  labelDrawn?: boolean
  attestation?: { acceptedAt: string }
  character?: { name: string }
  params: { prompt: string }
  steps: { index: number; status: string; outputs: string[] }[]
  createdAt: string
}

const API = "/api/admin/local-gpu"
const GB = 1024 ** 3

function fileUrl(job: string, name: string) {
  return `${API}/file?${new URLSearchParams({ job, name })}`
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
}: {
  name: string
  options: string[] | undefined
  fallback: string
}) {
  if (!options?.length)
    return <input name={name} defaultValue={fallback} className={FIELD} />
  return (
    <select
      name={name}
      defaultValue={options.includes(fallback) ? fallback : options[0]}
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
}

function LoraAndLabel({
  loras,
  characters,
  faceDetailer,
}: {
  loras: string[] | undefined
  characters: CharacterSummary[]
  faceDetailer: boolean | undefined
}) {
  return (
    <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
      <Field label="Character preset">
        <select name="character" defaultValue="" className={FIELD}>
          <option value="">None</option>
          {characters.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name}
            </option>
          ))}
        </select>
      </Field>
      <Field label="LoRA (character consistency)">
        <select name="lora" defaultValue="" className={FIELD}>
          <option value="">None</option>
          {(loras ?? []).map((lora) => (
            <option key={lora}>{lora}</option>
          ))}
        </select>
      </Field>
      <Field label="LoRA strength">
        <input
          name="loraStrength"
          type="number"
          step="0.05"
          defaultValue="0.8"
          className={FIELD}
        />
      </Field>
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
          to any workflow (model and LoRAs only within the same model family).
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

export function LocalGpuStudio({
  workflows,
  attestation,
}: {
  workflows: StudioWorkflow[]
  attestation: string
}) {
  const [status, setStatus] = useState<Status>({})
  const [jobs, setJobs] = useState<Job[]>([])
  const [workflowId, setWorkflowId] = useState(workflows[0]!.id)
  const [batchWorkflowId, setBatchWorkflowId] = useState(
    (workflows.find((w) => w.id === "z-image") ?? workflows[0]!).id
  )
  const batchWorkflow =
    workflows.find((w) => w.id === batchWorkflowId) ?? workflows[0]!
  const [message, setMessage] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const workflow = workflows.find((w) => w.id === workflowId) ?? workflows[0]!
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
    const body = (await response.json()) as { jobs: Job[] }
    setJobs(body.jobs)
  }, [])

  useEffect(() => {
    // Initial fetch from an effect is the intended pattern here.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void loadStatus()
    const timer = setInterval(() => void loadJobs(), 4000)
    return () => clearInterval(timer)
  }, [loadStatus, loadJobs])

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
    const error = await post(form)
    setBusy(false)
    setMessage(error ?? "Queued.")
    if (!error) void loadJobs()
  }

  async function jobAction(action: "cancel" | "retry", id: string) {
    const form = new FormData()
    form.set("action", action)
    form.set("id", id)
    setMessage(await post(form))
    void loadJobs()
  }

  const models = status.models
  const connection = status.connection
  const missing = status.missing?.[workflow.id]
  const characters = status.characters ?? []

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
          className="flex flex-col gap-3"
          onSubmit={(e) => void submit(e, "submit")}
        >
          <Field label="Workflow">
            <select
              name="workflow"
              value={workflowId}
              onChange={(event) => setWorkflowId(event.target.value)}
              className={FIELD}
            >
              {workflows.map((w) => (
                <option key={w.id} value={w.id}>
                  {w.label}
                </option>
              ))}
            </select>
          </Field>
          {missing ? <p className="text-sm text-[#f5b94a]">{missing}</p> : null}
          <Field label="Prompt">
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
          <Field label="Model">
            <ModelSelect
              key={workflow.id}
              name="model"
              options={models?.[workflow.modelSource]}
              fallback={String(workflow.defaults.model ?? "")}
            />
          </Field>
          <LoraAndLabel
            loras={models?.loras}
            characters={characters}
            faceDetailer={status.faceDetailer}
          />
          {workflow.needsImage ? (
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
            characters={characters}
            faceDetailer={status.faceDetailer}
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
            characters={characters}
            faceDetailer={status.faceDetailer}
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

      <Characters
        characters={characters}
        models={models}
        attestation={attestation}
        onChange={(m) => {
          setMessage(m)
          void loadStatus()
        }}
      />

      <Panel title="Queue and results">
        {jobs.length === 0 ? (
          <p className="text-sm text-muted-foreground">No jobs yet.</p>
        ) : (
          <ul className="flex flex-col gap-4">
            {jobs.map((job) => {
              const done = job.steps.filter((s) => s.status === "done").length
              const active = ["queued", "running", "stitching"].includes(
                job.status
              )
              const files =
                job.status === "done"
                  ? job.outputs
                  : job.steps.flatMap((s) => s.outputs)
              return (
                <li
                  key={job.id}
                  className="flex flex-col gap-2 border-b border-white/[0.06] pb-4"
                >
                  <div className="flex flex-wrap items-center gap-2 text-sm">
                    <Badge tone={tone(job.status)}>{job.status}</Badge>
                    <span className="font-medium">{job.workflow}</span>
                    <span className="text-muted-foreground">
                      {job.kind === "longform"
                        ? `clip ${done}/${job.steps.length}`
                        : job.kind === "batch"
                          ? `${done}/${job.steps.length} variations` +
                            (job.steps.some((s) => s.status === "failed")
                              ? `, ${job.steps.filter((s) => s.status === "failed").length} failed`
                              : "")
                          : `${done}/${job.steps.length}`}
                    </span>
                    <span className="truncate text-muted-foreground">
                      {job.params.prompt}
                    </span>
                    {job.attestation ? <Badge>attested</Badge> : null}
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
                    {job.status === "failed" || job.status === "canceled" ? (
                      <button
                        type="button"
                        className={PILL}
                        onClick={() => void jobAction("retry", job.id)}
                      >
                        Retry
                      </button>
                    ) : null}
                  </div>
                  {job.error ? (
                    <p className="text-sm text-[#ff8a8a]">{job.error}</p>
                  ) : null}
                  {files.length ? (
                    <div className="flex flex-wrap gap-2">
                      {files.map((name) =>
                        name.endsWith(".mp4") ? (
                          <video
                            key={name}
                            src={fileUrl(job.id, name)}
                            controls
                            className="h-40 rounded-lg"
                          />
                        ) : (
                          // eslint-disable-next-line @next/next/no-img-element
                          <img
                            key={name}
                            src={fileUrl(job.id, name)}
                            alt="AI-generated output"
                            className="h-40 rounded-lg"
                          />
                        )
                      )}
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
