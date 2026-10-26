"use client"

import { useState } from "react"

import { Badge, FIELD, Panel, PILL, PRIMARY } from "@/components/admin/admin-ui"

/**
 * Train a character LoRA from photos (decision 13.68): drop 10–60 photos,
 * name the character and its trigger word, and AI Toolkit trains on this PC.
 * Checkpoints appear as it saves them; Install copies one into ComfyUI's
 * LoRA folder as <name>_zimage_v<n>.
 */

export type TrainingSummary = {
  id: string
  name: string
  run: string
  trigger: string
  photos: number
  steps: number
  step?: number
  status: "running" | "done" | "failed" | "canceled" | "interrupted"
  error?: string
  checkpoints: string[]
  installed?: string[]
  startedAt: string
}

function tone(status: TrainingSummary["status"]) {
  if (status === "done") return "good" as const
  if (status === "running") return "info" as const
  if (status === "canceled") return "neutral" as const
  return "bad" as const
}

export function LoraTraining({
  trainings,
  off,
  attestation,
  post,
  onChange,
}: {
  trainings: TrainingSummary[]
  off: string | null | undefined
  attestation: string
  post: (form: FormData) => Promise<string | null>
  onChange: (message: string | null) => void
}) {
  const [busy, setBusy] = useState(false)
  const [count, setCount] = useState(0)
  const [logs, setLogs] = useState<Record<string, string>>({})
  const running = trainings.some((t) => t.status === "running")

  async function start(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const target = event.currentTarget
    const form = new FormData(target)
    form.set("action", "train-start")
    if (!form.get("autoCaption")) form.set("autoCaption", "off")
    setBusy(true)
    onChange("Writing the dataset and captions, then starting AI Toolkit…")
    const error = await post(form)
    setBusy(false)
    if (!error) {
      target.reset()
      setCount(0)
    }
    onChange(
      error ?? "Training started. It runs for a few hours; overnight is safest."
    )
  }

  async function act(
    action: string,
    id: string,
    extra: Record<string, string> = {}
  ) {
    const form = new FormData()
    form.set("action", action)
    form.set("id", id)
    for (const [k, v] of Object.entries(extra)) form.set(k, v)
    if (action === "train-log") {
      const response = await fetch("/api/admin/local-gpu", {
        method: "POST",
        body: form,
      })
      const body = (await response.json().catch(() => ({}))) as { log?: string }
      setLogs((l) => ({ ...l, [id]: body.log || "(no output yet)" }))
      return
    }
    const error = await post(form)
    onChange(
      error ??
        (action === "train-install"
          ? `Installed ${extra.checkpoint} as a LoRA. Press Refresh to see it in the pickers.`
          : null)
    )
  }

  return (
    <Panel title="Train a character LoRA from photos">
      {off ? (
        <p className="text-sm text-muted-foreground">{off}</p>
      ) : (
        <form className="flex flex-col gap-3" onSubmit={(e) => void start(e)}>
          <p className="text-sm text-muted-foreground">
            Upload 15–25 photos of one character that vary in everything except
            the face: outfits, places, light, angles, close-ups and full body.
            Each photo gets a caption (the trigger word plus what changes in it,
            written by the local AI when it runs), then AI Toolkit trains on
            this GPU with your own training config. The image and video queue
            waits while it trains.
          </p>
          <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
            <label className="flex flex-col gap-1 text-xs font-medium text-muted-foreground">
              Character name
              <input
                name="name"
                required
                pattern="[a-z][a-z0-9]{1,30}"
                placeholder="lena"
                className={FIELD}
              />
            </label>
            <label className="flex flex-col gap-1 text-xs font-medium text-muted-foreground">
              Trigger word (a made-up word)
              <input
                name="trigger"
                required
                pattern="[a-z][a-z0-9]{2,30}"
                placeholder="lenaxr"
                className={FIELD}
              />
            </label>
            <label className="flex flex-col gap-1 text-xs font-medium text-muted-foreground">
              The character is a
              <select name="classWord" defaultValue="woman" className={FIELD}>
                <option value="woman">woman</option>
                <option value="man">man</option>
                <option value="person">person</option>
              </select>
            </label>
          </div>
          <label className="flex flex-col gap-1 text-xs font-medium text-muted-foreground">
            Photos (PNG, JPEG or WebP; 10–60)
            <input
              type="file"
              name="photos"
              multiple
              required
              accept="image/png,image/jpeg,image/webp"
              onChange={(e) => setCount(e.target.files?.length ?? 0)}
              className="text-sm"
            />
          </label>
          {count ? (
            <p className="text-xs text-muted-foreground">
              {count} photo{count === 1 ? "" : "s"}:{" "}
              {count < 10
                ? "add more (at least 10)"
                : `about ${Math.min(3000, Math.max(1500, count * 100))} training steps`}
            </p>
          ) : null}
          <label className="flex items-center gap-2 text-sm">
            <input
              type="checkbox"
              name="autoCaption"
              value="on"
              defaultChecked
            />
            Caption each photo with the local AI (otherwise the trigger word
            only)
          </label>
          <label className="flex items-start gap-2 text-sm">
            <input
              type="checkbox"
              name="attest"
              value="yes"
              required
              className="mt-1"
            />
            <span>
              {attestation} Every photo shows the same fictional adult, or a
              real adult who gave written consent.
            </span>
          </label>
          <div>
            <button
              type="submit"
              disabled={busy || running}
              className={PRIMARY}
            >
              {running ? "A training is running" : "Train LoRA"}
            </button>
          </div>
        </form>
      )}
      {trainings.length ? (
        <ul className="flex flex-col gap-3 text-sm">
          {trainings.map((t) => {
            const pct = t.steps
              ? Math.round(((t.step ?? 0) / t.steps) * 100)
              : 0
            return (
              <li
                key={t.id}
                className="flex flex-col gap-2 border-b border-white/[0.06] pb-3"
              >
                <div className="flex flex-wrap items-center gap-2">
                  <Badge tone={tone(t.status)}>{t.status}</Badge>
                  <span className="font-medium">{t.run}</span>
                  <span className="text-muted-foreground">
                    trigger {t.trigger} · {t.photos} photos · step {t.step ?? 0}
                    /{t.steps}
                  </span>
                  {t.status === "running" ? (
                    <button
                      type="button"
                      className={PILL}
                      onClick={() => void act("train-cancel", t.id)}
                    >
                      Cancel
                    </button>
                  ) : null}
                  {["failed", "canceled", "interrupted"].includes(t.status) ? (
                    <button
                      type="button"
                      className={PILL}
                      disabled={running}
                      onClick={() => void act("train-retry", t.id)}
                    >
                      Retry
                    </button>
                  ) : null}
                  <button
                    type="button"
                    className={PILL}
                    onClick={() => void act("train-log", t.id)}
                  >
                    Log
                  </button>
                </div>
                {t.status === "running" ? (
                  <div
                    className="h-1.5 w-full max-w-md overflow-hidden rounded bg-white/10"
                    role="progressbar"
                    aria-valuenow={pct}
                    aria-valuemin={0}
                    aria-valuemax={100}
                  >
                    <div
                      className="h-full bg-primary"
                      style={{ width: `${pct}%` }}
                    />
                  </div>
                ) : null}
                {t.error ? <p className="text-[#ff8a8a]">{t.error}</p> : null}
                {t.checkpoints.length ? (
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-xs text-muted-foreground">
                      Checkpoints (test the samples in its output folder, then
                      install the best):
                    </span>
                    {t.checkpoints.map((c) => (
                      <button
                        key={c}
                        type="button"
                        className={`${PILL} h-7`}
                        onClick={() =>
                          void act("train-install", t.id, { checkpoint: c })
                        }
                      >
                        Install {c}
                      </button>
                    ))}
                  </div>
                ) : null}
                {t.installed?.length ? (
                  <p className="text-xs text-muted-foreground">
                    Installed: {t.installed.join(", ")}
                  </p>
                ) : null}
                {logs[t.id] ? (
                  <pre className="max-h-48 overflow-auto rounded-[10px] bg-white/5 p-2 text-[11px] whitespace-pre-wrap">
                    {logs[t.id]}
                  </pre>
                ) : null}
              </li>
            )
          })}
        </ul>
      ) : null}
    </Panel>
  )
}
