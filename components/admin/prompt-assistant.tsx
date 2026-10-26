"use client"

import { useEffect, useRef, useState } from "react"

import { FIELD, Panel, PRIMARY, TEXTAREA } from "./admin-ui"

/**
 * The local prompt assistant (decision 13.55): chats with the model running
 * in Ollama on this PC. It explains the tools and writes photo, edit and
 * video prompts, keeping the chosen character's identity word for word.
 */

const API = "/api/admin/assistant"
const MAX_PHOTO = 6 * 1024 * 1024

type Block = { kind: "photo" | "edit" | "video" | "batch"; text: string }
type Message = {
  role: "user" | "assistant"
  content: string
  images?: string[]
  prompts?: Block[]
}
type Status = { running: boolean; model: string; installed: boolean }

const KIND_LABEL: Record<Block["kind"], string> = {
  photo: "Z-Image photo prompt",
  edit: "Qwen Image Edit prompt",
  video: "Wan 2.2 14B video prompt",
  batch: "Batch prompts (paste into Batch production)",
}

const STARTERS = [
  "Help me create a new AI model character from scratch.",
  "Write a hero photo prompt for my character: car selfie, natural daylight.",
  "Give me 3 edit prompts to put my character in new outfits and places.",
  "Write a video prompt to animate my latest photo naturally.",
  "Plan a 10-photo overnight batch for my character: a week of Instagram posts.",
]

function toBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () =>
      resolve(String(reader.result).replace(/^data:[^,]+,/, ""))
    reader.onerror = () => reject(reader.error)
    reader.readAsDataURL(file)
  })
}

export function PromptAssistant({
  characters,
}: {
  characters: { id: string; name: string }[]
}) {
  const [status, setStatus] = useState<Status | null>(null)
  const [messages, setMessages] = useState<Message[]>([])
  const [draft, setDraft] = useState("")
  const [characterId, setCharacterId] = useState("")
  const [photo, setPhoto] = useState<File | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [copied, setCopied] = useState<string | null>(null)
  const fileInput = useRef<HTMLInputElement>(null)

  useEffect(() => {
    let live = true
    fetch(API, { cache: "no-store" })
      .then((r) => r.json())
      .then((body: Status) => live && setStatus(body))
      .catch(() => live && setStatus(null))
    return () => {
      live = false
    }
  }, [])

  async function send(text: string) {
    const content = text.trim()
    if (!content || busy) return
    setError(null)
    if (photo && photo.size > MAX_PHOTO) {
      setError("Use a photo under 6 MB.")
      return
    }
    const images = photo ? [await toBase64(photo)] : undefined
    const next: Message[] = [
      ...messages,
      { role: "user", content, ...(images ? { images } : {}) },
    ]
    setMessages(next)
    setDraft("")
    setPhoto(null)
    if (fileInput.current) fileInput.current.value = ""
    setBusy(true)
    try {
      const response = await fetch(API, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          characterId: characterId || undefined,
          messages: next.map(({ role, content, images }) => ({
            role,
            content,
            ...(images ? { images } : {}),
          })),
        }),
      })
      const body = (await response.json()) as {
        reply?: string
        prompts?: Block[]
        error?: string
      }
      if (!response.ok || !body.reply) {
        setError(body.error ?? "The assistant did not answer.")
        return
      }
      setMessages([
        ...next,
        { role: "assistant", content: body.reply, prompts: body.prompts },
      ])
    } catch {
      setError("Could not reach the assistant.")
    } finally {
      setBusy(false)
    }
  }

  async function copy(text: string) {
    try {
      await navigator.clipboard.writeText(text)
      setCopied(text)
      setTimeout(() => setCopied(null), 1500)
    } catch {
      setError("Copy failed: select the text and copy it by hand.")
    }
  }

  const ready = status?.running && status.installed

  return (
    <Panel title="Prompt assistant (runs on this PC)">
      <div className="flex flex-col gap-3">
        <p className="text-sm text-muted-foreground">
          Ask how to use the tools, or ask for photo, edit and video prompts. It
          runs on your own GPU and RAM through Ollama: no credits, no tokens.
          Pick a character to keep its look the same in every prompt; attach a
          photo to have it describe a face for a character sheet.
        </p>
        <p className="text-xs text-muted-foreground" role="status">
          {status === null
            ? "Checking the local AI…"
            : !status.running
              ? "The local AI is not running: start Ollama (system tray)."
              : !status.installed
                ? `Model ${status.model} is not downloaded yet: run "ollama pull ${status.model}".`
                : `Ready: ${status.model}.`}
        </p>

        <div className="flex max-h-[28rem] flex-col gap-3 overflow-y-auto">
          {messages.length === 0 ? (
            <div className="flex flex-wrap gap-2">
              {STARTERS.map((s) => (
                <button
                  key={s}
                  type="button"
                  disabled={!ready || busy}
                  onClick={() => void send(s)}
                  className="rounded-full border border-border px-3 py-1.5 text-left text-xs hover:bg-muted disabled:opacity-50"
                >
                  {s}
                </button>
              ))}
            </div>
          ) : null}
          {messages.map((m, i) => (
            <div
              key={i}
              className={
                m.role === "user"
                  ? "self-end rounded-lg bg-muted px-3 py-2 text-sm"
                  : "flex flex-col gap-2 text-sm"
              }
            >
              <p className="whitespace-pre-wrap">
                {m.role === "assistant"
                  ? m.content.replace(
                      /```(photo|edit|video|batch)[\s\S]*?```/gi,
                      ""
                    )
                  : m.content}
                {m.images?.length ? " (photo attached)" : ""}
              </p>
              {m.prompts?.map((p, j) => (
                <div
                  key={j}
                  className="flex flex-col gap-1 rounded-lg border border-border p-3"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-medium text-muted-foreground">
                      {KIND_LABEL[p.kind]}
                    </span>
                    <button
                      type="button"
                      onClick={() => void copy(p.text)}
                      className="rounded-md border border-border px-2 py-0.5 text-xs hover:bg-muted"
                    >
                      {copied === p.text ? "Copied" : "Copy"}
                    </button>
                  </div>
                  <p className="whitespace-pre-wrap">{p.text}</p>
                </div>
              ))}
            </div>
          ))}
          {busy ? (
            <p className="text-xs text-muted-foreground" role="status">
              Thinking on your GPU…
            </p>
          ) : null}
        </div>

        {error ? (
          <p className="text-sm text-destructive" role="alert">
            {error}
          </p>
        ) : null}

        <form
          className="flex flex-col gap-2"
          onSubmit={(e) => {
            e.preventDefault()
            void send(draft)
          }}
        >
          <textarea
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            placeholder="Describe your idea, or ask how to do something…"
            className={TEXTAREA}
            rows={3}
          />
          <div className="flex flex-wrap items-center gap-2">
            <select
              value={characterId}
              onChange={(e) => setCharacterId(e.target.value)}
              className={FIELD}
              aria-label="Character"
            >
              <option value="">No character</option>
              {characters.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
            <input
              ref={fileInput}
              type="file"
              accept="image/png,image/jpeg,image/webp"
              onChange={(e) => setPhoto(e.target.files?.[0] ?? null)}
              className="text-xs"
              aria-label="Attach a photo"
            />
            <button
              type="submit"
              disabled={!ready || busy || !draft.trim()}
              className={PRIMARY}
            >
              Ask
            </button>
          </div>
        </form>
      </div>
    </Panel>
  )
}
