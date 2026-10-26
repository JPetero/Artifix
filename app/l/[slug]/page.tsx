import type { Metadata } from "next"
import { notFound } from "next/navigation"
import { cache } from "react"

import { AgeGate } from "@/components/link-pages/age-gate"
import {
  LinkPageBackdrop,
  LinkPageView,
} from "@/components/link-pages/link-page-view"
import { getPublicLinkPage } from "@/lib/link-pages/read"
import { settleWithin } from "@/lib/site/server"

type Params = Promise<{ slug: string }>

/** One read per request, shared by the metadata and the page. */
const readPage = cache((slug: string) =>
  settleWithin(getPublicLinkPage(slug), 5_000, null, "link page read")
)

function summary(bio: string, name: string): string {
  const text = bio.replace(/\s+/g, " ").trim()
  if (!text) return `${name}'s links`
  return text.length > 160 ? `${text.slice(0, 159).trimEnd()}…` : text
}

export async function generateMetadata({
  params,
}: {
  params: Params
}): Promise<Metadata> {
  const page = await readPage((await params).slug)
  if (!page)
    return { title: "Not found", robots: { index: false, follow: false } }
  // Adult pages stay out of search engines, and their previews say nothing
  // beyond the name (decision 13.64).
  if (page.adult)
    return {
      title: page.displayName,
      description: `${page.displayName}'s links (18+).`,
      robots: { index: false, follow: false },
      referrer: "no-referrer",
    }
  const description = summary(page.bio, page.displayName)
  return {
    title: page.displayName,
    description,
    referrer: "no-referrer",
    openGraph: {
      title: page.displayName,
      description,
      ...(page.avatarUrl ? { images: [{ url: page.avatarUrl }] } : {}),
    },
  }
}

/**
 * A public link-in-bio page (decision 13.64), outside both route groups:
 * its own standalone shell with no site header or footer. Anyone can open
 * it; an unknown or disabled page is a 404. Adult pages show the 18+ gate
 * before anything else.
 */
export default async function PublicLinkPage({ params }: { params: Params }) {
  const page = await readPage((await params).slug)
  if (!page) notFound()
  const content = (
    <main id="main" className="flex flex-1 flex-col">
      <LinkPageView page={page} />
    </main>
  )
  return (
    <LinkPageBackdrop className="min-h-svh pb-(--consent-inset)">
      {page.adult ? <AgeGate slug={page.slug}>{content}</AgeGate> : content}
    </LinkPageBackdrop>
  )
}
