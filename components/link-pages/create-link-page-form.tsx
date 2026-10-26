"use client"

import { useState, useTransition } from "react"
import { useRouter } from "next/navigation"

import { FIELD, PRIMARY } from "@/components/admin/admin-ui"
import { createLinkPage } from "@/lib/link-pages/actions"
import {
  DISPLAY_NAME_MAX,
  normalizeSlug,
  SLUG_MAX,
  validateDisplayName,
  validateSlugInput,
} from "@/lib/link-pages/validate"

/**
 * New link page (decision 13.64): an address and a name. The server checks
 * both again, makes sure the address is free and opens the editor.
 */
export function CreateLinkPageForm({ origin }: { origin: string }) {
  const router = useRouter()
  const [pending, start] = useTransition()
  const [slug, setSlug] = useState("")
  const [name, setName] = useState("")
  const [error, setError] = useState<string | null>(null)

  const slugCheck = validateSlugInput(slug)
  const nameCheck = validateDisplayName(name)
  const hint =
    slug.length > 0 && !slugCheck.ok
      ? slugCheck.error
      : name.length > 0 && !nameCheck.ok
        ? nameCheck.error
        : null

  const submit = (event: React.FormEvent) => {
    event.preventDefault()
    if (!slugCheck.ok || !nameCheck.ok) return
    start(async () => {
      setError(null)
      const result = await createLinkPage({
        slug: slugCheck.slug,
        displayName: nameCheck.displayName,
      })
      if (!result.ok) {
        setError(result.error)
        return
      }
      router.push(`/link-pages/${result.data.id}`)
    })
  }

  return (
    <form onSubmit={submit} className="flex flex-col gap-3">
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <label className="flex flex-col gap-1 text-[13px] leading-5 text-muted-foreground">
          Address
          <span className="flex min-w-0 items-center gap-1">
            <span className="shrink-0 text-sm text-muted-foreground">
              {origin.replace(/^https?:\/\//, "")}/l/
            </span>
            <input
              className={`${FIELD} w-full`}
              value={slug}
              maxLength={SLUG_MAX}
              autoComplete="off"
              spellCheck={false}
              placeholder="maya"
              required
              onChange={(event) => setSlug(normalizeSlug(event.target.value))}
            />
          </span>
        </label>
        <label className="flex flex-col gap-1 text-[13px] leading-5 text-muted-foreground">
          Display name
          <input
            className={FIELD}
            value={name}
            maxLength={DISPLAY_NAME_MAX}
            placeholder="Maya"
            required
            onChange={(event) => setName(event.target.value)}
          />
        </label>
      </div>
      <div className="flex flex-wrap items-center gap-3">
        <button
          type="submit"
          className={PRIMARY}
          disabled={pending || !slugCheck.ok || !nameCheck.ok}
        >
          {pending ? "Creating…" : "Create page"}
        </button>
        {error || hint ? (
          <span
            role={error ? "alert" : undefined}
            className="text-xs leading-4 text-[#ff8a8a]"
          >
            {error ?? hint}
          </span>
        ) : null}
      </div>
    </form>
  )
}
