/* eslint-disable @next/next/no-img-element */
import { AudioLines, Clapperboard, Image as ImageIcon } from "lucide-react"

import type { Category, ModelEntry } from "@/generation/catalog"
import { cn } from "@/lib/utils"

/**
 * Our own art for a model (the model card and picker): a gradient per
 * category, tinted per model, with the maker's mark. The model card shows
 * the family's showcase media instead once it exists (decision 13.34).
 * Decorative only.
 */

const CATEGORY_HUES: Readonly<Record<Category, readonly [number, number]>> = {
  GENERAL: [212, 262],
  CINEMATIC: [24, 192],
  FAST: [268, 312],
  EDIT: [340, 20],
  MOTION: [150, 196],
  DESIGN: [28, 52],
  PORTRAIT: [320, 350],
  MARKETING: [196, 232],
  CHARACTER: [236, 280],
}

function hash(text: string): number {
  let value = 0
  for (const char of text) value = (value * 31 + char.charCodeAt(0)) | 0
  return Math.abs(value)
}

/** The gradient behind a model (stable per id). */
export function modelGradient(
  entry: Pick<ModelEntry, "id" | "category">
): string {
  const [a, b] = CATEGORY_HUES[entry.category]
  const shift = (hash(entry.id) % 24) - 12
  return `radial-gradient(120% 90% at 85% 10%, hsl(${b + shift} 70% 55% / 0.55) 0%, transparent 60%), linear-gradient(135deg, hsl(${a + shift} 45% 22%) 0%, hsl(${b + shift} 50% 14%) 100%)`
}

export function ModelMark({
  entry,
  className,
}: {
  entry: Pick<ModelEntry, "icon" | "surface">
  className?: string
}) {
  if (entry.icon)
    return (
      <img
        src={`/model-icons/${entry.icon}.svg`}
        alt=""
        aria-hidden
        // The SVGs draw in currentColor, which an <img> resolves to black.
        className={cn("object-contain brightness-0 invert", className)}
      />
    )
  const Glyph =
    entry.surface === "image"
      ? ImageIcon
      : entry.surface === "audio"
        ? AudioLines
        : Clapperboard
  return <Glyph aria-hidden className={className} />
}

export function ModelArt({
  entry,
  className,
}: {
  entry: Pick<ModelEntry, "id" | "category" | "icon" | "surface">
  className?: string
}) {
  return (
    <div
      aria-hidden
      className={cn("fx-grain absolute inset-0 overflow-hidden", className)}
    >
      {/* A slow pan keeps the card alive until showcase media replaces it. */}
      <div
        className="fx-art-pan absolute inset-0"
        style={{ backgroundImage: modelGradient(entry) }}
      />
      <div
        className="absolute inset-0 opacity-60"
        style={{
          backgroundImage:
            "radial-gradient(rgba(255,255,255,0.14) 1px, transparent 1px)",
          backgroundSize: "12px 12px",
          maskImage:
            "radial-gradient(70% 80% at 80% 30%, #000 0%, transparent 75%)",
          WebkitMaskImage:
            "radial-gradient(70% 80% at 80% 30%, #000 0%, transparent 75%)",
        }}
      />
      <ModelMark
        entry={entry}
        className="absolute top-1/2 right-6 size-16 -translate-y-1/2 text-white opacity-20"
      />
    </div>
  )
}
