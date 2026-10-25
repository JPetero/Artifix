"use client"

import { useState, useTransition } from "react"
import { useRouter } from "next/navigation"

import { Input } from "@/components/ui/input"
import { savePreset } from "@/lib/admin/actions"
import { SURFACES } from "@/lib/db/schemas"

import { CODE_AREA, FIELD, PRIMARY, TEXTAREA } from "./admin-ui"

/**
 * Create or edit an effect preset (/admin/presets). The server assembles
 * the document and runs validatePreset() against the catalog before it
 * saves; its message names the field or setting that failed.
 */

export type PresetFormValues = {
  slug: string
  title: string
  category: string
  surface: (typeof SURFACES)[number]
  modelId: string
  promptTemplate: string
  subjectHint: string
  description: string
  inputMode: string
  settingsJson: string
  inputsJson: string
  coverUrl: string
  order: number
  active: boolean
}

export const EMPTY_PRESET: PresetFormValues = {
  slug: "",
  title: "",
  category: "",
  surface: "video",
  modelId: "",
  promptTemplate: "",
  subjectHint: "",
  description: "",
  inputMode: "",
  settingsJson: "{}",
  inputsJson: "[]",
  coverUrl: "/effect-covers/camera-moves.svg",
  order: 100,
  active: false,
}

export function PresetForm({
  originalSlug,
  initial,
  models,
}: {
  /** null creates a new preset. */
  originalSlug: string | null
  initial: PresetFormValues
  models: { id: string; label: string; surface: string }[]
}) {
  const router = useRouter()
  const [pending, start] = useTransition()
  const [values, setValues] = useState(initial)
  const [message, setMessage] = useState<{
    tone: "ok" | "error"
    text: string
  } | null>(null)

  const set = <K extends keyof PresetFormValues>(
    key: K,
    value: PresetFormValues[K]
  ) => setValues((current) => ({ ...current, [key]: value }))

  const surfaceModels = models.filter(
    (model) => model.surface === values.surface
  )

  const submit = (event: React.FormEvent) => {
    event.preventDefault()
    start(async () => {
      setMessage(null)
      const result = await savePreset({ ...values, originalSlug })
      if (!result.ok) {
        setMessage({ tone: "error", text: result.error })
        return
      }
      setMessage({ tone: "ok", text: "Saved." })
      if (originalSlug !== result.data.slug)
        router.replace(`/admin/presets/${result.data.slug}`)
      else router.refresh()
    })
  }

  const label =
    "flex flex-col gap-1 text-[13px] leading-5 text-muted-foreground"

  return (
    <form onSubmit={submit} className="flex flex-col gap-4">
      <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
        <label className={label}>
          Title
          <Input
            required
            maxLength={120}
            value={values.title}
            onChange={(event) => set("title", event.target.value)}
          />
        </label>
        <label className={label}>
          Slug (kebab-case, the URL key)
          <Input
            required
            maxLength={80}
            pattern="[a-z0-9]+(-[a-z0-9]+)*"
            value={values.slug}
            onChange={(event) => set("slug", event.target.value.trim())}
          />
        </label>
        <label className={label}>
          Category
          <Input
            required
            maxLength={60}
            placeholder="Camera moves"
            value={values.category}
            onChange={(event) => set("category", event.target.value)}
          />
        </label>
        <div className="grid grid-cols-2 gap-3">
          <label className={label}>
            Surface
            <select
              className={FIELD}
              value={values.surface}
              onChange={(event) => {
                set(
                  "surface",
                  event.target.value as PresetFormValues["surface"]
                )
                set("modelId", "")
              }}
            >
              {SURFACES.map((surface) => (
                <option key={surface} value={surface}>
                  {surface}
                </option>
              ))}
            </select>
          </label>
          <label className={label}>
            Order
            <Input
              inputMode="numeric"
              value={String(values.order)}
              onChange={(event) =>
                set("order", Math.trunc(Number(event.target.value) || 0))
              }
            />
          </label>
        </div>
        <label className={label}>
          Model
          <select
            className={FIELD}
            required
            value={values.modelId}
            onChange={(event) => set("modelId", event.target.value)}
          >
            <option value="">Choose a model</option>
            {surfaceModels.map((model) => (
              <option key={model.id} value={model.id}>
                {model.label} ({model.id})
              </option>
            ))}
          </select>
        </label>
        <label className={label}>
          Input mode (optional, the model&apos;s mode id)
          <Input
            maxLength={60}
            value={values.inputMode}
            onChange={(event) => set("inputMode", event.target.value)}
          />
        </label>
      </div>
      <label className={label}>
        Prompt template ({"{subject}"} marks what the user writes)
        <textarea
          className={TEXTAREA}
          rows={3}
          maxLength={4000}
          value={values.promptTemplate}
          onChange={(event) => set("promptTemplate", event.target.value)}
        />
      </label>
      <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
        <label className={label}>
          Subject hint (optional)
          <Input
            maxLength={60}
            placeholder="your product"
            value={values.subjectHint}
            onChange={(event) => set("subjectHint", event.target.value)}
          />
        </label>
        <label className={label}>
          Cover URL (storage URL or /effect-covers/… path)
          <Input
            required
            maxLength={2000}
            value={values.coverUrl}
            onChange={(event) => set("coverUrl", event.target.value)}
          />
        </label>
      </div>
      <label className={label}>
        Description (optional)
        <textarea
          className={TEXTAREA}
          rows={2}
          maxLength={400}
          value={values.description}
          onChange={(event) => set("description", event.target.value)}
        />
      </label>
      <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
        <label className={label}>
          Settings (JSON object, the model&apos;s setting keys)
          <textarea
            className={CODE_AREA}
            rows={6}
            spellCheck={false}
            value={values.settingsJson}
            onChange={(event) => set("settingsJson", event.target.value)}
          />
        </label>
        <label className={label}>
          Inputs (JSON array of role, kind, label, required, hint)
          <textarea
            className={CODE_AREA}
            rows={6}
            spellCheck={false}
            value={values.inputsJson}
            onChange={(event) => set("inputsJson", event.target.value)}
          />
        </label>
      </div>
      <label className="flex items-center gap-2 text-sm">
        <input
          type="checkbox"
          className="size-4 accent-(--primary)"
          checked={values.active}
          onChange={(event) => set("active", event.target.checked)}
        />
        Active (listed on Effects)
      </label>
      <div className="flex flex-wrap items-center gap-3">
        <button type="submit" className={PRIMARY} disabled={pending}>
          {pending
            ? "Saving…"
            : originalSlug === null
              ? "Create preset"
              : "Save preset"}
        </button>
        {message ? (
          <span
            role={message.tone === "error" ? "alert" : "status"}
            className={
              message.tone === "error"
                ? "text-sm leading-5 text-[#ff8a8a]"
                : "text-sm leading-5 text-[#5fd39a]"
            }
          >
            {message.text}
          </span>
        ) : null}
      </div>
    </form>
  )
}
