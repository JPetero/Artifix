"use client"

import { useMemo, useState } from "react"
import { Shuffle } from "lucide-react"

import { Button } from "@/components/ui/button"
import { enumOptions } from "@/lib/studios/fields"
import {
  buildRoll,
  initialRollForm,
  MAX_ROLL_SCENES,
  ROLL_ENGINES,
  SCENE_PACKS,
  withEngine,
  type RollEngine,
} from "@/lib/studios/photo-roll"
import { randomSeed } from "@/lib/studios/plane"
import { getStudio } from "@/lib/studios/registry"

import { SingleAssetField } from "./asset-field"
import {
  ChoiceCards,
  ChoiceChips,
  LookupChoice,
  SceneList,
  Step,
  TextBlock,
} from "./controls"
import { GenerateBar } from "./generate-bar"
import { RunsOn, StudioFrame, Summary } from "./studio-frame"
import { useStudioRunner } from "./use-studio-runner"

const STUDIO = getStudio("photo-roll")!

const ENGINES: { value: RollEngine; label: string; description: string }[] = [
  {
    value: "photo",
    label: "From a photo",
    description: "Every scene starts from your photo of the subject",
  },
  {
    value: "describe",
    label: "From a description",
    description: "Describe the subject once, photoreal results",
  },
  {
    value: "draft",
    label: "Quick drafts",
    description: "Fast, low-cost previews of the idea",
  },
]
const BATCH = enumOptions(ROLL_ENGINES.describe, "batchSize")

export function PhotoRollStudio() {
  const runner = useStudioRunner(STUDIO.models, "image")
  // The seed is random per visit and never rendered, so SSR and the
  // browser agree on the markup.
  const [form, setForm] = useState(() => initialRollForm())
  const build = useMemo(() => buildRoll(form), [form])
  const model = ROLL_ENGINES[form.engine]
  const aspects = useMemo(() => enumOptions(model, "aspectRatio"), [model])
  const soul = form.engine !== "draft"
  const scenes = form.scenes.filter((scene) => scene.trim()).length
  const perScene = soul ? Number(form.perScene) : 1

  const aside = (
    <>
      <Summary
        title="Your roll"
        rows={[
          { label: "Scenes", value: String(scenes) },
          { label: "Images", value: String(scenes * perScene) },
          { label: "Format", value: form.aspectRatio },
        ]}
      />
      <RunsOn model={model} detail="one generation per scene" />
      <GenerateBar
        runner={runner}
        build={build}
        label="Develop roll"
        note="Keep this page open until every scene is sent."
      />
    </>
  )

  return (
    <StudioFrame runner={runner} aside={aside}>
      <Step index={1} title="Pick the subject">
        <ChoiceCards
          label="Start from"
          options={ENGINES}
          value={form.engine}
          onChange={(engine) =>
            setForm((current) => withEngine(current, engine))
          }
        />
        {form.engine === "photo" ? (
          <SingleAssetField
            label="Subject photo"
            required
            hint="A clear photo of the person or thing"
            kind="image"
            value={form.photo}
            onChange={(photo) => setForm((current) => ({ ...current, photo }))}
          />
        ) : (
          <TextBlock
            label="Subject"
            value={form.subject}
            onChange={(subject) =>
              setForm((current) => ({ ...current, subject }))
            }
            placeholder="A young chef with a red bandana and a denim apron"
            rows={2}
          />
        )}
      </Step>
      <Step
        index={2}
        title="List the scenes"
        description="One line per photo. Start from a pack or write your own."
        aside={
          <div className="flex flex-wrap gap-1.5" aria-label="Scene packs">
            {SCENE_PACKS.map((pack) => (
              <Button
                key={pack.id}
                variant="outline"
                size="xs"
                onClick={() =>
                  setForm((current) => ({
                    ...current,
                    scenes: [...pack.scenes],
                  }))
                }
              >
                {pack.label}
              </Button>
            ))}
          </div>
        }
      >
        <SceneList
          label="Scenes"
          scenes={form.scenes}
          onChange={(next) =>
            setForm((current) => ({ ...current, scenes: next }))
          }
          max={MAX_ROLL_SCENES}
          placeholder="crossing a busy street at golden hour"
        />
      </Step>
      <Step
        index={3}
        title="Lock the look"
        description="One style, one seed and one format for the whole roll."
      >
        {soul ? (
          <LookupChoice
            label="Style"
            source="soul-styles-v2"
            value={form.styleId}
            onChange={(styleId) =>
              setForm((current) => ({ ...current, styleId }))
            }
            signedIn={runner.signedIn}
            noneLabel="No style"
          />
        ) : null}
        <ChoiceChips
          label="Aspect ratio"
          options={aspects}
          value={form.aspectRatio}
          onChange={(aspectRatio) =>
            setForm((current) => ({ ...current, aspectRatio }))
          }
        />
        {soul ? (
          <ChoiceChips
            label="Images per scene"
            options={BATCH}
            value={form.perScene}
            onChange={(next) =>
              setForm((current) => ({ ...current, perScene: next }))
            }
          />
        ) : null}
        <div className="flex items-center justify-between gap-4">
          <span className="flex flex-col">
            <span className="text-sm font-medium">Seed</span>
            <span className="text-xs text-muted-foreground">
              Every scene shares one seed, which keeps the roll consistent
            </span>
          </span>
          <Button
            variant="outline"
            size="sm"
            onClick={() =>
              setForm((current) => ({ ...current, seed: randomSeed() }))
            }
          >
            <Shuffle aria-hidden />
            New seed
          </Button>
        </div>
      </Step>
    </StudioFrame>
  )
}
