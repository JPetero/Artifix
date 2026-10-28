import type { Metadata } from "next"
import Link from "next/link"

import { MODELS } from "@/generation/catalog"
import type { Surface } from "@/generation/catalog/types"
import { BRAND_NAME } from "@/lib/brand"
import { visibleModels } from "@/lib/providers/config"

/**
 * The public model directory (decision 13.75): one link per model a user
 * can pick, grouped by surface, each to its own page. Search engines find
 * the models here and through the sitemap.
 */

export const metadata: Metadata = {
  title: "AI models",
  description: `Every image, video and audio model on ${BRAND_NAME}, with what each one is best for. One account and one credit balance for all of them.`,
}

export const dynamic = "force-dynamic"

const SURFACES: readonly { id: Surface; title: string }[] = [
  { id: "image", title: "Image models" },
  { id: "video", title: "Video models" },
  { id: "audio", title: "Audio models" },
]

export default function ModelsPage() {
  const models = visibleModels(MODELS)
  return (
    <div className="mx-auto flex w-full max-w-[1100px] flex-col gap-10 px-4 py-10 md:py-16">
      <header className="flex flex-col gap-3">
        <h1 className="font-heading text-[32px] leading-10 font-bold tracking-[-0.03em] uppercase md:text-[44px] md:leading-[52px]">
          AI models
        </h1>
        <p className="text-q-body-md-regular text-q-text-secondary">
          Every model on {BRAND_NAME}, on every plan, with one credit balance.
          Each run&apos;s price shows on the Generate button before you start.
        </p>
      </header>
      {SURFACES.map(({ id, title }) => {
        const list = models.filter((model) => model.surface === id)
        if (list.length === 0) return null
        return (
          <section
            key={id}
            aria-labelledby={`models-${id}`}
            className="flex flex-col gap-4"
          >
            <h2 id={`models-${id}`} className="text-xl font-semibold">
              {title}
            </h2>
            <ul className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {list.map((model) => (
                <li key={model.id}>
                  <Link
                    href={`/models/${model.id}`}
                    className="flex h-full flex-col gap-1.5 rounded-2xl border border-white/[0.08] bg-white/[0.03] p-4 transition-colors hover:bg-white/[0.06]"
                  >
                    <span className="text-[15px] leading-5 font-semibold">
                      {model.label}
                    </span>
                    <span className="text-[13px] leading-5 text-q-text-secondary">
                      {model.bestFor}
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          </section>
        )
      })}
    </div>
  )
}
