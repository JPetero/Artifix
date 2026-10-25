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
import { ToolGuide } from "./tool-guide"
import { MOVIE_GUIDE } from "./tool-guides"

/** The /admin/movies client (decision 13.43): input, plan, preview, jobs. */

const API = "/api/admin/movies"

type Scene = {
  id: string
  prompt: string
  duration: number
  camera: string
  narration: string
}

type ShotModel = {
  id: string
  label: string
  local: boolean
  range: {
    min: number
    max: number
    step: number
    values?: number[]
    fixed?: boolean
  }
  resolutions: string[]
  defaultResolution: string | null
  aspects: string[]
  startFrame: boolean
  references: number
}

type Preview = {
  clips: number
  seconds: number
  credits: number
  usd: number
  unpriced: number
  narrationLines: number
  estimatedMinutes: number
  inputs: { start: string; references: boolean }[]
}

type Job = {
  id: string
  status: string
  planner: string
  input: {
    idea: string
    modelId: string
    aspect: string
    targetSeconds: number
  }
  scenes: Scene[]
  shots: Record<string, { status: string; error?: string }>
  progress: { shots: number; total: number }
  preview: Preview | null
  outputs: string[]
  error?: string
  createdAt: string
}

type Setup = {
  ffmpeg: string | null
  planner: "openai" | "heuristic"
  elevenlabs: boolean
  localGpu: boolean
  /** No paid API (decision 13.44): Local GPU shots, Piper voices, your music. */
  localOnly: boolean
  voices: string[]
  music: string[]
  voicesDir: string
  musicDir: string
  hardware?: HardwareInfo
}

const WORKING = ["queued", "shots", "audio", "assembling"]

function tone(status: string) {
  if (status === "done") return "good" as const
  if (status === "failed") return "bad" as const
  if (status === "canceled" || status === "draft") return "neutral" as const
  return "info" as const
}

const fileUrl = (job: string, name: string, download = false) =>
  `${API}/file?job=${job}&name=${encodeURIComponent(name)}${download ? "&download=1" : ""}`

async function post(body: Record<string, unknown>): Promise<string | null> {
  const response = await fetch(API, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  })
  if (response.ok) return null
  const data = (await response.json().catch(() => ({}))) as { error?: string }
  return data.error ?? `Request failed (${response.status}).`
}

export function MovieStudio({ disclaimer }: { disclaimer: string }) {
  const [jobs, setJobs] = useState<Job[]>([])
  const [models, setModels] = useState<ShotModel[]>([])
  const [images, setImages] = useState<{ url: string; name: string }[]>([])
  const [setup, setSetup] = useState<Setup | null>(null)
  const [voices, setVoices] = useState<{ value: string; label: string }[]>([])
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [form, setForm] = useState({
    idea: "",
    style: "",
    targetMinutes: 1,
    aspect: "16:9",
    modelId: "",
    resolution: "",
    references: [] as string[],
    lastFrame: true,
    crossfade: 0.5,
    music: false,
    narration: false,
    voiceId: "",
    musicFile: "",
    captions: false,
  })
  const set = <K extends keyof typeof form>(key: K, value: (typeof form)[K]) =>
    setForm((f) => ({ ...f, [key]: value }))

  const load = useCallback(async () => {
    const response = await fetch(API, { cache: "no-store" })
    const data = (await response.json()) as {
      jobs?: Job[]
      models?: ShotModel[]
      images?: { url: string; name: string }[]
      setup?: Setup
      error?: string
    }
    if (!response.ok) return setError(data.error ?? "Could not load jobs.")
    setJobs(data.jobs ?? [])
    setModels(data.models ?? [])
    setImages(data.images ?? [])
    setSetup(data.setup ?? null)
  }, [])

  useEffect(() => {
    // Initial fetch from an effect is the intended pattern here.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load()
  }, [load])
  const active = jobs.some((j) => WORKING.includes(j.status))
  useEffect(() => {
    if (!active) return
    const timer = setInterval(() => void load(), 4000)
    return () => clearInterval(timer)
  }, [active, load])
  useEffect(() => {
    if (!form.narration || setup?.localOnly || !setup?.elevenlabs) return
    if (voices.length) return
    void fetch("/api/lookups/elevenlabs-voices")
      .then((r) => r.json())
      .then((d: { options?: { value: string; label: string }[] }) =>
        setVoices(d.options ?? [])
      )
      .catch(() => setVoices([]))
  }, [form.narration, setup?.localOnly, setup?.elevenlabs, voices.length])

  const model = models.find((m) => m.id === form.modelId) ?? models[0]

  async function plan() {
    if (!model) return setError("No enabled video model.")
    setError(null)
    setBusy(true)
    try {
      const failure = await post({ action: "plan", ...form, modelId: model.id })
      if (failure) setError(failure)
      await load()
    } finally {
      setBusy(false)
    }
  }

  async function act(body: Record<string, unknown>) {
    setError(null)
    const failure = await post(body)
    if (failure) setError(failure)
    await load()
  }

  return (
    <div className="flex flex-col gap-5">
      <ToolGuide guide={MOVIE_GUIDE} />
      <Panel title="Setup">
        <ul className="flex flex-col gap-1 text-sm">
          {setup?.localOnly ? (
            <li>
              Mode: local only. Shots on your GPU, Piper voices and your own
              music; no credits, tokens or paid APIs.
            </li>
          ) : null}
          <HardwareNote hardware={setup?.hardware} />
          <li>ffmpeg: {setup?.ffmpeg ?? "missing (assembly needs it)"}</li>
          <li>
            Planner:{" "}
            {setup?.planner === "openai" ? "OpenAI" : "local heuristic (free)"}
          </li>
          {setup?.localOnly ? (
            <>
              <li>
                Voices: {setup.voices.length || "none"} installed in{" "}
                <code className="break-all">{setup.voicesDir}</code>
              </li>
              <li>
                Music: {setup.music.length || "no"} files in{" "}
                <code className="break-all">{setup.musicDir}</code> (add tracks
                you have rights to)
              </li>
            </>
          ) : (
            <li>
              ElevenLabs:{" "}
              {setup?.elevenlabs
                ? "configured"
                : "not configured (no narration or music)"}
            </li>
          )}
          <li>
            Local GPU:{" "}
            {setup?.localGpu
              ? "LOCAL_GPU_URL set"
              : setup?.localOnly
                ? "off: set LOCAL_GPU_URL to shoot (local only)"
                : "off"}
          </li>
        </ul>
      </Panel>

      <Panel title="New movie">
        <div className="flex flex-col gap-3 text-sm">
          <label className="flex flex-col gap-1">
            Idea or logline
            <textarea
              className={TEXTAREA}
              rows={3}
              maxLength={2000}
              value={form.idea}
              onChange={(e) => set("idea", e.target.value)}
            />
          </label>
          <label className="flex flex-col gap-1">
            Style (optional)
            <input
              className={FIELD}
              maxLength={300}
              value={form.style}
              placeholder="e.g. 35mm film, warm dusk light, Studio-style animation"
              onChange={(e) => set("style", e.target.value)}
            />
          </label>
          <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
            <label className="flex flex-col gap-1">
              Length (minutes)
              <input
                className={FIELD}
                type="number"
                min={0.25}
                max={60}
                step={0.25}
                value={form.targetMinutes}
                onChange={(e) => set("targetMinutes", Number(e.target.value))}
              />
            </label>
            <label className="flex flex-col gap-1">
              Aspect
              <select
                className={FIELD}
                value={form.aspect}
                onChange={(e) => set("aspect", e.target.value)}
              >
                <option value="16:9">16:9</option>
                <option value="9:16">9:16</option>
              </select>
            </label>
            <label className="flex flex-col gap-1">
              Shot model
              <select
                className={FIELD}
                value={model?.id ?? ""}
                onChange={(e) => set("modelId", e.target.value)}
              >
                {models.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.label}
                  </option>
                ))}
              </select>
            </label>
            <label className="flex flex-col gap-1">
              Quality
              <select
                className={FIELD}
                value={form.resolution || model?.defaultResolution || ""}
                onChange={(e) => set("resolution", e.target.value)}
              >
                {(model?.resolutions.length
                  ? model.resolutions
                  : ["default"]
                ).map((r) => (
                  <option key={r} value={r === "default" ? "" : r}>
                    {r}
                  </option>
                ))}
              </select>
            </label>
          </div>
          {model ? (
            <p className="text-muted-foreground">
              Shots{" "}
              {model.range.fixed
                ? `about ${model.range.min} s each`
                : model.range.values
                  ? `of ${model.range.values.join(" / ")} s`
                  : `of ${model.range.min}–${model.range.max} s`}
              .{" "}
              {model.startFrame
                ? "Continues from the previous shot's last frame."
                : "No start-frame continuation."}{" "}
              {model.references ? "Takes reference images." : ""}
            </p>
          ) : null}
          {model && !model.local && images.length ? (
            <fieldset className="flex flex-col gap-1">
              <legend>
                Style / character references (library uploads, up to 4)
              </legend>
              <div className="flex flex-wrap gap-2">
                {images.map((img) => {
                  const on = form.references.includes(img.url)
                  return (
                    <button
                      key={img.url}
                      type="button"
                      title={img.name}
                      aria-pressed={on}
                      className={`overflow-hidden rounded-md border-2 ${on ? "border-white" : "border-transparent"}`}
                      onClick={() =>
                        set(
                          "references",
                          on
                            ? form.references.filter((u) => u !== img.url)
                            : [...form.references, img.url].slice(0, 4)
                        )
                      }
                    >
                      {/* Library thumbnails are the admin's own media. */}
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img
                        src={img.url}
                        alt={img.name}
                        className="size-16 object-cover"
                      />
                    </button>
                  )
                })}
              </div>
            </fieldset>
          ) : null}
          <div className="flex flex-wrap gap-4">
            <label className="flex items-center gap-2">
              <input
                type="checkbox"
                checked={form.lastFrame}
                onChange={(e) => set("lastFrame", e.target.checked)}
              />
              Last-frame continuation
            </label>
            <label className="flex items-center gap-2">
              Crossfade (s)
              <input
                className={`${FIELD} w-20`}
                type="number"
                min={0}
                max={1}
                step={0.25}
                value={form.crossfade}
                onChange={(e) => set("crossfade", Number(e.target.value))}
              />
            </label>
            <label className="flex items-center gap-2">
              <input
                type="checkbox"
                checked={form.music}
                onChange={(e) => set("music", e.target.checked)}
              />
              Music
            </label>
            {form.music && setup?.localOnly ? (
              <select
                className={FIELD}
                value={form.musicFile}
                onChange={(e) => set("musicFile", e.target.value)}
              >
                <option value="">Pick a music file</option>
                {setup.music.map((name) => (
                  <option key={name} value={name}>
                    {name}
                  </option>
                ))}
              </select>
            ) : null}
            <label className="flex items-center gap-2">
              <input
                type="checkbox"
                checked={form.narration}
                onChange={(e) => set("narration", e.target.checked)}
              />
              Narration
            </label>
            {form.narration ? (
              <select
                className={FIELD}
                value={form.voiceId}
                onChange={(e) => set("voiceId", e.target.value)}
              >
                <option value="">Pick a voice</option>
                {(setup?.localOnly
                  ? setup.voices.map((name) => ({ value: name, label: name }))
                  : voices
                ).map((v) => (
                  <option key={v.value} value={v.value}>
                    {v.label}
                  </option>
                ))}
              </select>
            ) : null}
            <label className="flex items-center gap-2">
              <input
                type="checkbox"
                checked={form.captions}
                onChange={(e) => set("captions", e.target.checked)}
              />
              Burned captions (narration text)
            </label>
          </div>
          <div>
            <button
              type="button"
              className={PRIMARY}
              disabled={busy}
              onClick={() => void plan()}
            >
              {busy ? "Planning…" : "Plan scenes"}
            </button>
          </div>
          {error ? <p className="text-[#ff8a8a]">{error}</p> : null}
        </div>
      </Panel>

      <Panel title="Movies">
        {jobs.length === 0 ? (
          <p className="text-sm text-muted-foreground">No movies yet.</p>
        ) : (
          <ul className="flex flex-col gap-4">
            {jobs.map((job) => (
              <MovieCard
                key={job.id}
                job={job}
                act={act}
                disclaimer={disclaimer}
              />
            ))}
          </ul>
        )}
      </Panel>
    </div>
  )
}

function MovieCard({
  job,
  act,
  disclaimer,
}: {
  job: Job
  act: (body: Record<string, unknown>) => Promise<void>
  disclaimer: string
}) {
  const [edited, setEdited] = useState<Scene[] | null>(null)
  const [accepted, setAccepted] = useState(false)
  const scenes = edited ?? job.scenes
  const draft = job.status === "draft"
  const edit = (index: number, patch: Partial<Scene>) =>
    setEdited(scenes.map((s, i) => (i === index ? { ...s, ...patch } : s)))
  const move = (index: number, by: number) => {
    const next = [...scenes]
    const [item] = next.splice(index, 1)
    next.splice(Math.max(0, Math.min(next.length, index + by)), 0, item!)
    setEdited(next)
  }
  const p = job.preview
  return (
    <li className="flex flex-col gap-3 rounded-xl bg-white/[0.03] p-3 text-sm">
      <div className="flex flex-wrap items-center gap-2">
        <Badge tone={tone(job.status)}>
          {job.status}
          {WORKING.includes(job.status)
            ? ` ${job.progress.shots}/${job.progress.total}`
            : ""}
        </Badge>
        <span className="font-medium">{job.input.idea.slice(0, 80)}</span>
        <span className="text-muted-foreground">
          {job.input.modelId} · {job.input.aspect} · planner {job.planner}
        </span>
        {WORKING.includes(job.status) ? (
          <button
            type="button"
            className={PILL}
            onClick={() => void act({ action: "cancel", id: job.id })}
          >
            Stop
          </button>
        ) : null}
        {job.status === "failed" || job.status === "canceled" ? (
          <button
            type="button"
            className={PILL}
            onClick={() => void act({ action: "retry", id: job.id })}
          >
            Resume
          </button>
        ) : null}
      </div>
      {job.error ? <p className="text-[#ff8a8a]">{job.error}</p> : null}
      {job.outputs.includes("movie.mp4") ? (
        <div className="flex flex-col gap-2">
          <video
            src={fileUrl(job.id, "movie.mp4")}
            controls
            className="max-h-[420px] w-full rounded-lg bg-black"
          />
          <a className={PILL} href={fileUrl(job.id, "movie.mp4", true)}>
            Download MP4
          </a>
        </div>
      ) : null}
      <ol className="flex flex-col gap-2">
        {scenes.map((scene, index) => (
          <li
            key={`${scene.id}-${index}`}
            className="flex flex-col gap-1 rounded-lg bg-white/[0.03] p-2"
          >
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-mono text-xs">#{index + 1}</span>
              {job.shots[scene.id] ? (
                <Badge
                  tone={
                    job.shots[scene.id]!.status === "done"
                      ? "good"
                      : job.shots[scene.id]!.status === "failed"
                        ? "bad"
                        : "info"
                  }
                >
                  {job.shots[scene.id]!.status}
                </Badge>
              ) : null}
              {p?.inputs[index] && p.inputs[index]!.start !== "none" ? (
                <span className="text-xs text-muted-foreground">
                  start:{" "}
                  {p.inputs[index]!.start === "previous"
                    ? "last frame"
                    : "reference"}
                </span>
              ) : null}
              {draft ? (
                <span className="ml-auto flex gap-1">
                  <button
                    type="button"
                    className={PILL}
                    onClick={() => move(index, -1)}
                  >
                    Up
                  </button>
                  <button
                    type="button"
                    className={PILL}
                    onClick={() => move(index, 1)}
                  >
                    Down
                  </button>
                  <button
                    type="button"
                    className={PILL}
                    onClick={() =>
                      setEdited(scenes.filter((_, i) => i !== index))
                    }
                  >
                    Delete
                  </button>
                </span>
              ) : null}
            </div>
            {draft ? (
              <>
                <textarea
                  className={TEXTAREA}
                  rows={2}
                  value={scene.prompt}
                  onChange={(e) => edit(index, { prompt: e.target.value })}
                />
                <div className="grid grid-cols-1 gap-2 md:grid-cols-[6rem_1fr_1fr]">
                  <input
                    className={FIELD}
                    type="number"
                    aria-label="Duration in seconds"
                    value={scene.duration}
                    onChange={(e) =>
                      edit(index, { duration: Number(e.target.value) })
                    }
                  />
                  <input
                    className={FIELD}
                    aria-label="Camera notes"
                    placeholder="Camera"
                    value={scene.camera}
                    onChange={(e) => edit(index, { camera: e.target.value })}
                  />
                  <input
                    className={FIELD}
                    aria-label="Narration line"
                    placeholder="Narration"
                    value={scene.narration}
                    onChange={(e) => edit(index, { narration: e.target.value })}
                  />
                </div>
              </>
            ) : (
              <p>
                {scene.prompt}{" "}
                <span className="text-muted-foreground">
                  ({scene.duration} s)
                </span>
                {job.shots[scene.id]?.error ? (
                  <span className="block text-[#ff8a8a]">
                    {job.shots[scene.id]!.error}
                  </span>
                ) : null}
              </p>
            )}
          </li>
        ))}
      </ol>
      {p ? (
        <div className="flex flex-col gap-1 rounded-lg bg-white/[0.03] p-2">
          {job.input.modelId.startsWith("local-") ? (
            <>
              <p>
                {p.clips} clips · {Math.round(p.seconds)} s · free: renders on
                this PC · about {p.estimatedMinutes} min
              </p>
              {edited ? (
                <p className="text-muted-foreground">
                  Save the plan to refresh the numbers.
                </p>
              ) : null}
            </>
          ) : (
            <>
              <p>
                {p.clips} clips · {Math.round(p.seconds)} s · list cost{" "}
                {p.credits.toLocaleString()} credits (≈ ${p.usd.toFixed(2)}{" "}
                provider bill)
                {p.unpriced ? ` · ${p.unpriced} item(s) without a price` : ""} ·
                about {p.estimatedMinutes} min
              </p>
              <p className="text-muted-foreground">
                Admin runs are waived; the cost is the provider bill estimate.
                {edited ? " Save the plan to refresh the numbers." : ""}
              </p>
            </>
          )}
        </div>
      ) : null}
      {draft ? (
        <div className="flex flex-col gap-2">
          <label className="flex items-start gap-2">
            <input
              type="checkbox"
              checked={accepted}
              onChange={(e) => setAccepted(e.target.checked)}
            />
            {disclaimer}
          </label>
          <div className="flex gap-2">
            <button
              type="button"
              className={PILL}
              disabled={!edited}
              onClick={() =>
                void act({ action: "save", id: job.id, scenes }).then(() =>
                  setEdited(null)
                )
              }
            >
              Save plan
            </button>
            <button
              type="button"
              className={PRIMARY}
              disabled={!accepted || scenes.length === 0}
              onClick={() =>
                void act({
                  action: "render",
                  id: job.id,
                  scenes,
                  disclaimer: accepted,
                }).then(() => setEdited(null))
              }
            >
              Generate movie
            </button>
          </div>
        </div>
      ) : null}
    </li>
  )
}
