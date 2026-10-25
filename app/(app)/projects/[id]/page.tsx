import type { Metadata } from "next"
import { notFound, redirect } from "next/navigation"

import { LibraryScreen } from "@/components/library/library-screen"
import { getOwnedProject } from "@/lib/library/read"
import { isLibraryTab } from "@/lib/library/types"
import { firstParam, type SearchParams } from "@/lib/site/params"
import { getViewer, settleWithin } from "@/lib/site/server"

type Params = Promise<{ id: string }>

export const metadata: Metadata = { title: "Project" }

/**
 * One project (brief §9 /projects/[id]): the library feed filtered by
 * `projectId`, with rename and delete through ProjectActions. Signed out
 * goes to /login; another user's (or an unknown) project is a 404.
 */
export default async function ProjectPage({
  params,
  searchParams,
}: {
  params: Params
  searchParams: SearchParams
}) {
  const [{ id }, query, viewer] = await Promise.all([
    params,
    searchParams,
    getViewer(),
  ])
  if (!viewer)
    redirect(`/login?callbackUrl=${encodeURIComponent(`/projects/${id}`)}`)
  const project = await settleWithin(
    getOwnedProject(id, viewer.id),
    5_000,
    null,
    "project read"
  )
  if (!project) notFound()
  const tab = firstParam(query.tab)
  return (
    <LibraryScreen
      key={project.id}
      view={{ kind: "project", projectId: project.id, name: project.name }}
      initialTab={isLibraryTab(tab) && tab !== "uploads" ? tab : "all"}
    />
  )
}
