"use client"

import { useState } from "react"

import {
  Badge,
  FIELD,
  Panel,
  PILL,
  TableFrame,
  TD,
  TH,
} from "@/components/admin/admin-ui"
import {
  ARCHITECTURE_LABELS,
  ARCHITECTURES,
  effectiveDetection,
  type Architecture,
  type LoraDetection,
} from "@/lib/local-gpu/lora-compat"

/**
 * The LoRA library (decision 13.63): every LoRA ComfyUI lists, what its
 * header says it was trained for, and the operator's own notes. Inspecting
 * reads the safetensors header only; the LoRA files are never changed.
 */

export type LoraEntry = {
  name: string
  detected?: LoraDetection & { source: string; inspectedAt: string }
  override?: Architecture
  triggerWords?: string
  defaultStrength?: number
  notes?: string
}

const CONFIDENCE: Record<string, string> = {
  shapes: "from tensor shapes",
  metadata: "from training metadata",
  name: "guessed from the file name",
  none: "not detected",
}

export function LoraLibrary({
  loras,
  library,
  post,
  onChange,
}: {
  loras: string[] | undefined
  library: LoraEntry[]
  post: (form: FormData) => Promise<string | null>
  onChange: (message: string | null) => void
}) {
  const [busy, setBusy] = useState(false)
  const names = [
    ...new Set([...(loras ?? []), ...library.map((e) => e.name)]),
  ].sort()

  async function inspect(name?: string) {
    setBusy(true)
    const form = new FormData()
    form.set("action", "lora-inspect")
    if (name) form.set("name", name)
    const error = await post(form)
    setBusy(false)
    onChange(error ?? (name ? `Inspected ${name}.` : "Inspected every LoRA."))
  }

  async function save(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = new FormData(event.currentTarget)
    form.set("action", "lora-update")
    const error = await post(form)
    onChange(error ?? `Saved ${String(form.get("name"))}.`)
  }

  return (
    <Panel
      title="LoRA library"
      action={
        <button
          type="button"
          className={PILL}
          disabled={busy || !names.length}
          onClick={() => void inspect()}
        >
          {busy ? "Inspecting…" : "Inspect all"}
        </button>
      }
    >
      <p className="text-sm text-muted-foreground">
        A LoRA only works on the model it was trained for: an SDXL or Wan 1.3B
        LoRA does nothing in Wan 14B. Inspect reads each file&apos;s header
        (read-only, through the Artifix ComfyUI node) and the generator refuses
        LoRAs that cannot apply. Your notes are kept beside the library, never
        written into the LoRA files.
      </p>
      {names.length === 0 ? (
        <p className="text-sm text-muted-foreground">
          ComfyUI lists no LoRAs. Put .safetensors files in ComfyUI/models/loras
          and press Refresh.
        </p>
      ) : (
        <TableFrame>
          <thead>
            <tr>
              <th className={TH}>LoRA</th>
              <th className={TH}>Architecture</th>
              <th className={TH}>Your settings</th>
            </tr>
          </thead>
          <tbody>
            {names.map((name) => {
              const entry = library.find((e) => e.name === name)
              const effective = effectiveDetection(entry, name)
              return (
                <tr key={name}>
                  <td className={TD}>
                    <div className="font-medium break-all">{name}</div>
                    {loras && !loras.includes(name) ? (
                      <Badge tone="warn">not in ComfyUI now</Badge>
                    ) : null}
                  </td>
                  <td className={TD}>
                    <div className="flex flex-wrap items-center gap-1">
                      <Badge
                        tone={
                          effective.architecture === "unknown"
                            ? "warn"
                            : effective.confidence === "name"
                              ? "neutral"
                              : "good"
                        }
                      >
                        {ARCHITECTURE_LABELS[effective.architecture]}
                      </Badge>
                      <span className="text-xs text-muted-foreground">
                        {entry?.override
                          ? "set by you"
                          : CONFIDENCE[effective.confidence]}
                      </span>
                    </div>
                    {entry?.detected ? (
                      <div className="text-xs text-muted-foreground">
                        {entry.detected.evidence}
                        {entry.detected.imageAttention
                          ? " · Wan 2.1 I2V image attention"
                          : ""}
                      </div>
                    ) : null}
                    <button
                      type="button"
                      className={`${PILL} mt-1 h-7`}
                      disabled={busy}
                      onClick={() => void inspect(name)}
                    >
                      Inspect
                    </button>
                  </td>
                  <td className={TD}>
                    <form
                      className="grid grid-cols-2 gap-2 md:grid-cols-4"
                      onSubmit={(e) => void save(e)}
                    >
                      <input type="hidden" name="name" value={name} />
                      <select
                        name="override"
                        defaultValue={entry?.override ?? ""}
                        className={FIELD}
                        aria-label="Architecture override"
                      >
                        <option value="">Detected</option>
                        {ARCHITECTURES.filter((a) => a !== "unknown").map(
                          (a) => (
                            <option key={a} value={a}>
                              {ARCHITECTURE_LABELS[a]}
                            </option>
                          )
                        )}
                      </select>
                      <input
                        name="triggerWords"
                        defaultValue={entry?.triggerWords ?? ""}
                        placeholder="Trigger words"
                        className={FIELD}
                        aria-label="Trigger words"
                      />
                      <input
                        name="defaultStrength"
                        type="number"
                        step="0.05"
                        min={-2}
                        max={2}
                        defaultValue={entry?.defaultStrength ?? ""}
                        placeholder="Strength 0.8"
                        className={FIELD}
                        aria-label="Default strength"
                      />
                      <div className="flex gap-2">
                        <input
                          name="notes"
                          defaultValue={entry?.notes ?? ""}
                          placeholder="Notes"
                          className={`${FIELD} flex-1`}
                          aria-label="Notes"
                        />
                        <button type="submit" className={PILL}>
                          Save
                        </button>
                      </div>
                    </form>
                  </td>
                </tr>
              )
            })}
          </tbody>
        </TableFrame>
      )}
    </Panel>
  )
}
