import type { ReactNode } from "react"
import Link from "next/link"

import { PRODUCT_NAME, SUPPORT_EMAIL } from "@/lib/brand"

/** The legal documents, in the order the footer and the consent link them. */
export const LEGAL_DOCUMENTS = [
  { href: "/legal/terms", title: "Terms of Use" },
  { href: "/legal/privacy", title: "Privacy Policy" },
  { href: "/legal/acceptable-use", title: "Acceptable Use Policy" },
] as const

export type LegalHref = (typeof LEGAL_DOCUMENTS)[number]["href"]

/** One section of a draft: what the final text must cover, for the lawyer to write. */
export type LegalSection = {
  id: string
  title: string
  /** What the section covers, in plain words. */
  points: readonly ReactNode[]
  /** A note to whoever writes the final text. */
  note?: string
}

/**
 * A draft legal page (decisions 13.18, 13.34): the structure of the final
 * document, section by section, clearly marked as a draft that the owner
 * replaces with their lawyer's text. Nothing here is legal advice or a
 * final term. It renders inside the marketing layout (header, <main>,
 * footer).
 */
export function LegalDraft({
  href,
  summary,
  sections,
}: {
  href: LegalHref
  /** One or two sentences: what the document is for. */
  summary: ReactNode
  sections: readonly LegalSection[]
}) {
  const doc = LEGAL_DOCUMENTS.find((d) => d.href === href)!
  return (
    <div className="px-4 py-6 md:px-8">
      <article className="mx-auto flex w-full max-w-2xl flex-col gap-6 py-10">
        <header className="flex flex-col gap-3">
          <p className="w-fit rounded-md bg-[#f5b94a]/15 px-2 py-0.5 text-xs leading-4 font-semibold tracking-wide text-[#f5b94a] uppercase">
            Draft
          </p>
          <h1 className="text-[28px] leading-9 font-semibold tracking-[-0.02em] md:text-3xl">
            {doc.title}
          </h1>
          <p className="text-q-body-sm-regular text-q-text-secondary">
            {PRODUCT_NAME} · Last updated: not yet published
          </p>
        </header>
        <div
          role="note"
          aria-label="Draft notice"
          className="flex flex-col gap-2 rounded-xl border border-[#f5b94a]/30 bg-[#f5b94a]/[0.06] px-4 py-3 text-q-body-sm-regular"
        >
          <p className="font-semibold text-foreground">
            Draft — to be replaced by the owner&apos;s legal text.
          </p>
          <p className="text-q-text-secondary">
            This page shows the outline the final {doc.title} will follow. It is
            not the final document and not legal advice, and nothing on it is a
            binding term yet. The final text will be published here before
            launch.
          </p>
        </div>
        <p className="text-q-body-md-regular text-q-text-secondary">
          {summary}
        </p>
        <nav aria-label="On this page" className="flex flex-col gap-2">
          <h2 className="text-q-body-sm-medium text-foreground">
            On this page
          </h2>
          <ol className="flex list-decimal flex-col gap-1 pl-5 text-q-body-sm-regular text-q-text-secondary">
            {sections.map((section) => (
              <li key={section.id}>
                <a
                  href={`#${section.id}`}
                  className="underline-offset-2 hover:text-foreground hover:underline focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
                >
                  {section.title}
                </a>
              </li>
            ))}
          </ol>
        </nav>
        {sections.map((section, index) => (
          <section
            key={section.id}
            id={section.id}
            aria-labelledby={`${section.id}-title`}
            className="flex scroll-mt-20 flex-col gap-2"
          >
            <h2
              id={`${section.id}-title`}
              className="text-q-body-lg-semi-bold text-foreground"
            >
              {index + 1}. {section.title}
            </h2>
            <ul className="flex list-disc flex-col gap-1.5 pl-5 text-q-body-sm-regular text-q-text-secondary">
              {section.points.map((point, n) => (
                <li key={n}>{point}</li>
              ))}
            </ul>
            {section.note ? (
              <p className="rounded-lg border border-dashed border-white/15 px-3 py-2 text-q-caption-sm-regular text-q-text-secondary">
                <span className="font-semibold text-foreground">
                  For the final text:
                </span>{" "}
                {section.note}
              </p>
            ) : null}
          </section>
        ))}
        <p className="text-q-body-sm-regular text-q-text-secondary">
          Questions? Email{" "}
          <a
            href={`mailto:${SUPPORT_EMAIL}`}
            className="text-foreground underline"
          >
            {SUPPORT_EMAIL}
          </a>
          .
        </p>
        <nav aria-label="Legal" className="flex flex-wrap gap-x-4 gap-y-2">
          {LEGAL_DOCUMENTS.filter((d) => d.href !== href).map((d) => (
            <Link
              key={d.href}
              href={d.href}
              className="text-q-body-sm-medium text-q-text-secondary underline hover:text-foreground"
            >
              {d.title}
            </Link>
          ))}
        </nav>
      </article>
    </div>
  )
}
