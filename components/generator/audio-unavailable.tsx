import Link from "next/link"
import { ArrowRight, AudioLines, FolderClock, Info } from "lucide-react"

import { MenuIcon } from "@/components/site/nav-icons"
import { soundModelLinks } from "@/lib/site/explore"
import { generatorHref } from "@/lib/site/nav-menus"

/** Bars of the decorative waveform (fixed, so server and client agree). */
const WAVE = [
  12, 22, 34, 18, 46, 30, 58, 40, 26, 52, 64, 44, 30, 56, 38, 24, 48, 60, 36,
  20, 42, 28, 16, 32, 50, 26, 14,
]

/**
 * The honest Audio state (decision 13.21) in the generator layout of
 * decision 13.7: the panel holds a plain "not available yet" card where the
 * model card goes and links to video models that make sound natively; there
 * is no Generate button and no fake model. The canvas is the (empty) audio
 * history. `/audio` renders the full generator instead as soon as the catalog
 * has a verified audio model.
 */
export function AudioUnavailable() {
  const links = soundModelLinks()
  return (
    <div className="flex min-h-full flex-col gap-2 p-2 [--gen-panel-w:20rem] md:h-full md:min-h-0 md:flex-row">
      <aside
        aria-labelledby="audio-panel-title"
        className="flex shrink-0 flex-col gap-3 overflow-hidden rounded-[20px] border border-(--hairline) bg-(--panel-bg) p-2 md:min-h-0 md:w-(--gen-panel-w) md:overflow-y-auto"
      >
        <div className="flex items-center gap-2 px-2 pt-2">
          <span className="flex size-9 items-center justify-center rounded-xl bg-(--surface-strong)">
            <AudioLines aria-hidden className="size-5" />
          </span>
          <h1
            id="audio-panel-title"
            className="font-heading text-[20px] leading-7 font-bold uppercase"
          >
            Audio
          </h1>
        </div>
        <div
          role="status"
          className="flex flex-col gap-2 rounded-xl border border-white/10 bg-white/[0.03] p-4"
        >
          <p className="flex items-center gap-2 text-base leading-6 font-semibold">
            <Info
              aria-hidden
              className="size-4 shrink-0 text-q-text-secondary"
            />
            Audio generation isn&apos;t available yet
          </p>
          <p className="text-sm leading-5 font-normal text-q-text-secondary">
            No audio model is available through our generation provider yet. As
            soon as one is verified it appears here. Until then, these video
            models generate sound together with the picture:
          </p>
        </div>
        <ul
          className="flex flex-col gap-1"
          aria-label="Video models with sound"
        >
          {links.map((link) => (
            <li key={link.id}>
              <Link
                href={link.href}
                className="grid grid-cols-[40px_minmax(0,1fr)_16px] items-center gap-3 rounded-xl p-2 transition-colors outline-none hover:bg-white/5 focus-visible:ring-2 focus-visible:ring-ring"
              >
                <span className="flex size-10 items-center justify-center rounded-xl bg-(--surface-strong)">
                  <MenuIcon icon={link.icon} className="size-5" />
                </span>
                <span className="flex min-w-0 flex-col">
                  <span className="truncate font-heading text-[14px] leading-5 font-medium">
                    {link.title}
                  </span>
                  <span className="truncate text-[13px] leading-[18px] text-[#898A8B]">
                    {link.note}
                  </span>
                </span>
                <ArrowRight
                  aria-hidden
                  className="size-4 text-q-text-secondary"
                />
              </Link>
            </li>
          ))}
        </ul>
      </aside>

      <section
        aria-labelledby="audio-canvas-title"
        className="relative flex min-h-[70dvh] min-w-0 flex-1 flex-col rounded-[20px] border border-white/10 bg-(--panel-bg) px-3 pt-2 pb-3 md:min-h-0 md:px-4"
      >
        <header className="flex shrink-0 items-center gap-2 px-0.5 py-1.5 text-sm font-medium text-q-text-secondary">
          <FolderClock aria-hidden className="size-4" />
          History
        </header>
        <div className="relative flex flex-1 items-center justify-center overflow-hidden rounded-xl px-6 py-12 text-center">
          <div
            aria-hidden
            className="pointer-events-none absolute inset-0"
            style={{
              backgroundImage:
                "radial-gradient(rgba(255,255,255,0.08) 1px, transparent 1px)",
              backgroundSize: "24px 24px",
              maskImage:
                "radial-gradient(ellipse 70% 65% at 50% 50%, #000 0%, transparent 78%)",
              WebkitMaskImage:
                "radial-gradient(ellipse 70% 65% at 50% 50%, #000 0%, transparent 78%)",
            }}
          />
          <div className="relative flex max-w-[520px] flex-col items-center gap-6">
            <div
              aria-hidden
              className="flex h-20 items-center gap-[5px] rounded-3xl border border-white/10 bg-white/[0.03] px-6"
            >
              {WAVE.map((height, index) => (
                <span
                  key={index}
                  className="w-[5px] rounded-full bg-gradient-to-t from-white/25 to-white/70"
                  style={{ height: `${Math.round(height * 0.9)}%` }}
                />
              ))}
            </div>
            <div className="flex flex-col gap-2">
              <h2
                id="audio-canvas-title"
                className="font-heading text-[24px] leading-7 font-bold tracking-[-0.03em] uppercase md:text-[40px] md:leading-[44px]"
              >
                No audio yet
              </h2>
              <p className="text-base leading-6 font-normal text-q-text-secondary">
                Your audio will collect here once audio generation opens. For
                now, make clips with sound in the video generator.
              </p>
            </div>
            <Link
              href={generatorHref("video", links[0]?.id)}
              className="inline-flex h-10 items-center gap-2 rounded-[10px] border border-white/10 px-4 text-sm leading-5 font-semibold transition-colors outline-none hover:bg-white/5 focus-visible:ring-2 focus-visible:ring-ring"
            >
              Make a video with sound
              <ArrowRight aria-hidden className="size-4" />
            </Link>
          </div>
        </div>
      </section>
    </div>
  )
}
