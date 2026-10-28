import type { Metadata } from "next"
import Link from "next/link"
import { notFound } from "next/navigation"

import { MODELS } from "@/generation/catalog"
import type { ModelEntry } from "@/generation/catalog/types"
import { BRAND_NAME } from "@/lib/brand"
import { visibleModels } from "@/lib/providers/config"
import { generatorHref } from "@/lib/site/nav-menus"

/**
 * One public page per model (decision 13.75), for people searching for a
 * model by name: what it does, what it is best for, and a button into its
 * generator. Hidden and unverified models 404. Copy comes from the catalog
 * only; no prices or claims beyond it.
 */

export const dynamic = "force-dynamic"

type Props = { params: Promise<{ id: string }> }

function findModel(id: string): ModelEntry | undefined {
  return visibleModels(MODELS).find((model) => model.id === id)
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const model = findModel((await params).id)
  if (!model) return {}
  return {
    title: `${model.label} online`,
    description: `Generate ${model.surface} with ${model.label} on ${BRAND_NAME}. ${model.description}`,
  }
}

export default async function ModelPage({ params }: Props) {
  const model = findModel((await params).id)
  if (!model) notFound()
  const related = visibleModels(MODELS)
    .filter((other) => other.surface === model.surface && other.id !== model.id)
    .slice(0, 6)
  return (
    <div className="mx-auto flex w-full max-w-[760px] flex-col gap-10 px-4 py-10 md:py-16">
      <header className="flex flex-col gap-3">
        <Link
          href="/models"
          className="text-sm text-q-text-secondary underline-offset-4 hover:underline"
        >
          All models
        </Link>
        <h1 className="font-heading text-[32px] leading-10 font-bold tracking-[-0.03em] uppercase md:text-[44px] md:leading-[52px]">
          {model.label}
        </h1>
        <p className="text-q-body-md-regular text-q-text-secondary">
          {model.description}
        </p>
        <div className="flex flex-wrap gap-3 pt-2">
          <Link
            href={generatorHref(model.surface, model.id)}
            className="rounded-full bg-primary px-5 py-2.5 text-sm font-semibold text-primary-foreground transition-opacity hover:opacity-90"
          >
            Try {model.label}
          </Link>
          <Link
            href="/pricing"
            className="rounded-full border border-white/[0.12] px-5 py-2.5 text-sm font-semibold transition-colors hover:bg-white/[0.06]"
          >
            See pricing
          </Link>
        </div>
      </header>
      <section aria-labelledby="best-for" className="flex flex-col gap-3">
        <h2 id="best-for" className="text-xl font-semibold">
          Best for
        </h2>
        <p className="text-q-text-secondary">{model.bestFor}</p>
      </section>
      <section aria-labelledby="why" className="flex flex-col gap-3">
        <h2 id="why" className="text-xl font-semibold">
          Why use it on {BRAND_NAME}
        </h2>
        <ul className="list-disc space-y-1.5 pl-5 text-q-text-secondary">
          <li>Every model on every plan, with one credit balance.</li>
          <li>The price of each run shows before you start.</li>
          <li>Failed or blocked runs refund their credits automatically.</li>
          <li>Your generations stay in your private library.</li>
        </ul>
      </section>
      {related.length > 0 ? (
        <section aria-labelledby="related" className="flex flex-col gap-3">
          <h2 id="related" className="text-xl font-semibold">
            More {model.surface} models
          </h2>
          <ul className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            {related.map((other) => (
              <li key={other.id}>
                <Link
                  href={`/models/${other.id}`}
                  className="flex h-full flex-col gap-1 rounded-2xl border border-white/[0.08] bg-white/[0.03] p-4 transition-colors hover:bg-white/[0.06]"
                >
                  <span className="font-semibold">{other.label}</span>
                  <span className="text-[13px] leading-5 text-q-text-secondary">
                    {other.bestFor}
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
    </div>
  )
}
