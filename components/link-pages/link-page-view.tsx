/* eslint-disable @next/next/no-img-element -- the avatar is served from our own storage; no image proxy. */
import Link from "next/link"
import { ArrowUpRight, Bot } from "lucide-react"

import { BRAND_NAME } from "@/lib/brand"
import { displayDomain, type LinkPageButton } from "@/lib/link-pages/validate"
import { cn } from "@/lib/utils"

/**
 * The link-in-bio page itself (decision 13.64): avatar, name, the
 * "AI-generated character" label, bio and one big button per link. Each
 * button is a plain link to its real destination and shows that
 * destination's domain, so nothing is cloaked. Server-safe; the editor's
 * live preview renders the same component.
 */

export type LinkPageViewData = {
  displayName: string
  bio: string
  avatarUrl: string | null
  buttons: LinkPageButton[]
  aiCharacter: boolean
}

const FOCUS =
  "outline-none focus-visible:ring-2 focus-visible:ring-white/80 focus-visible:ring-offset-2 focus-visible:ring-offset-[#0b0c0f]"

/** The page's backdrop: dark, with a soft colour glow behind the avatar. */
export function LinkPageBackdrop({
  children,
  className,
}: {
  children: React.ReactNode
  className?: string
}) {
  return (
    <div
      className={cn(
        "relative isolate flex flex-col overflow-hidden bg-[#0b0c0f] text-white",
        className
      )}
    >
      <div
        aria-hidden
        className="pointer-events-none absolute inset-x-0 top-0 -z-10 h-[420px] bg-[radial-gradient(60%_70%_at_50%_0%,rgba(122,92,255,0.35),rgba(38,154,255,0.12)_55%,transparent_100%)]"
      />
      {children}
    </div>
  )
}

export function AiCharacterBadge() {
  return (
    <span className="inline-flex items-center gap-1.5 rounded-full border border-[#8fb8ff]/40 bg-[#3b6cff]/20 px-3 py-1 text-[13px] leading-5 font-semibold text-[#cfe0ff]">
      <Bot aria-hidden className="size-4 shrink-0" />
      AI-generated character
    </span>
  )
}

function Avatar({ url, name }: { url: string | null; name: string }) {
  const initial = name.trim().charAt(0).toUpperCase() || "?"
  return (
    <div className="size-24 shrink-0 overflow-hidden rounded-full bg-white/10 ring-2 ring-white/20 ring-offset-4 ring-offset-[#0b0c0f]">
      {url ? (
        <img
          src={url}
          alt={`${name}'s picture`}
          className="size-full object-cover"
          width={96}
          height={96}
        />
      ) : (
        <span
          aria-hidden
          className="flex size-full items-center justify-center text-4xl font-bold text-white/80"
        >
          {initial}
        </span>
      )}
    </div>
  )
}

function LinkButton({
  button,
  preview,
}: {
  button: LinkPageButton
  preview: boolean
}) {
  const domain = displayDomain(button.url)
  const body = (
    <>
      <span className="flex min-w-0 flex-1 flex-col items-center text-center">
        <span className="w-full truncate text-base leading-6 font-semibold">
          {button.label || "Untitled link"}
        </span>
        <span className="w-full truncate text-[13px] leading-5 text-white/60">
          {domain ?? "Link not valid yet"}
        </span>
      </span>
      <ArrowUpRight aria-hidden className="size-5 shrink-0 text-white/60" />
    </>
  )
  const box =
    "flex min-h-16 w-full items-center gap-3 rounded-2xl border border-white/15 bg-white/[0.07] px-5 py-3 backdrop-blur-sm transition-colors"
  // In the editor's preview an unfinished URL is not a link yet.
  if (!domain || !button.label) {
    if (!preview) return null
    return <div className={cn(box, "border-dashed opacity-70")}>{body}</div>
  }
  return (
    <a
      href={button.url}
      target="_blank"
      rel="noopener noreferrer"
      className={cn(box, "hover:border-white/30 hover:bg-white/[0.12]", FOCUS)}
    >
      {body}
      <span className="sr-only"> (opens {domain} in a new tab)</span>
    </a>
  )
}

export function LinkPageView({
  page,
  preview = false,
}: {
  page: LinkPageViewData
  /** The editor's live preview: unfinished buttons show as placeholders. */
  preview?: boolean
}) {
  const name = page.displayName.trim() || "Your name"
  return (
    <div className="mx-auto flex w-full max-w-[460px] flex-1 flex-col items-center px-4 pt-12 pb-6">
      <Avatar url={page.avatarUrl} name={name} />
      {preview ? (
        <p className="mt-5 text-center text-2xl leading-8 font-bold tracking-[-0.02em] break-words">
          {name}
        </p>
      ) : (
        <h1 className="mt-5 text-center text-2xl leading-8 font-bold tracking-[-0.02em] break-words">
          {name}
        </h1>
      )}
      {page.aiCharacter ? (
        <div className="mt-2">
          <AiCharacterBadge />
        </div>
      ) : null}
      {page.bio ? (
        <p className="mt-4 max-w-[400px] text-center text-[15px] leading-6 break-words whitespace-pre-line text-white/80">
          {page.bio}
        </p>
      ) : null}
      <ul className="mt-8 flex w-full flex-col gap-3">
        {page.buttons.map((button, index) => (
          <li key={index}>
            <LinkButton button={button} preview={preview} />
          </li>
        ))}
      </ul>
      <footer className="mt-auto pt-12 text-center text-xs leading-4 text-white/50">
        {preview ? (
          <span>Made with {BRAND_NAME}</span>
        ) : (
          <Link href="/" className={cn("hover:text-white/80", FOCUS)}>
            Made with {BRAND_NAME}
          </Link>
        )}
      </footer>
    </div>
  )
}
