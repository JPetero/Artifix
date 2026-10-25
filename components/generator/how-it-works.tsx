import type { ReactNode } from "react"
import {
  AudioLines,
  Film,
  Image as ImageIcon,
  Move,
  Play,
  SlidersHorizontal,
  Sparkles,
  Type,
  Wand2,
} from "lucide-react"

import type { ScreenEmptyStateStep } from "@/components/studio/screen-empty-state"
import { modelsForSurface } from "@/generation/catalog"
import type { GeneratorTab, ModelEntry, Surface } from "@/generation/catalog"

import { ModelMark, modelGradient } from "./model-art"

/**
 * "How it works" (the canvas's explainer and its empty state, brief §9): a
 * big headline, a subline and three step cards per surface and tab. Our own
 * copy and CSS art (diagrams of the steps, not sample output).
 */

type Copy = {
  title: string
  description: string
  steps: readonly [StepCopy, StepCopy, StepCopy]
}
type StepCopy = { title: string; description: string; art: StepArt }
type StepArt = "media" | "prompt" | "models" | "result" | "source" | "motion"

const COPY: Record<Surface, Partial<Record<GeneratorTab, Copy>>> = {
  video: {
    create: {
      title: "Ideas in motion",
      description:
        "Start from a sentence, a single frame or a stack of references, then let the model you pick direct the shot.",
      steps: [
        {
          title: "Add a frame",
          description:
            "Drop in a start frame, references or nothing at all. Prompt-only works too.",
          art: "media",
        },
        {
          title: "Pick a model",
          description:
            "Choose the look, length and sound. Every model shows what it is best at.",
          art: "models",
        },
        {
          title: "Get your clip",
          description:
            "Generate and watch it land in your history, ready to download or share.",
          art: "result",
        },
      ],
    },
    edit: {
      title: "Rework any clip",
      description:
        "Change the weather, the style or a single object in footage you already have, without reshooting.",
      steps: [
        {
          title: "Add your video",
          description:
            "Upload the clip you want to change, plus any references.",
          art: "source",
        },
        {
          title: "Describe the change",
          description:
            "Say what should be different. The rest stays as it was.",
          art: "prompt",
        },
        {
          title: "Get the edit",
          description: "The edited clip keeps the source's framing and length.",
          art: "result",
        },
      ],
    },
    motion: {
      title: "Move any character",
      description:
        "Copy the motion of a reference clip onto a character from a single image.",
      steps: [
        {
          title: "Add the motion",
          description: "Upload a short clip whose movement you want to copy.",
          art: "source",
        },
        {
          title: "Add your character",
          description: "Pick one clear image of the character to animate.",
          art: "motion",
        },
        {
          title: "Get the performance",
          description: "Your character moves like the clip, in your scene.",
          art: "result",
        },
      ],
    },
  },
  image: {
    create: {
      title: "Images from a sentence",
      description:
        "Describe what you want to see, pick a model for the look, and get finished images in seconds.",
      steps: [
        {
          title: "Describe it",
          description:
            "Write what you imagine. Add references when a model takes them.",
          art: "prompt",
        },
        {
          title: "Pick a model",
          description:
            "Portraits, design, marketing or speed: each model has a strength.",
          art: "models",
        },
        {
          title: "Get your images",
          description:
            "Generate, then reuse, animate or download from your history.",
          art: "result",
        },
      ],
    },
    edit: {
      title: "Edit any image",
      description:
        "Restyle, retouch or rework a picture you already have with a short instruction.",
      steps: [
        {
          title: "Add your image",
          description:
            "Upload the picture to change, or pick one you generated.",
          art: "media",
        },
        {
          title: "Describe the change",
          description: "Say what should be different, in plain words.",
          art: "prompt",
        },
        {
          title: "Get the edit",
          description: "Compare, reuse the settings or keep editing.",
          art: "result",
        },
      ],
    },
  },
  audio: {},
}

/** The explainer copy for a surface and tab (falls back to Create). */
export function howItWorksCopy(
  surface: Surface,
  tab: GeneratorTab
): Copy | null {
  return COPY[surface][tab] ?? COPY[surface].create ?? null
}

function Glass({ children }: { children: ReactNode }) {
  return (
    <span className="flex size-10 items-center justify-center rounded-full border border-white/10 bg-white/10 shadow-[0_4px_12px_rgba(0,0,0,0.35)] backdrop-blur-md">
      {children}
    </span>
  )
}

function Art({ kind, models }: { kind: StepArt; models: ModelEntry[] }) {
  switch (kind) {
    case "media":
    case "source":
      return (
        <div className="absolute inset-4 flex flex-col items-center justify-center gap-3 rounded-xl border border-dashed border-white/15">
          <div className="flex -space-x-2">
            {kind === "source" ? (
              <Glass>
                <Film className="size-4" />
              </Glass>
            ) : (
              <>
                <Glass>
                  <ImageIcon className="size-4" />
                </Glass>
                <Glass>
                  <Film className="size-4" />
                </Glass>
                <Glass>
                  <AudioLines className="size-4" />
                </Glass>
              </>
            )}
          </div>
          <span className="h-2 w-24 rounded-full bg-white/10" />
          <span className="h-2 w-16 rounded-full bg-white/5" />
        </div>
      )
    case "prompt":
      return (
        <div className="absolute inset-4 flex flex-col gap-2 rounded-xl bg-white/[0.04] p-4">
          <Type className="size-4 text-muted-foreground" />
          <span className="h-2 w-[85%] rounded-full bg-white/15" />
          <span className="h-2 w-[70%] rounded-full bg-white/10" />
          <span className="h-2 w-[55%] rounded-full bg-white/10" />
          <span className="mt-auto flex items-center gap-2 self-start rounded-lg bg-white/5 px-2 py-1 text-[11px] text-muted-foreground">
            <Wand2 className="size-3" /> Enhance
          </span>
        </div>
      )
    case "models":
      return (
        <div className="absolute inset-4 flex flex-col justify-center gap-2">
          {models.length === 0
            ? // Prices still loading: rows without names, never a hidden model.
              [0, 1, 2].map((index) => (
                <div
                  key={index}
                  aria-hidden
                  className="h-12 rounded-xl border border-white/5 bg-white/[0.04]"
                  style={{ opacity: 1 - index * 0.25 }}
                />
              ))
            : null}
          {models.slice(0, 3).map((model, index) => (
            <div
              key={model.id}
              className="flex items-center gap-3 rounded-xl border border-white/5 bg-white/[0.04] p-2"
              style={{ opacity: 1 - index * 0.25 }}
            >
              <span
                className="flex size-8 shrink-0 items-center justify-center rounded-lg"
                style={{ backgroundImage: modelGradient(model) }}
              >
                <ModelMark entry={model} className="size-4 text-white" />
              </span>
              <span className="truncate text-xs font-medium">
                {model.label}
              </span>
            </div>
          ))}
          <span className="flex items-center gap-1.5 self-end rounded-lg bg-white/5 px-2 py-1 text-[11px] text-muted-foreground">
            <SlidersHorizontal className="size-3" /> Settings
          </span>
        </div>
      )
    case "motion":
      return (
        <div className="absolute inset-4 flex items-center justify-center gap-3">
          <span className="flex h-full max-h-28 w-20 items-center justify-center rounded-xl border border-white/10 bg-white/[0.06]">
            <ImageIcon className="size-5 text-muted-foreground" />
          </span>
          <Move className="size-5 text-muted-foreground" />
          <span className="flex h-full max-h-28 w-20 items-center justify-center rounded-xl border border-white/10 bg-white/[0.06]">
            <Film className="size-5 text-muted-foreground" />
          </span>
        </div>
      )
    case "result":
      return (
        <div className="absolute inset-4 flex items-center justify-center rounded-xl border-2 border-white/80 bg-[radial-gradient(80%_80%_at_70%_20%,rgba(255,255,255,0.18),transparent_60%),linear-gradient(135deg,#1d2a3a,#0f1113)]">
          <span className="flex size-12 items-center justify-center rounded-full bg-black/40 backdrop-blur-md">
            <Play className="size-5 fill-white text-white" />
          </span>
          <Sparkles className="absolute top-3 right-3 size-4 text-white/70" />
        </div>
      )
  }
}

/**
 * The three step cards for ScreenEmptyState. The model art names only
 * priced models: `unpriced` (useUnpricedModelIds) leaves out hidden ones
 * (Soul Cinema), and while it is null (prices loading) no names show.
 */
export function howItWorksSteps(
  surface: Surface,
  tab: GeneratorTab,
  unpriced: ReadonlySet<string> | null
): {
  title: string
  description: string
  steps: ScreenEmptyStateStep[]
} | null {
  const copy = howItWorksCopy(surface, tab)
  if (!copy) return null
  const models = unpriced
    ? modelsForSurface(surface, tab).filter((model) => !unpriced.has(model.id))
    : []
  return {
    title: copy.title,
    description: copy.description,
    steps: copy.steps.map((step) => ({
      title: step.title,
      description: step.description,
      art: <Art kind={step.art} models={models} />,
    })),
  }
}
