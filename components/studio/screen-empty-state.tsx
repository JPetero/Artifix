/* eslint-disable @next/next/no-img-element */
import type { ReactNode } from "react"

import { SiteMediaFill } from "@/components/site/site-media"
import { PLACEHOLDER_COVER_PREFIX } from "@/lib/presets/types"
import { siteMediaKey } from "@/lib/site/media-keys"
import { cn } from "@/lib/utils"

/** One "how it works" step card (the generator's empty state, brief §9). */
export interface ScreenEmptyStateStep {
  title: ReactNode
  description: ReactNode
  /** The card's picture: our own art (a diagram of the step). */
  art: ReactNode
}

export interface ScreenEmptyStateContent {
  /** Three representative images (the default composition). */
  images?: readonly [string, string, string]
  title: ReactNode
  description: ReactNode
  /**
   * Step cards instead of the image composition: the title becomes the big
   * uppercase headline and the steps sit below it (generator empty state).
   */
  steps?: readonly ScreenEmptyStateStep[]
}

export interface ScreenEmptyStateProps extends ScreenEmptyStateContent {
  action?: ReactNode
  className?: string
}

/** Cerulean and violet light behind the empty state. */
const GLOW =
  "radial-gradient(45% 55% at 25% 15%, rgba(29,172,214,0.16) 0%, transparent 70%), radial-gradient(40% 50% at 80% 25%, rgba(139,92,246,0.14) 0%, transparent 70%)"

const DOTS_MASK =
  "radial-gradient(ellipse 70% 65% at 50% 50%, #000 0%, transparent 78%)"

/** Shared full-screen empty state. The preview shows representative generations from this app. */
export function ScreenEmptyState({
  images,
  title,
  description,
  steps,
  action,
  className,
}: ScreenEmptyStateProps) {
  return (
    <div
      className={cn(
        "relative flex min-h-0 flex-1 items-center justify-center overflow-hidden px-6 py-12 text-center",
        steps?.length &&
          "min-h-fit items-start overflow-visible px-4 py-10 md:min-h-0 md:overflow-y-auto md:px-8 md:py-16",
        className
      )}
    >
      <div
        aria-hidden
        className="pointer-events-none absolute inset-0"
        style={{ backgroundImage: GLOW }}
      />
      <div
        aria-hidden
        className="pointer-events-none absolute inset-0"
        style={{
          backgroundImage:
            "radial-gradient(rgba(255,255,255,0.08) 1px, transparent 1px)",
          backgroundSize: "24px 24px",
          maskImage: DOTS_MASK,
          WebkitMaskImage: DOTS_MASK,
        }}
      />
      {steps?.length ? (
        <div className="relative flex w-full max-w-[1040px] flex-col gap-8 text-left md:gap-10">
          <div className="flex flex-col gap-2">
            <h2 className="font-heading text-[28px] leading-8 font-bold tracking-[-0.03em] text-foreground uppercase md:text-[40px] md:leading-[48px]">
              {title}
            </h2>
            <p className="max-w-[640px] text-sm leading-5 text-muted-foreground">
              {description}
            </p>
          </div>
          <ol className="grid grid-cols-1 gap-6 sm:grid-cols-3 sm:gap-6 lg:gap-10">
            {steps.map((step, index) => (
              <li key={index} className="flex min-w-0 flex-col gap-3">
                <div
                  aria-hidden
                  className="relative aspect-[4/3] w-full overflow-hidden rounded-2xl border border-white/5 bg-white/[0.03]"
                >
                  {step.art}
                </div>
                <h3 className="font-heading text-[18px] leading-6 font-bold text-foreground uppercase md:text-[20px] md:leading-7">
                  {step.title}
                </h3>
                <p className="text-sm leading-5 text-muted-foreground">
                  {step.description}
                </p>
              </li>
            ))}
          </ol>
          {action != null ? <div className="flex">{action}</div> : null}
        </div>
      ) : (
        <div className="relative flex w-full max-w-[444px] flex-col items-center gap-6">
          {images ? (
            <div className="relative h-[105px] w-full" aria-hidden>
              <div className="absolute top-2.5 left-0 h-[85px] w-[38%] overflow-hidden rounded-2xl opacity-70">
                <SiteMediaFill mediaKey={emptySlot(images[0], 1)}>
                  <img
                    src={images[0]}
                    alt=""
                    className="size-full object-cover"
                  />
                </SiteMediaFill>
                <span className="absolute inset-0 bg-black/30" />
              </div>
              <div className="absolute top-2.5 right-0 h-[85px] w-[38%] overflow-hidden rounded-2xl opacity-70">
                <SiteMediaFill mediaKey={emptySlot(images[2], 3)}>
                  <img
                    src={images[2]}
                    alt=""
                    className="size-full object-cover"
                  />
                </SiteMediaFill>
                <span className="absolute inset-0 bg-black/30" />
              </div>
              <div className="absolute inset-y-0 left-1/2 z-[1] w-[41.5%] -translate-x-1/2 overflow-hidden rounded-[20px] border border-white/10 bg-white/5 shadow-[inset_0_0_20px_rgba(255,255,255,0.48),0_8px_24px_rgba(0,0,0,0.24)]">
                <SiteMediaFill mediaKey={emptySlot(images[1], 2)}>
                  <img
                    src={images[1]}
                    alt=""
                    className="size-full object-cover"
                  />
                </SiteMediaFill>
              </div>
            </div>
          ) : null}
          <div className="flex flex-col items-center gap-1">
            <h2 className="text-q-headline-sm-semi-bold text-foreground">
              {title}
            </h2>
            <p className="text-sm text-muted-foreground">{description}</p>
          </div>
          {action != null ? (
            <div className="flex items-center justify-center">{action}</div>
          ) : null}
        </div>
      )}
    </div>
  )
}

/** Our cover art in an empty state gives way to its showcase slot (decision 13.34). */
function emptySlot(src: string, slot: 1 | 2 | 3): string | undefined {
  return src.startsWith(PLACEHOLDER_COVER_PREFIX)
    ? siteMediaKey.empty(slot)
    : undefined
}
