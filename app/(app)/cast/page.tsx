/* eslint-disable @next/next/no-img-element -- Cast images are served from our own storage; no image proxy. */
import type { Metadata } from "next"
import Link from "next/link"
import { redirect } from "next/navigation"

import { EmptyState, FOCUS, Panel } from "@/components/admin/admin-ui"
import { CastTabs } from "@/components/cast/cast-tabs"
import { CreateCastForm } from "@/components/cast/create-cast-form"
import {
  CAST_KIND_LABELS,
  CAST_KINDS,
  MAX_MEMBERS_PER_USER,
} from "@/lib/cast/model"
import { listOwnedCast } from "@/lib/cast/read"
import { getViewer, settleWithin } from "@/lib/site/server"

export const metadata: Metadata = {
  title: "Cast",
  description:
    "Your characters, outfits, locations and products, kept consistent in every shot.",
}

/**
 * /cast (decision 13.78): the user's Cast library, grouped by kind, and the
 * form that adds a member. Signed-in only (proxy.ts redirects; this page
 * checks the session itself).
 */
export default async function CastPage() {
  const viewer = await getViewer()
  if (!viewer) redirect("/login?callbackUrl=%2Fcast")
  const members = await settleWithin(
    listOwnedCast(viewer.id),
    5_000,
    [],
    "cast read"
  )
  const full = members.length >= MAX_MEMBERS_PER_USER

  return (
    <div className="mx-auto flex w-full max-w-[1100px] flex-col gap-4 px-4 py-6 md:py-10">
      <header className="flex flex-col gap-3">
        <CastTabs active="cast" />
        <h1 className="font-heading text-[28px] leading-8 font-bold tracking-[-0.03em] uppercase md:text-[36px] md:leading-10">
          Cast
        </h1>
        <p className="max-w-[720px] text-sm leading-5 text-muted-foreground">
          Build a character once and keep the same face in every image and
          video. Give them outfits, places and products, then shoot them in any
          scene and make them move.
        </p>
      </header>
      <Panel title="Add to your Cast">
        {full ? (
          <p className="text-sm leading-5 text-muted-foreground">
            Your Cast holds {MAX_MEMBERS_PER_USER} entries, the most one account
            can keep. Delete one to add another.
          </p>
        ) : (
          <CreateCastForm />
        )}
      </Panel>
      {members.length === 0 ? (
        <Panel title="Your Cast">
          <EmptyState>
            Nothing here yet. Start with a character: name them above, pick
            their traits and generate a portrait.
          </EmptyState>
        </Panel>
      ) : (
        CAST_KINDS.map((kind) => {
          const list = members.filter((member) => member.kind === kind)
          if (!list.length) return null
          return (
            <Panel key={kind} title={CAST_KIND_LABELS[kind].many}>
              <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5">
                {list.map((member) => {
                  const cover =
                    member.images[0]?.url ?? member.looks[0]?.images[0]?.url
                  return (
                    <li key={member.id}>
                      <Link
                        href={`/cast/${member.id}`}
                        className={`group flex flex-col gap-2 rounded-xl bg-white/[0.03] p-2 hover:bg-white/[0.06] ${FOCUS}`}
                      >
                        <span className="aspect-[3/4] overflow-hidden rounded-lg bg-white/5">
                          {cover ? (
                            <img
                              src={cover}
                              alt=""
                              loading="lazy"
                              className="size-full object-cover"
                            />
                          ) : (
                            <span
                              aria-hidden
                              className="flex size-full items-center justify-center text-3xl font-bold text-white/40"
                            >
                              {member.name.charAt(0).toUpperCase()}
                            </span>
                          )}
                        </span>
                        <span className="flex flex-col px-1">
                          <span className="truncate text-sm font-semibold group-hover:underline">
                            {member.name}
                          </span>
                          <span className="text-xs text-muted-foreground">
                            {member.kind === "character"
                              ? `${member.looks.length} ${member.looks.length === 1 ? "look" : "looks"}`
                              : `${member.images.length} ${member.images.length === 1 ? "image" : "images"}`}
                          </span>
                        </span>
                      </Link>
                    </li>
                  )
                })}
              </ul>
            </Panel>
          )
        })
      )}
    </div>
  )
}
