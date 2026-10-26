"use client"

/* eslint-disable @next/next/no-img-element -- avatar choices are served from our own storage; no image proxy. */
import { useMemo, useState, useTransition } from "react"
import Link from "next/link"
import { useRouter } from "next/navigation"
import {
  ArrowDown,
  ArrowUp,
  Check,
  Copy,
  ExternalLink,
  Plus,
  Trash2,
} from "lucide-react"

import {
  FIELD,
  FOCUS,
  Panel,
  PILL,
  PRIMARY,
  TEXTAREA,
} from "@/components/admin/admin-ui"
import { Switch } from "@/components/ui/switch"
import { deleteLinkPage, updateLinkPage } from "@/lib/link-pages/actions"
import type { AvatarOption, LinkPageRecord } from "@/lib/link-pages/types"
import {
  BIO_MAX,
  BUTTON_LABEL_MAX,
  BUTTON_URL_MAX,
  DISPLAY_NAME_MAX,
  displayDomain,
  linkPagePath,
  MAX_BUTTONS,
  normalizeSlug,
  SLUG_MAX,
  validateLinkPage,
  type LinkPageButton,
} from "@/lib/link-pages/validate"
import { cn } from "@/lib/utils"

import { LinkPageBackdrop, LinkPageView } from "./link-page-view"

type Draft = {
  slug: string
  displayName: string
  bio: string
  avatarUrl: string | null
  buttons: LinkPageButton[]
  adult: boolean
  aiCharacter: boolean
}

function draftOf(page: LinkPageRecord): Draft {
  return {
    slug: page.slug,
    displayName: page.displayName,
    bio: page.bio,
    avatarUrl: page.avatarUrl,
    buttons: page.buttons.map((button) => ({ ...button })),
    adult: page.adult,
    aiCharacter: page.aiCharacter,
  }
}

function sameDraft(a: Draft, b: Draft): boolean {
  return JSON.stringify(a) === JSON.stringify(b)
}

const LABEL = "flex flex-col gap-1 text-[13px] leading-5 text-muted-foreground"
const ICON_BUTTON = cn(
  "inline-flex size-9 shrink-0 items-center justify-center rounded-[10px] bg-white/5 hover:bg-white/10 disabled:pointer-events-none disabled:opacity-40",
  FOCUS
)

/**
 * The link page editor (decision 13.64): every field of the page, the
 * avatar picker over the user's own images, the 18+ gate and AI label
 * toggles, and a live preview rendered by the public page's own view.
 * Save, Delete, Copy link and Open page all act on the saved page.
 */
export function LinkPageEditor({
  page,
  avatars,
  origin,
}: {
  page: LinkPageRecord
  avatars: AvatarOption[]
  origin: string
}) {
  const router = useRouter()
  const [saved, setSaved] = useState(page)
  const [draft, setDraft] = useState<Draft>(() => draftOf(page))
  const [pending, start] = useTransition()
  const [message, setMessage] = useState<{
    tone: "ok" | "error"
    text: string
  } | null>(null)
  const [confirmDelete, setConfirmDelete] = useState(false)
  const [copied, setCopied] = useState<"idle" | "copied" | "failed">("idle")

  const check = validateLinkPage(draft)
  const dirty = !sameDraft(draft, draftOf(saved))
  const publicPath = linkPagePath(saved.slug)
  const publicUrl = `${origin.replace(/\/+$/, "")}${publicPath}`

  const choices = useMemo(() => {
    const list = [...avatars]
    if (saved.avatarUrl && !list.some((item) => item.url === saved.avatarUrl))
      list.unshift({
        url: saved.avatarUrl,
        source: "generation",
        label: "Current picture",
      })
    return list
  }, [avatars, saved.avatarUrl])

  const update = (patch: Partial<Draft>) => {
    setMessage(null)
    setDraft((current) => ({ ...current, ...patch }))
  }

  const updateButton = (index: number, patch: Partial<LinkPageButton>) =>
    update({
      buttons: draft.buttons.map((button, n) =>
        n === index ? { ...button, ...patch } : button
      ),
    })

  const moveButton = (index: number, by: -1 | 1) => {
    const target = index + by
    if (target < 0 || target >= draft.buttons.length) return
    const buttons = [...draft.buttons]
    const [item] = buttons.splice(index, 1)
    if (item) buttons.splice(target, 0, item)
    update({ buttons })
  }

  const save = () => {
    if (!check.ok) return
    start(async () => {
      setMessage(null)
      const result = await updateLinkPage({ id: saved.id, ...check.value })
      if (!result.ok) {
        setMessage({ tone: "error", text: result.error })
        return
      }
      setSaved(result.data)
      setDraft(draftOf(result.data))
      setMessage({ tone: "ok", text: "Saved." })
      router.refresh()
    })
  }

  const remove = () => {
    start(async () => {
      setMessage(null)
      const result = await deleteLinkPage({ id: saved.id })
      if (!result.ok) {
        setConfirmDelete(false)
        setMessage({ tone: "error", text: result.error })
        return
      }
      router.replace("/link-pages")
      router.refresh()
    })
  }

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(publicUrl)
      setCopied("copied")
    } catch {
      setCopied("failed")
    }
  }

  return (
    <div className="mx-auto flex w-full max-w-[1200px] flex-col gap-4 px-4 py-6 md:py-8">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div className="flex min-w-0 flex-col gap-1">
          <Link
            href="/link-pages"
            className={`text-[13px] text-muted-foreground hover:text-foreground ${FOCUS}`}
          >
            ← Link pages
          </Link>
          <h1 className="truncate font-heading text-[28px] leading-8 font-bold tracking-[-0.03em] uppercase md:text-[32px] md:leading-9">
            {saved.displayName}
          </h1>
          <p className="truncate text-sm leading-5 text-muted-foreground">
            {publicUrl.replace(/^https?:\/\//, "")}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button type="button" className={PILL} onClick={copy}>
            {copied === "copied" ? (
              <Check aria-hidden className="size-4" />
            ) : (
              <Copy aria-hidden className="size-4" />
            )}
            {copied === "copied" ? "Copied" : "Copy link"}
          </button>
          <a
            href={publicPath}
            target="_blank"
            rel="noopener noreferrer"
            className={PILL}
          >
            <ExternalLink aria-hidden className="size-4" />
            Open page
          </a>
        </div>
      </header>
      {copied === "failed" ? (
        <p role="alert" className="text-xs leading-4 text-[#ff8a8a]">
          Could not copy. Select the address and copy it: {publicUrl}
        </p>
      ) : null}
      {saved.disabled ? (
        <p
          role="status"
          className="rounded-xl border border-[#ff6b6b]/30 bg-[#ff6b6b]/10 px-3 py-2 text-sm leading-5 text-[#ffb3b3]"
        >
          Our team disabled this page: its address shows “Page not found”.
          Contact support if you think this is a mistake.
        </p>
      ) : null}

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-[minmax(0,1fr)_400px]">
        <div className="flex min-w-0 flex-col gap-4">
          <Panel title="Profile">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <label className={LABEL}>
                Address
                <span className="flex min-w-0 items-center gap-1">
                  <span className="shrink-0 text-sm">/l/</span>
                  <input
                    className={`${FIELD} w-full`}
                    value={draft.slug}
                    maxLength={SLUG_MAX}
                    autoComplete="off"
                    spellCheck={false}
                    onChange={(event) =>
                      update({ slug: normalizeSlug(event.target.value) })
                    }
                  />
                </span>
              </label>
              <label className={LABEL}>
                Display name
                <input
                  className={FIELD}
                  value={draft.displayName}
                  maxLength={DISPLAY_NAME_MAX}
                  onChange={(event) =>
                    update({ displayName: event.target.value })
                  }
                />
              </label>
            </div>
            <label className={LABEL}>
              <span className="flex justify-between gap-2">
                Bio
                <span className="tabular-nums">
                  {draft.bio.length}/{BIO_MAX}
                </span>
              </span>
              <textarea
                className={TEXTAREA}
                value={draft.bio}
                maxLength={BIO_MAX}
                rows={3}
                onChange={(event) => update({ bio: event.target.value })}
              />
            </label>
          </Panel>

          <Panel title="Picture">
            {choices.length === 0 ? (
              <p className="text-sm leading-5 text-muted-foreground">
                Generate or upload an image first; your images show up here.
                Until then the page shows the name&apos;s first letter.
              </p>
            ) : (
              <div
                role="radiogroup"
                aria-label="Picture"
                className="grid grid-cols-4 gap-2 sm:grid-cols-6 md:grid-cols-8"
              >
                <button
                  type="button"
                  role="radio"
                  aria-checked={draft.avatarUrl === null}
                  onClick={() => update({ avatarUrl: null })}
                  className={cn(
                    "flex aspect-square items-center justify-center rounded-xl bg-white/5 text-xs text-muted-foreground ring-offset-2 ring-offset-(--page-bg) aria-checked:ring-2 aria-checked:ring-primary",
                    FOCUS
                  )}
                >
                  None
                </button>
                {choices.map((choice) => (
                  <button
                    key={choice.url}
                    type="button"
                    role="radio"
                    aria-checked={draft.avatarUrl === choice.url}
                    aria-label={choice.label}
                    title={choice.label}
                    onClick={() => update({ avatarUrl: choice.url })}
                    className={cn(
                      "aspect-square overflow-hidden rounded-xl bg-white/5 ring-offset-2 ring-offset-(--page-bg) aria-checked:ring-2 aria-checked:ring-primary",
                      FOCUS
                    )}
                  >
                    <img
                      src={choice.url}
                      alt=""
                      loading="lazy"
                      className="size-full object-cover"
                    />
                  </button>
                ))}
              </div>
            )}
          </Panel>

          <Panel
            title="Buttons"
            action={
              <button
                type="button"
                className={PILL}
                disabled={draft.buttons.length >= MAX_BUTTONS}
                onClick={() =>
                  update({
                    buttons: [...draft.buttons, { label: "", url: "https://" }],
                  })
                }
              >
                <Plus aria-hidden className="size-4" />
                Add button
              </button>
            }
          >
            {draft.buttons.length === 0 ? (
              <p className="text-sm leading-5 text-muted-foreground">
                No buttons yet. Add up to {MAX_BUTTONS}, e.g. “Chat me” to your
                chat page. Only https:// links work.
              </p>
            ) : (
              <ol className="flex flex-col gap-3">
                {draft.buttons.map((button, index) => {
                  const domain = displayDomain(button.url)
                  return (
                    <li
                      key={index}
                      className="flex flex-col gap-2 rounded-xl bg-white/[0.03] p-3"
                    >
                      <div className="grid grid-cols-1 gap-2 sm:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
                        <label className={LABEL}>
                          Label
                          <input
                            className={FIELD}
                            value={button.label}
                            maxLength={BUTTON_LABEL_MAX}
                            placeholder="Chat me"
                            onChange={(event) =>
                              updateButton(index, { label: event.target.value })
                            }
                          />
                        </label>
                        <label className={LABEL}>
                          Link
                          <input
                            className={FIELD}
                            value={button.url}
                            type="url"
                            inputMode="url"
                            maxLength={BUTTON_URL_MAX}
                            spellCheck={false}
                            placeholder="https://"
                            onChange={(event) =>
                              updateButton(index, { url: event.target.value })
                            }
                          />
                        </label>
                      </div>
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="text-xs leading-4 text-muted-foreground">
                          {domain
                            ? `Shows “${domain}” under the label`
                            : "Enter a full https:// link"}
                        </span>
                        <span className="flex items-center gap-1">
                          <button
                            type="button"
                            className={ICON_BUTTON}
                            aria-label={`Move button ${index + 1} up`}
                            disabled={index === 0}
                            onClick={() => moveButton(index, -1)}
                          >
                            <ArrowUp aria-hidden className="size-4" />
                          </button>
                          <button
                            type="button"
                            className={ICON_BUTTON}
                            aria-label={`Move button ${index + 1} down`}
                            disabled={index === draft.buttons.length - 1}
                            onClick={() => moveButton(index, 1)}
                          >
                            <ArrowDown aria-hidden className="size-4" />
                          </button>
                          <button
                            type="button"
                            className={ICON_BUTTON}
                            aria-label={`Remove button ${index + 1}`}
                            onClick={() =>
                              update({
                                buttons: draft.buttons.filter(
                                  (_, n) => n !== index
                                ),
                              })
                            }
                          >
                            <Trash2 aria-hidden className="size-4" />
                          </button>
                        </span>
                      </div>
                    </li>
                  )
                })}
              </ol>
            )}
          </Panel>

          <Panel title="Visitors">
            <div className="flex flex-col gap-4">
              <div className="flex items-start justify-between gap-4">
                <label
                  htmlFor="link-page-adult"
                  className="flex flex-col gap-0.5 text-sm leading-5"
                >
                  <span className="font-semibold">18+ age gate</span>
                  <span className="text-[13px] text-muted-foreground">
                    Visitors confirm they are 18 or older before they see the
                    page. Keep it on when a button leads to adult content.
                    Search engines skip pages with the gate.
                  </span>
                </label>
                <Switch
                  id="link-page-adult"
                  checked={draft.adult}
                  onCheckedChange={(checked) => update({ adult: checked })}
                />
              </div>
              <div className="flex items-start justify-between gap-4">
                <label
                  htmlFor="link-page-ai"
                  className="flex flex-col gap-0.5 text-sm leading-5"
                >
                  <span className="font-semibold">
                    “AI-generated character” label
                  </span>
                  <span className="text-[13px] text-muted-foreground">
                    Tells visitors the person on the page is not real. Keep it
                    on for AI characters.
                  </span>
                </label>
                <Switch
                  id="link-page-ai"
                  checked={draft.aiCharacter}
                  onCheckedChange={(checked) =>
                    update({ aiCharacter: checked })
                  }
                />
              </div>
            </div>
          </Panel>

          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-3">
              <button
                type="button"
                className={PRIMARY}
                disabled={pending || !dirty || !check.ok}
                onClick={save}
              >
                {pending && !confirmDelete ? "Saving…" : "Save changes"}
              </button>
              {dirty ? (
                <button
                  type="button"
                  className={PILL}
                  disabled={pending}
                  onClick={() => {
                    setMessage(null)
                    setDraft(draftOf(saved))
                  }}
                >
                  Discard changes
                </button>
              ) : null}
              {message ? (
                <span
                  role={message.tone === "error" ? "alert" : "status"}
                  className={cn(
                    "text-xs leading-4",
                    message.tone === "error"
                      ? "text-[#ff8a8a]"
                      : "text-[#5fd39a]"
                  )}
                >
                  {message.text}
                </span>
              ) : dirty && !check.ok ? (
                <span className="text-xs leading-4 text-[#ff8a8a]">
                  {check.error}
                </span>
              ) : dirty ? (
                <span className="text-xs leading-4 text-muted-foreground">
                  Unsaved changes
                </span>
              ) : null}
            </div>
            <span className="inline-flex flex-wrap items-center gap-2">
              {confirmDelete ? (
                <>
                  <span className="text-xs leading-4 text-muted-foreground">
                    Delete this page? Its address stops working.
                  </span>
                  <button
                    type="button"
                    className={PRIMARY}
                    disabled={pending}
                    onClick={remove}
                  >
                    {pending ? "Deleting…" : "Delete"}
                  </button>
                  <button
                    type="button"
                    className={PILL}
                    disabled={pending}
                    onClick={() => setConfirmDelete(false)}
                  >
                    Cancel
                  </button>
                </>
              ) : (
                <button
                  type="button"
                  className={PILL}
                  disabled={pending}
                  onClick={() => setConfirmDelete(true)}
                >
                  <Trash2 aria-hidden className="size-4" />
                  Delete page
                </button>
              )}
            </span>
          </div>
        </div>

        <aside
          aria-label="Preview"
          className="flex flex-col gap-2 lg:sticky lg:top-4 lg:self-start"
        >
          <p className="text-[13px] leading-5 text-muted-foreground">
            Preview{dirty ? " (unsaved)" : ""}
            {draft.adult ? " · visitors first answer the 18+ question" : ""}
          </p>
          <LinkPageBackdrop className="min-h-[640px] rounded-[28px] border border-white/10">
            <LinkPageView page={draft} preview />
          </LinkPageBackdrop>
        </aside>
      </div>
    </div>
  )
}
