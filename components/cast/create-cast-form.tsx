"use client"

import { useState, useTransition } from "react"
import { useRouter } from "next/navigation"

import { FIELD, PRIMARY } from "@/components/admin/admin-ui"
import { createCastMember } from "@/lib/cast/actions"
import {
  CAST_KIND_LABELS,
  CAST_KINDS,
  NAME_MAX,
  validateName,
  type CastKind,
} from "@/lib/cast/model"

const PLACEHOLDERS: Record<CastKind, string> = {
  character: "Maya",
  outfit: "Red evening dress",
  location: "Rooftop bar at night",
  product: "Glow serum bottle",
}

/**
 * New Cast member (decision 13.75): a kind and a name. The server checks
 * both again and opens the editor.
 */
export function CreateCastForm() {
  const router = useRouter()
  const [pending, start] = useTransition()
  const [kind, setKind] = useState<CastKind>("character")
  const [name, setName] = useState("")
  const [error, setError] = useState<string | null>(null)
  const check = validateName(name)

  const submit = (event: React.FormEvent) => {
    event.preventDefault()
    if (!check.ok) return
    start(async () => {
      setError(null)
      const result = await createCastMember({ kind, name: check.value })
      if (!result.ok) {
        setError(result.error)
        return
      }
      router.push(`/cast/${result.data.id}`)
    })
  }

  return (
    <form onSubmit={submit} className="flex flex-col gap-3">
      <fieldset className="flex flex-wrap gap-2">
        <legend className="sr-only">Kind</legend>
        {CAST_KINDS.map((option) => (
          <label
            key={option}
            className={`cursor-pointer rounded-full border px-3 py-1.5 text-sm has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-ring ${
              kind === option
                ? "border-white/60 bg-white/10 font-semibold"
                : "border-white/10 text-muted-foreground hover:bg-white/5"
            }`}
          >
            <input
              type="radio"
              name="kind"
              value={option}
              checked={kind === option}
              onChange={() => setKind(option)}
              className="sr-only"
            />
            {CAST_KIND_LABELS[option].one}
          </label>
        ))}
      </fieldset>
      <div className="flex flex-wrap items-end gap-3">
        <label className="flex min-w-[220px] flex-1 flex-col gap-1 text-[13px] leading-5 text-muted-foreground">
          Name
          <input
            className={FIELD}
            value={name}
            maxLength={NAME_MAX}
            placeholder={PLACEHOLDERS[kind]}
            required
            onChange={(event) => setName(event.target.value)}
          />
        </label>
        <button
          type="submit"
          className={PRIMARY}
          disabled={pending || !check.ok}
        >
          {pending
            ? "Adding…"
            : `Add ${CAST_KIND_LABELS[kind].one.toLowerCase()}`}
        </button>
      </div>
      {error ? (
        <p role="alert" className="text-xs leading-4 text-[#ff8a8a]">
          {error}
        </p>
      ) : null}
    </form>
  )
}
