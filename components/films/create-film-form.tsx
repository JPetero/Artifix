"use client"

import { useState, useTransition } from "react"
import { useRouter } from "next/navigation"

import { FIELD, PRIMARY } from "@/components/admin/admin-ui"
import { createFilm } from "@/lib/films/actions"
import {
  FILM_ASPECTS,
  TITLE_MAX,
  validateTitle,
  type FilmAspect,
} from "@/lib/films/model"

/** New film (decision 13.76): a title and an aspect ratio. */
export function CreateFilmForm() {
  const router = useRouter()
  const [pending, start] = useTransition()
  const [title, setTitle] = useState("")
  const [aspect, setAspect] = useState<FilmAspect>("9:16")
  const [error, setError] = useState<string | null>(null)
  const check = validateTitle(title)

  const submit = (event: React.FormEvent) => {
    event.preventDefault()
    if (!check.ok) return
    start(async () => {
      setError(null)
      const result = await createFilm({ title: check.value, aspect })
      if (!result.ok) {
        setError(result.error)
        return
      }
      router.push(`/films/${result.data.id}`)
    })
  }

  return (
    <form onSubmit={submit} className="flex flex-col gap-3">
      <div className="flex flex-wrap items-end gap-3">
        <label className="flex min-w-[220px] flex-1 flex-col gap-1 text-[13px] leading-5 text-muted-foreground">
          Title
          <input
            className={FIELD}
            value={title}
            maxLength={TITLE_MAX}
            placeholder="Maya's rainy night"
            required
            onChange={(event) => setTitle(event.target.value)}
          />
        </label>
        <fieldset className="flex gap-2">
          <legend className="sr-only">Aspect ratio</legend>
          {FILM_ASPECTS.map((option) => (
            <label
              key={option}
              className={`flex h-9 cursor-pointer items-center rounded-full border px-3 text-sm has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-ring ${
                aspect === option
                  ? "border-white/60 bg-white/10 font-semibold"
                  : "border-white/10 text-muted-foreground hover:bg-white/5"
              }`}
            >
              <input
                type="radio"
                name="aspect"
                value={option}
                checked={aspect === option}
                onChange={() => setAspect(option)}
                className="sr-only"
              />
              {option}
            </label>
          ))}
        </fieldset>
        <button
          type="submit"
          className={PRIMARY}
          disabled={pending || !check.ok}
        >
          {pending ? "Creating…" : "New film"}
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
