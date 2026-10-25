import type { Metadata } from "next"
import { redirect } from "next/navigation"

import { LibraryScreen } from "@/components/library/library-screen"
import { isLibraryTab } from "@/lib/library/types"
import { firstParam, type SearchParams } from "@/lib/site/params"
import { getViewer } from "@/lib/site/server"

export const metadata: Metadata = { title: "Assets" }

/**
 * The user's library (brief §9 /assets): generations by kind, uploads, the
 * projects sidebar and bulk actions. proxy.ts already sends cookie-less
 * visitors to /login; a stale cookie lands here signed out and is sent
 * there too. `?tab=image|video|audio|uploads` opens a tab.
 */
export default async function AssetsPage({
  searchParams,
}: {
  searchParams: SearchParams
}) {
  const [viewer, params] = await Promise.all([getViewer(), searchParams])
  if (!viewer) redirect("/login?callbackUrl=%2Fassets")
  const tab = firstParam(params.tab)
  return (
    <LibraryScreen
      view={{ kind: "all" }}
      initialTab={isLibraryTab(tab) ? tab : "all"}
    />
  )
}
