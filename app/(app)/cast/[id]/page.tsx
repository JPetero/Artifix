import type { Metadata } from "next"
import { notFound, redirect } from "next/navigation"

import { CastEditor } from "@/components/cast/cast-editor"
import { getOwnedCastMember, listOwnedCast } from "@/lib/cast/read"
import { getViewer, settleWithin } from "@/lib/site/server"

type Params = Promise<{ id: string }>

export const metadata: Metadata = { title: "Cast" }

/**
 * /cast/[id] (decision 13.78): edit one Cast member and shoot with it.
 * Signed out goes to /login; another user's (or an unknown) member is a 404.
 */
export default async function CastMemberPage({ params }: { params: Params }) {
  const [{ id }, viewer] = await Promise.all([params, getViewer()])
  if (!viewer)
    redirect(`/login?callbackUrl=${encodeURIComponent(`/cast/${id}`)}`)
  const [member, cast] = await Promise.all([
    settleWithin(getOwnedCastMember(id, viewer.id), 5_000, null, "cast read"),
    settleWithin(listOwnedCast(viewer.id), 5_000, [], "cast list read"),
  ])
  if (!member) notFound()
  return <CastEditor key={member.id} member={member} cast={cast} />
}
