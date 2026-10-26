/* eslint-disable @next/next/no-img-element -- avatars are served from our own storage; no image proxy. */
import type { Metadata } from "next"
import Link from "next/link"
import { redirect } from "next/navigation"

import { Badge, EmptyState, FOCUS, Panel } from "@/components/admin/admin-ui"
import { CreateLinkPageForm } from "@/components/link-pages/create-link-page-form"
import { getEnv } from "@/lib/env"
import { listOwnedLinkPages } from "@/lib/link-pages/read"
import { linkPagePath, MAX_PAGES_PER_USER } from "@/lib/link-pages/validate"
import { getViewer, settleWithin } from "@/lib/site/server"

export const metadata: Metadata = { title: "Link pages" }

/**
 * /link-pages (decision 13.64): the user's link-in-bio pages and the form
 * that makes a new one. Signed-in only (proxy.ts redirects; this page
 * checks the session itself).
 */
export default async function LinkPagesPage() {
  const viewer = await getViewer()
  if (!viewer) redirect("/login?callbackUrl=%2Flink-pages")
  const pages = await settleWithin(
    listOwnedLinkPages(viewer.id),
    5_000,
    [],
    "link pages read"
  )
  const origin = getEnv().APP_URL
  const full = pages.length >= MAX_PAGES_PER_USER

  return (
    <div className="mx-auto flex w-full max-w-[960px] flex-col gap-4 px-4 py-6 md:py-10">
      <header className="flex flex-col gap-1">
        <h1 className="font-heading text-[28px] leading-8 font-bold tracking-[-0.03em] uppercase md:text-[36px] md:leading-10">
          Link pages
        </h1>
        <p className="text-sm leading-5 text-muted-foreground">
          A link-in-bio page for each character: a picture, a short bio and up
          to 8 buttons. Put its address in your Instagram bio.
        </p>
      </header>
      <Panel title="New page">
        {full ? (
          <p className="text-sm leading-5 text-muted-foreground">
            You have {MAX_PAGES_PER_USER} pages, the most one account can keep.
            Delete one to make another.
          </p>
        ) : (
          <CreateLinkPageForm origin={origin} />
        )}
      </Panel>
      <Panel title="Your pages">
        {pages.length === 0 ? (
          <EmptyState>
            No link pages yet. Pick an address above to make your first.
          </EmptyState>
        ) : (
          <ul className="flex flex-col gap-2">
            {pages.map((page) => (
              <li
                key={page.id}
                className="flex flex-wrap items-center gap-3 rounded-xl bg-white/[0.03] p-3"
              >
                <div className="size-11 shrink-0 overflow-hidden rounded-full bg-white/10">
                  {page.avatarUrl ? (
                    <img
                      src={page.avatarUrl}
                      alt=""
                      className="size-full object-cover"
                      loading="lazy"
                    />
                  ) : (
                    <span
                      aria-hidden
                      className="flex size-full items-center justify-center font-bold text-white/70"
                    >
                      {page.displayName.charAt(0).toUpperCase()}
                    </span>
                  )}
                </div>
                <div className="flex min-w-0 flex-1 flex-col">
                  <Link
                    href={`/link-pages/${page.id}`}
                    className={`truncate font-semibold hover:underline ${FOCUS}`}
                  >
                    {page.displayName}
                  </Link>
                  <span className="truncate text-[13px] text-muted-foreground">
                    {linkPagePath(page.slug)} · {page.buttons.length}{" "}
                    {page.buttons.length === 1 ? "button" : "buttons"}
                  </span>
                </div>
                <span className="flex flex-wrap items-center gap-1">
                  {page.disabled ? <Badge tone="bad">Disabled</Badge> : null}
                  {page.adult ? <Badge tone="warn">18+ gate</Badge> : null}
                  {page.aiCharacter ? (
                    <Badge tone="info">AI label</Badge>
                  ) : null}
                </span>
                <Link
                  href={`/link-pages/${page.id}`}
                  className={`inline-flex h-9 items-center rounded-[10px] bg-white/5 px-3 text-sm font-semibold hover:bg-white/10 ${FOCUS}`}
                >
                  Edit
                </Link>
              </li>
            ))}
          </ul>
        )}
      </Panel>
    </div>
  )
}
