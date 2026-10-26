"use client"

import { useCallback, useEffect, useState } from "react"

import { Badge, FIELD, Panel, PILL, PRIMARY } from "@/components/admin/admin-ui"
import { HardwareNote, type HardwareInfo } from "./hardware-note"
import { ToolGuide } from "./tool-guide"
import { CLIPPER_GUIDE } from "./tool-guides"

/** The /admin/clipper client (decision 13.42): source, setup, jobs, clips. */

const API = "/api/admin/clipper"

type Clip = {
  id: string
  start: number
  end: number
  score: number
  reason: string
  title: string
  hashtags: string[]
}

type Job = {
  id: string
  status: string
  source: { kind: string; name: string }
  planner?: string
  probe?: { duration: number; width: number; height: number }
  transcript: { language: string; words: number } | null
  clips: Clip[]
  render?: { clipIds: string[]; done: string[] }
  outputs: string[]
  error?: string
  createdAt: string
}

type Setup = {
  ffmpeg: string | null
  whisper:
    { ok: true; version: string; cuda: boolean } | { ok: false; error: string }
  planner: "openai" | "heuristic"
  model: string
  hardware?: HardwareInfo
}

const WORKING = [
  "queued",
  "downloading",
  "transcribing",
  "planning",
  "rendering",
]

function tone(status: string) {
  if (status === "done" || status === "ready") return "good" as const
  if (status === "failed") return "bad" as const
  if (status === "canceled") return "neutral" as const
  return "info" as const
}

const fileUrl = (job: string, name: string, download = false) =>
  `/api/admin/clipper/file?job=${job}&name=${encodeURIComponent(name)}${download ? "&download=1" : ""}`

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

export function ClipperStudio({
  rights,
  blocked,
}: {
  rights: string
  blocked: string
}) {
  const [jobs, setJobs] = useState<Job[]>([])
  const [setup, setSetup] = useState<Setup | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [file, setFile] = useState<File | null>(null)
  const [url, setUrl] = useState("")
  const [attested, setAttested] = useState(false)
  const [count, setCount] = useState(10)
  const [minSeconds, setMinSeconds] = useState(20)
  const [maxSeconds, setMaxSeconds] = useState(60)

  const load = useCallback(async () => {
    const response = await fetch(API, { cache: "no-store" })
    const data = (await response.json()) as {
      jobs?: Job[]
      setup?: Setup
      error?: string
    }
    if (!response.ok) return setError(data.error ?? "Could not load jobs.")
    setJobs(data.jobs ?? [])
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
    const timer = setInterval(() => void load(), 3000)
    return () => clearInterval(timer)
  }, [active, load])

  async function submit() {
    setError(null)
    if (!attested) return setError(`Confirm: ${rights}`)
    setBusy(true)
    try {
      const options = { count, minSeconds, maxSeconds }
      if (file) {
        const response = await fetch(`${API}/upload`, {
          method: "POST",
          headers: {
            "Content-Type": file.type || "video/mp4",
            "X-File-Name": encodeURIComponent(file.name),
            "X-Rights": "yes",
            "X-Plan": JSON.stringify(options),
          },
          body: file,
        })
        if (!response.ok) {
          const data = (await response.json().catch(() => ({}))) as {
            error?: string
          }
          return setError(data.error ?? "The upload failed.")
        }
        setFile(null)
      } else {
        if (!url.trim()) return setError("Pick a file or paste a link.")
        const failed = await post({
          action: "link",
          url,
          rights: true,
          options,
        })
        if (failed) return setError(failed)
        setUrl("")
      }
      await load()
    } finally {
      setBusy(false)
    }
  }

  async function act(body: Record<string, unknown>) {
    setError(null)
    const failed = await post(body)
    if (failed) setError(failed)
    await load()
  }

  return (
    <div className="flex flex-col gap-5">
      <ToolGuide guide={CLIPPER_GUIDE} />
      <Panel title="Setup">
        {setup ? (
          <ul className="space-y-1 text-sm">
            <HardwareNote hardware={setup.hardware} />
            <li>
              ffmpeg:{" "}
              {setup.ffmpeg ? (
                <Badge tone="good">{setup.ffmpeg}</Badge>
              ) : (
                <Badge tone="bad">
                  missing: install ffmpeg or set LOCAL_GPU_FFMPEG
                </Badge>
              )}
            </li>
            <li>
              faster-whisper:{" "}
              {setup.whisper.ok ? (
                <Badge tone="good">
                  {setup.whisper.version} ·{" "}
                  {setup.whisper.cuda ? "CUDA" : "CPU"} · {setup.model}
                </Badge>
              ) : (
                <span className="text-[#f5b94a]">
                  not found. Run <code>pip install faster-whisper</code> and set
                  LOCAL_CLIPPER_PYTHON (docs/local-gpu.md &ldquo;Local AI
                  clipper&rdquo;).
                </span>
              )}
            </li>
            <li>
              Highlights:{" "}
              <Badge tone="info">
                {setup.planner === "openai"
                  ? "OpenAI edit plan (transcript text only)"
                  : "local heuristic (free, runs on this PC)"}
              </Badge>
            </li>
          </ul>
        ) : (
          <p className="text-sm text-muted-foreground">Checking…</p>
        )}
      </Panel>

      <Panel title="Source">
        <div className="flex flex-col gap-3 text-sm">
          <label className="flex flex-col gap-1">
            Video file (MP4, MOV or WebM)
            <input
              type="file"
              accept="video/mp4,video/quicktime,video/webm"
              onChange={(e) => setFile(e.target.files?.[0] ?? null)}
            />
          </label>
          <label className="flex flex-col gap-1">
            or a direct video link, Google Drive or Dropbox share link
            <input
              className={FIELD}
              value={url}
              disabled={Boolean(file)}
              placeholder="https://drive.google.com/file/d/…"
              onChange={(e) => setUrl(e.target.value)}
            />
          </label>
          <p className="text-muted-foreground">
            YouTube, TikTok and Instagram links are refused. {blocked}
          </p>
          <div className="grid grid-cols-3 gap-3 md:max-w-md">
            <label className="flex flex-col gap-1">
              Clips
              <input
                className={FIELD}
                type="number"
                min={1}
                max={30}
                value={count}
                onChange={(e) => setCount(Number(e.target.value))}
              />
            </label>
            <label className="flex flex-col gap-1">
              Min s
              <input
                className={FIELD}
                type="number"
                min={15}
                max={90}
                value={minSeconds}
                onChange={(e) => setMinSeconds(Number(e.target.value))}
              />
            </label>
            <label className="flex flex-col gap-1">
              Max s
              <input
                className={FIELD}
                type="number"
                min={15}
                max={90}
                value={maxSeconds}
                onChange={(e) => setMaxSeconds(Number(e.target.value))}
              />
            </label>
          </div>
          <label className="flex items-center gap-2">
            <input
              type="checkbox"
              checked={attested}
              onChange={(e) => setAttested(e.target.checked)}
            />
            {rights}
          </label>
          <div>
            <button
              type="button"
              className={PRIMARY}
              disabled={busy}
              onClick={() => void submit()}
            >
              {busy ? "Sending…" : "Find clips"}
            </button>
          </div>
          {error ? <p className="text-[#ff8a8a]">{error}</p> : null}
        </div>
      </Panel>

      <Panel title="Jobs">
        {jobs.length === 0 ? (
          <p className="text-sm text-muted-foreground">No jobs yet.</p>
        ) : (
          <ul className="flex flex-col gap-4">
            {jobs.map((job) => (
              <JobCard key={job.id} job={job} act={act} />
            ))}
          </ul>
        )}
      </Panel>
    </div>
  )
}

function JobCard({
  job,
  act,
}: {
  job: Job
  act: (body: Record<string, unknown>) => Promise<void>
}) {
  const [chosen, setPicked] = useState<string[] | null>(null)
  const picked =
    chosen ?? job.render?.clipIds ?? job.clips.slice(0, 3).map((c) => c.id)
  const [times, setTimes] = useState<
    Record<string, { start: number; end: number }>
  >({})
  const [captions, setCaptions] = useState("bold")
  const [platform, setPlatform] = useState("tiktok")
  // "short-*": edited shorts (13.56); "plain-*": the clip as cut.
  const [look, setLook] = useState("short-focus")
  const [editTone, setEditTone] = useState("auto")
  const [music, setMusic] = useState("auto")
  const [fade, setFade] = useState(true)
  const canRender = job.status === "ready" || job.status === "done"
  const progress =
    job.status === "rendering" && job.render
      ? ` ${job.render.done.length}/${job.render.clipIds.length}`
      : ""

  const edits = Object.entries(times).map(([id, t]) => ({ id, ...t }))
  return (
    <li className="flex flex-col gap-3 rounded-xl bg-white/[0.03] p-3 text-sm">
      <div className="flex flex-wrap items-center gap-2">
        <Badge tone={tone(job.status)}>
          {job.status}
          {progress}
        </Badge>
        <span className="font-medium">{job.source.name}</span>
        {job.probe ? (
          <span className="text-muted-foreground">
            {Math.round(job.probe.duration)} s · {job.probe.width}×
            {job.probe.height}
          </span>
        ) : null}
        {job.planner ? <Badge>{job.planner}</Badge> : null}
        {[
          "queued",
          "downloading",
          "transcribing",
          "planning",
          "rendering",
        ].includes(job.status) ? (
          <button
            type="button"
            className={PILL}
            onClick={() => void act({ action: "cancel", id: job.id })}
          >
            Cancel
          </button>
        ) : null}
        {job.status === "failed" || job.status === "canceled" ? (
          <button
            type="button"
            className={PILL}
            onClick={() => void act({ action: "retry", id: job.id })}
          >
            Retry
          </button>
        ) : null}
        {job.outputs.includes("clips.zip") ? (
          <a className={PILL} href={fileUrl(job.id, "clips.zip", true)}>
            Download ZIP
          </a>
        ) : null}
      </div>
      {job.error ? <p className="text-[#ff8a8a]">{job.error}</p> : null}
      {job.clips.length ? (
        <ol className="flex flex-col gap-2">
          {job.clips.map((clip) => {
            const t = times[clip.id] ?? { start: clip.start, end: clip.end }
            const output = `clip-${clip.id}.mp4`
            return (
              <li
                key={clip.id}
                className="flex flex-col gap-1 rounded-lg bg-white/[0.03] p-2"
              >
                <label className="flex flex-wrap items-center gap-2">
                  <input
                    type="checkbox"
                    checked={picked.includes(clip.id)}
                    disabled={!canRender}
                    onChange={(e) =>
                      setPicked(
                        e.target.checked
                          ? [...picked, clip.id]
                          : picked.filter((x) => x !== clip.id)
                      )
                    }
                  />
                  <Badge tone="info">{clip.score}</Badge>
                  <span className="font-medium">{clip.title}</span>
                </label>
                <span className="text-muted-foreground">{clip.reason}</span>
                <span className="text-muted-foreground">
                  {clip.hashtags.join(" ")}
                </span>
                <div className="flex flex-wrap items-center gap-2">
                  <input
                    className={`${FIELD} w-24`}
                    type="number"
                    step={0.1}
                    value={t.start}
                    disabled={!canRender}
                    aria-label="Start (s)"
                    onChange={(e) =>
                      setTimes((x) => ({
                        ...x,
                        [clip.id]: { ...t, start: Number(e.target.value) },
                      }))
                    }
                  />
                  <span>to</span>
                  <input
                    className={`${FIELD} w-24`}
                    type="number"
                    step={0.1}
                    value={t.end}
                    disabled={!canRender}
                    aria-label="End (s)"
                    onChange={(e) =>
                      setTimes((x) => ({
                        ...x,
                        [clip.id]: { ...t, end: Number(e.target.value) },
                      }))
                    }
                  />
                  <span className="text-muted-foreground">
                    {(t.end - t.start).toFixed(1)} s
                  </span>
                  {job.outputs.includes(output) ? (
                    <>
                      <a
                        className={PILL}
                        href={fileUrl(job.id, output)}
                        target="_blank"
                        rel="noreferrer"
                      >
                        Play
                      </a>
                      <a className={PILL} href={fileUrl(job.id, output, true)}>
                        Download
                      </a>
                    </>
                  ) : null}
                </div>
              </li>
            )
          })}
        </ol>
      ) : null}
      {canRender && job.clips.length ? (
        <div className="flex flex-wrap items-center gap-2">
          <select
            className={FIELD}
            value={captions}
            onChange={(e) => setCaptions(e.target.value)}
            aria-label="Captions"
          >
            <option value="bold">Captions: Bold</option>
            <option value="boxed">Captions: Boxed</option>
            <option value="karaoke">Captions: Karaoke</option>
            <option value="none">No captions</option>
          </select>
          <select
            className={FIELD}
            value={platform}
            onChange={(e) => setPlatform(e.target.value)}
            aria-label="Platform safe zone"
          >
            <option value="tiktok">TikTok safe zone</option>
            <option value="reels">Reels safe zone</option>
            <option value="shorts">Shorts safe zone</option>
          </select>
          <select
            className={FIELD}
            value={look}
            onChange={(e) => setLook(e.target.value)}
            aria-label="Edit style"
          >
            <option value="short-focus">
              Edited short: hook, jump cuts, big square over blur
            </option>
            <option value="short-blur">
              Edited short: hook, jump cuts, full frame on blur
            </option>
            <option value="short-crop">
              Edited short: hook, jump cuts, 9:16 crop
            </option>
            <option value="plain-vertical">Plain cut, 9:16 crop</option>
            <option value="plain-original">Plain cut, original aspect</option>
          </select>
          {look.startsWith("short") ? (
            <>
              <select
                className={FIELD}
                value={editTone}
                onChange={(e) => setEditTone(e.target.value)}
                aria-label="Tone: transitions, effects and color"
              >
                <option value="auto">Tone: match each moment</option>
                <option value="hype">
                  Hype: slides, flashes, punchy color
                </option>
                <option value="funny">Funny: hard cuts, big zooms</option>
                <option value="emotional">
                  Emotional: dissolves, soft color
                </option>
                <option value="cinematic">Cinematic: fades, contrast</option>
              </select>
              <select
                className={FIELD}
                value={music}
                onChange={(e) => setMusic(e.target.value)}
                aria-label="Music"
              >
                <option value="auto">Music: match the tone</option>
                <option value="hype">Music: hype</option>
                <option value="chill">Music: chill</option>
                <option value="emotional">Music: emotional</option>
                <option value="cinematic">Music: cinematic</option>
                <option value="funny">Music: funny</option>
                <option value="none">No music</option>
              </select>
            </>
          ) : null}
          <label className="flex items-center gap-1">
            <input
              type="checkbox"
              checked={fade}
              onChange={(e) => setFade(e.target.checked)}
            />
            Fade in/out
          </label>
          <button
            type="button"
            className={PRIMARY}
            disabled={!picked.length}
            onClick={() =>
              void act({
                action: "render",
                id: job.id,
                clipIds: picked,
                captions,
                platform,
                reframe: look === "plain-original" ? "original" : "vertical",
                style: look.startsWith("short") ? "short" : "plain",
                layout:
                  look === "short-crop"
                    ? "crop"
                    : look === "short-blur"
                      ? "blur"
                      : "focus",
                tone: editTone,
                music,
                fade,
                edits,
              })
            }
          >
            Render {picked.length} clip{picked.length === 1 ? "" : "s"}
          </button>
        </div>
      ) : null}
    </li>
  )
}
