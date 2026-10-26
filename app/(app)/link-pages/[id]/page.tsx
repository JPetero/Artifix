import type { Metadata } from "next"
import { notFound, redirect } from "next/navigation"

import { LinkPageEditor } from "@/components/link-pages/link-page-editor"
import { getEnv } from "@/lib/env"
import { getOwnedLinkPage, listAvatarOptions } from "@/lib/link-pages/read"
import { getViewer, settleWithin } from "@/lib/site/server"

type Params = Promise<{ id: string }>

export const metadata: Metadata = { title: "Edit link page" }

/**
 * /link-pages/[id] (decision 13.64): edit one page with a live preview,
 * copy its address or open it. Signed out goes to /login; another user's
 * (or an unknown) page is a 404.
 */
export default async function EditLinkPagePage({ params }: { params: Params }) {
  const [{ id }, viewer] = await Promise.all([params, getViewer()])
  if (!viewer)
    redirect(`/login?callbackUrl=${encodeURIComponent(`/link-pages/${id}`)}`)
  const page = await settleWithin(
    getOwnedLinkPage(id, viewer.id),
    5_000,
    null,
    "link page read"
  )
  if (!page) notFound()
  const avatars = await settleWithin(
    listAvatarOptions(viewer.id),
    5_000,
    [],
    "avatar options read"
  )
  return (
    <LinkPageEditor
      key={page.id}
      page={page}
      avatars={avatars}
      origin={getEnv().APP_URL}
    />
  )
}
