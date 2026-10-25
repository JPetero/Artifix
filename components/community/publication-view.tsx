/* eslint-disable @next/next/no-img-element -- published media is served from our storage; no image proxy. */
"use client"

import { useState, type ReactNode } from "react"
import Link from "next/link"
import { useRouter } from "next/navigation"
import {
  Check,
  Copy,
  Download,
  EyeOff,
  Link2,
  Loader2,
  Repeat2,
  Sparkles,
  X,
} from "lucide-react"

import { Button, buttonVariants } from "@/components/ui/button"
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip"
import { unpublishGeneration } from "@/lib/community/actions"
import type { DetailRow } from "@/lib/community/details"
import type { PublicGeneration } from "@/lib/community/types"
import { downloadMedia } from "@/lib/studio/download-media"
import { cn } from "@/lib/utils"

import { ReportButton } from "./report-dialog"

/**
 * The share page of a published generation (`/g/[id]`, ui-inventory §4.6.3
 * and §4.6.5): the media on a blurred backdrop, and a panel with the author
 * (anonymized), the prompt, the details and the actions: Recreate (the
 * generator with this model, prompt and settings), Download, Copy link,
 * Report (signed in) and, for the owner, Unpublish.
 */
export function PublicationView({
  generation,
  rows,
}: {
  generation: PublicGeneration
  rows: DetailRow[]
}) {
  const [index, setIndex] = useState(0)
  const output = generation.outputs[index] ?? generation.cover
  const isVideo = output.kind === "video"
  const backdrop = generation.outputs.find((o) => o.kind === "image")?.url

  return (
    <div className="relative flex min-h-full flex-1 flex-col overflow-x-clip md:flex-row">
      {backdrop ? (
        <img
          aria-hidden
          src={backdrop}
          alt=""
          className="pointer-events-none absolute inset-0 size-full scale-125 object-cover opacity-30 blur-3xl"
        />
      ) : null}
      <section
        aria-label="Media"
        className="relative flex min-h-[52vh] flex-1 flex-col items-center justify-center gap-3 p-4 md:min-h-0 md:p-8"
      >
        <div
          className="relative w-full overflow-hidden rounded-xl bg-black/40 shadow-2xl"
          style={{
            aspectRatio: aspectOf(output, generation.aspect),
            maxWidth: `calc((100dvh - 12rem) * ${aspectOf(output, generation.aspect)})`,
          }}
        >
          {isVideo ? (
            <video
              key={output.url}
              src={output.url}
              controls
              autoPlay
              muted
              loop
              playsInline
              className="absolute inset-0 size-full object-contain"
              aria-label={`Video: ${generation.prompt}`}
            />
          ) : (
            <img
              key={output.url}
              src={output.url}
              alt={generation.prompt || `Made with ${generation.modelLabel}`}
              className="absolute inset-0 size-full object-contain"
            />
          )}
        </div>
        {generation.outputs.length > 1 ? (
          <div className="flex max-w-full gap-2 overflow-x-auto p-1">
            {generation.outputs.map((item, n) => (
              <button
                key={item.url}
                type="button"
                aria-label={`Show result ${n + 1}`}
                aria-pressed={n === index}
                onClick={() => setIndex(n)}
                className={cn(
                  "relative size-14 shrink-0 overflow-hidden rounded-md border-2 outline-none focus-visible:ring-2 focus-visible:ring-ring",
                  n === index ? "border-white" : "border-transparent opacity-70"
                )}
              >
                {item.kind === "image" ? (
                  <img
                    src={item.url}
                    alt=""
                    loading="lazy"
                    className="size-full object-cover"
                  />
                ) : (
                  <span className="flex size-full items-center justify-center bg-white/10 text-xs">
                    {n + 1}
                  </span>
                )}
              </button>
            ))}
          </div>
        ) : null}
      </section>

      <aside className="relative flex w-full shrink-0 flex-col gap-5 border-t border-white/10 bg-[rgba(28,30,33,0.82)] p-4 backdrop-blur-xl md:m-3 md:w-[360px] md:rounded-[20px] md:border">
        <h1 className="sr-only">
          {generation.surface === "video" ? "Video" : "Image"} by{" "}
          {generation.author.handle}, made with {generation.modelLabel}
        </h1>
        <header className="flex items-center gap-3">
          <span
            aria-hidden
            className="flex size-10 shrink-0 items-center justify-center rounded-full bg-white/10 text-sm font-semibold"
          >
            {generation.author.initial}
          </span>
          <div className="flex min-w-0 flex-1 flex-col">
            <span className="truncate text-sm font-medium">
              {generation.author.handle}
            </span>
            <span className="text-xs text-muted-foreground">
              {generation.isOwner ? "You" : "Creator"}
            </span>
          </div>
          <Tooltip>
            <TooltipTrigger
              render={
                <Link
                  href="/community"
                  aria-label="Back to Community"
                  className="q-close q-close-md"
                />
              }
            >
              <X className="size-5" />
            </TooltipTrigger>
            <TooltipContent>Back to Community</TooltipContent>
          </Tooltip>
        </header>

        <PromptBlock prompt={generation.prompt} />

        <section
          aria-labelledby="details-title"
          className="flex flex-col gap-2"
        >
          <h2
            id="details-title"
            className="text-xs font-semibold tracking-wide text-muted-foreground uppercase"
          >
            Details
          </h2>
          <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-1.5 text-sm">
            <Row label="Model" value={generation.modelLabel} />
            <Row
              label="Type"
              value={generation.surface === "video" ? "Video" : "Image"}
            />
            {generation.preset ? (
              <Row
                label="Effect"
                value={
                  <Link
                    href={`/effects/${generation.preset.slug}`}
                    className="underline-offset-4 hover:underline focus-visible:underline focus-visible:outline-none"
                  >
                    {generation.preset.title}
                  </Link>
                }
              />
            ) : null}
            {rows.map((row) => (
              <Row key={row.id} label={row.label} value={row.value} />
            ))}
            <Row label="Created" value={<Time ms={generation.createdAt} />} />
            <Row
              label="Published"
              value={<Time ms={generation.publishedAt} />}
            />
          </dl>
        </section>

        <div className="mt-auto flex flex-col gap-2">
          <Link
            href={generation.recreateHref}
            className={cn(
              buttonVariants({ size: "lg" }),
              "h-11 w-full rounded-[10px] text-sm font-semibold"
            )}
          >
            <Repeat2 aria-hidden />
            Recreate
          </Link>
          <div className="flex items-center gap-2">
            <Button
              variant="outline"
              size="lg"
              className="h-10 flex-1"
              onClick={() => void downloadMedia(output.url)}
            >
              <Download aria-hidden />
              Download
            </Button>
            <CopyLinkButton />
            {generation.isOwner ? null : (
              <ReportButton generationId={generation.id} />
            )}
          </div>
          {generation.isOwner ? <UnpublishButton id={generation.id} /> : null}
        </div>
      </aside>
    </div>
  )
}

function aspectOf(
  output: { width?: number; height?: number },
  fallback: number
): number {
  const value =
    output.width && output.height ? output.width / output.height : fallback
  return Math.min(3, Math.max(0.33, value || 1))
}

function Row({ label, value }: { label: string; value: ReactNode }) {
  return (
    <div className="contents">
      <dt className="text-muted-foreground">{label}</dt>
      <dd className="truncate text-right tabular-nums">{value}</dd>
    </div>
  )
}

/** Local time once mounted; the server renders the date only (no mismatch). */
function Time({ ms }: { ms: number }) {
  const date = new Date(ms)
  return (
    <time dateTime={date.toISOString()} suppressHydrationWarning>
      {date.toLocaleDateString("en-US", {
        year: "numeric",
        month: "short",
        day: "numeric",
      })}
    </time>
  )
}

function PromptBlock({ prompt }: { prompt: string }) {
  const [copied, setCopied] = useState(false)
  const [expanded, setExpanded] = useState(false)
  const text = prompt.trim()
  if (!text) return null
  const long = text.length > 280
  return (
    <section aria-labelledby="prompt-title" className="flex flex-col gap-2">
      <div className="flex items-center justify-between gap-2">
        <h2
          id="prompt-title"
          className="inline-flex items-center gap-1.5 text-xs font-semibold tracking-wide text-muted-foreground uppercase"
        >
          <Sparkles aria-hidden className="size-3.5" />
          Prompt
        </h2>
        <Button
          variant="outline"
          size="xs"
          onClick={() => {
            void navigator.clipboard?.writeText(text).then(() => {
              setCopied(true)
              window.setTimeout(() => setCopied(false), 1500)
            })
          }}
        >
          {copied ? <Check aria-hidden /> : <Copy aria-hidden />}
          {copied ? "Copied" : "Copy"}
        </Button>
      </div>
      <p
        className={cn(
          "text-sm leading-6 break-words whitespace-pre-line",
          long && !expanded && "line-clamp-6"
        )}
      >
        {text}
      </p>
      {long ? (
        <button
          type="button"
          onClick={() => setExpanded((value) => !value)}
          className="self-start text-sm font-medium text-muted-foreground hover:text-foreground focus-visible:underline focus-visible:outline-none"
        >
          {expanded ? "Show less" : "Show all"}
        </button>
      ) : null}
    </section>
  )
}

function CopyLinkButton() {
  const [copied, setCopied] = useState(false)
  const label = copied ? "Link copied" : "Copy link"
  return (
    <Tooltip>
      <TooltipTrigger
        render={
          <Button
            variant="outline"
            size="icon-lg"
            aria-label={label}
            onClick={() => {
              void navigator.clipboard
                ?.writeText(window.location.href)
                .then(() => {
                  setCopied(true)
                  window.setTimeout(() => setCopied(false), 1500)
                })
            }}
          />
        }
      >
        {copied ? <Check /> : <Link2 />}
      </TooltipTrigger>
      <TooltipContent>{label}</TooltipContent>
    </Tooltip>
  )
}

function UnpublishButton({ id }: { id: string }) {
  const router = useRouter()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  return (
    <div className="flex flex-col gap-1.5">
      <Button
        variant="ghost"
        size="lg"
        className="h-10 w-full"
        disabled={busy}
        onClick={async () => {
          setBusy(true)
          setError(null)
          try {
            const result = await unpublishGeneration({ id })
            if (!result.ok) {
              setError(result.error)
              return
            }
            router.replace("/assets")
            router.refresh()
          } catch {
            setError("Could not unpublish. Try again.")
          } finally {
            setBusy(false)
          }
        }}
      >
        {busy ? <Loader2 className="animate-spin" /> : <EyeOff aria-hidden />}
        Unpublish
      </Button>
      {error ? (
        <p role="alert" className="text-center text-xs text-destructive">
          {error}
        </p>
      ) : null}
    </div>
  )
}
