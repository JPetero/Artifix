import Link from "next/link"
import {
  ChevronLeft,
  Film,
  Image as ImageIcon,
  Music,
  Sparkles,
  Type,
} from "lucide-react"

import { JustifiedRows } from "@/components/community/community-tile"
import { buttonVariants } from "@/components/ui/button"
import type { DetailRow } from "@/lib/community/details"
import type { CommunityItem } from "@/lib/community/types"
import { splitTemplate } from "@/lib/presets/template"
import type { PresetInput, PresetView } from "@/lib/presets/types"
import { cn } from "@/lib/utils"

import { EffectCover } from "./effect-cover"
import { EffectTile, tileAspect } from "./effect-tile"

const INPUT_ICON = { image: ImageIcon, video: Film, audio: Music } as const

/**
 * One effect (brief §9 /effects/[slug], ui-inventory §4.5.2): a large looping
 * preview, the title and description, the model it runs on, what to attach,
 * the prompt it sends, then community examples made with it and related
 * effects. "Use effect" opens the generator with the effect applied
 * (`/<surface>?preset=<slug>`).
 */
export function EffectDetail({
  preset,
  settings,
  examples,
  related,
}: {
  preset: PresetView
  settings: DetailRow[]
  examples: CommunityItem[]
  related: PresetView[]
}) {
  const aspect = tileAspect(preset.aspect)
  const template = splitTemplate(preset.promptTemplate)
  return (
    <div className="mx-auto flex w-full max-w-[1320px] flex-col gap-10 px-4 pt-4 pb-12 md:px-8 md:pt-6">
      <div className="flex flex-col gap-4">
        <Link
          href="/effects"
          className="inline-flex h-8 w-fit items-center gap-1 rounded-lg bg-white/5 pr-3 pl-2 text-sm font-medium transition-colors hover:bg-white/10 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
        >
          <ChevronLeft aria-hidden className="size-4" />
          All effects
        </Link>

        <div className="grid gap-6 md:grid-cols-[minmax(0,1fr)_380px] lg:gap-10">
          <div className="flex items-start justify-center">
            <div
              className="relative w-full overflow-hidden rounded-2xl bg-(--surface-bg)"
              style={{
                aspectRatio: aspect,
                maxWidth: `calc(min(68dvh, 720px) * ${aspect})`,
              }}
            >
              <EffectCover
                coverUrl={preset.coverUrl}
                coverKind={preset.coverKind}
                seed={preset.slug}
                label={`${preset.title} preview`}
                eager
              />
            </div>
          </div>

          <div className="flex flex-col gap-6">
            <div className="flex flex-col gap-3">
              <Link
                href={`/effects?category=${preset.categoryKey}`}
                className="w-fit rounded-full bg-white/5 px-2.5 py-1 text-xs font-medium text-muted-foreground transition-colors hover:bg-white/10 hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
              >
                {preset.category}
              </Link>
              <h1 className="font-heading text-[28px] leading-8 font-bold tracking-[-0.03em] uppercase md:text-[48px] md:leading-[52px]">
                {preset.title}
              </h1>
              {preset.description ? (
                <p className="text-sm leading-6 text-muted-foreground md:text-base">
                  {preset.description}
                </p>
              ) : null}
            </div>

            <Link
              href={preset.href}
              className={cn(
                buttonVariants({ size: "lg" }),
                "h-12 w-full rounded-xl text-base font-semibold md:w-auto md:self-start md:px-6"
              )}
            >
              <Sparkles aria-hidden />
              Use effect
            </Link>

            <section
              aria-labelledby="inputs-title"
              className="flex flex-col gap-2"
            >
              <h2
                id="inputs-title"
                className="text-xs font-semibold tracking-wide text-muted-foreground uppercase"
              >
                What you need
              </h2>
              <ul className="flex flex-col gap-2">
                {preset.inputs.map((input) => (
                  <InputRow key={input.role} input={input} />
                ))}
                <li className="flex items-center gap-3 rounded-xl border border-white/8 bg-white/[0.03] p-3">
                  <span className="flex size-9 shrink-0 items-center justify-center rounded-full border border-white/15">
                    <Type aria-hidden className="size-4" />
                  </span>
                  <span className="flex min-w-0 flex-1 flex-col">
                    <span className="text-sm font-medium">
                      {template.hasSlot ? "Your subject" : "Extra direction"}
                    </span>
                    <span className="text-xs text-muted-foreground">
                      {template.hasSlot
                        ? `A few words, e.g. “${preset.subjectHint ?? "the subject"}”`
                        : "Optional: add details to the prompt"}
                    </span>
                  </span>
                  <Badge required={template.hasSlot && !preset.subjectHint} />
                </li>
              </ul>
            </section>

            <section
              aria-labelledby="prompt-title"
              className="flex flex-col gap-2"
            >
              <h2
                id="prompt-title"
                className="text-xs font-semibold tracking-wide text-muted-foreground uppercase"
              >
                Prompt
              </h2>
              <p className="rounded-xl border border-white/8 bg-white/[0.03] p-3 text-sm leading-6">
                {template.before}
                {template.hasSlot ? (
                  <span className="rounded-md bg-primary/15 px-1.5 py-0.5 font-medium text-foreground">
                    {preset.subjectHint ?? "your subject"}
                  </span>
                ) : null}
                {template.after}
              </p>
            </section>

            <section
              aria-labelledby="setup-title"
              className="flex flex-col gap-2"
            >
              <h2
                id="setup-title"
                className="text-xs font-semibold tracking-wide text-muted-foreground uppercase"
              >
                Setup
              </h2>
              <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-1.5 text-sm">
                <dt className="text-muted-foreground">Model</dt>
                <dd className="truncate text-right">{preset.modelLabel}</dd>
                <dt className="text-muted-foreground">Output</dt>
                <dd className="text-right">
                  {preset.surface === "video" ? "Video" : "Image"}
                </dd>
                {settings.map((row) => (
                  <div key={row.id} className="contents">
                    <dt className="text-muted-foreground">{row.label}</dt>
                    <dd className="truncate text-right tabular-nums">
                      {row.value}
                    </dd>
                  </div>
                ))}
              </dl>
            </section>
          </div>
        </div>
      </div>

      {examples.length > 0 ? (
        <section
          aria-labelledby="examples-title"
          className="flex flex-col gap-4"
        >
          <h2
            id="examples-title"
            className="font-heading text-lg font-bold tracking-[-0.02em] uppercase md:text-2xl"
          >
            Made with {preset.title}
          </h2>
          <JustifiedRows
            items={examples}
            label={`Community generations made with ${preset.title}`}
          />
        </section>
      ) : null}

      {related.length > 0 ? (
        <section
          aria-labelledby="related-title"
          className="flex flex-col gap-4"
        >
          <div className="flex items-end justify-between gap-4">
            <h2
              id="related-title"
              className="font-heading text-lg font-bold tracking-[-0.02em] uppercase md:text-2xl"
            >
              More effects
            </h2>
            <Link
              href="/effects"
              className="text-sm font-medium text-muted-foreground hover:text-foreground focus-visible:underline focus-visible:outline-none"
            >
              View all
            </Link>
          </div>
          <ul className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-6">
            {related.map((item) => (
              <li key={item.slug}>
                <EffectTile preset={{ ...item, aspect: 3 / 4 }} compact />
              </li>
            ))}
          </ul>
        </section>
      ) : null}
    </div>
  )
}

function InputRow({ input }: { input: PresetInput }) {
  const Icon = INPUT_ICON[input.kind]
  return (
    <li className="flex items-center gap-3 rounded-xl border border-dashed border-white/15 bg-white/[0.03] p-3">
      <span className="flex size-9 shrink-0 items-center justify-center rounded-full border border-white/15">
        <Icon aria-hidden className="size-4" />
      </span>
      <span className="flex min-w-0 flex-1 flex-col">
        <span className="text-sm font-medium">{input.label}</span>
        <span className="text-xs text-muted-foreground">
          {input.hint ??
            (input.kind === "image" ? "PNG, JPG or WebP" : "MP4 or MOV")}
        </span>
      </span>
      <Badge required={input.required} />
    </li>
  )
}

function Badge({ required }: { required: boolean }) {
  return (
    <span
      className={cn(
        "shrink-0 rounded-md px-1.5 py-0.5 text-[11px] leading-4 font-medium",
        required
          ? "bg-white/10 text-foreground"
          : "bg-white/5 text-muted-foreground"
      )}
    >
      {required ? "Required" : "Optional"}
    </span>
  )
}
