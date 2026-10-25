"use client"

import { useMemo, useState } from "react"

import { ShotEditor } from "@/components/studio/shot-editor"
import {
  encodeShots,
  shotsDuration,
  shotsOf,
} from "@/generation/catalog/structured"
import {
  enumOptions,
  rangeField,
  settingLabel,
  shotsField,
  type Option,
} from "@/lib/studios/fields"
import { getStudio } from "@/lib/studios/registry"
import {
  buildSequence,
  buildShot,
  CAMERA_KEYS,
  initialSequenceForm,
  initialShotForm,
  LOOK_KEYS,
  SEQUENCE_MODEL,
  SHOT_MODEL,
  SHOT_RECIPES,
  type DirectionKey,
} from "@/lib/studios/shot-director"
import { cn } from "@/lib/utils"

import { SingleAssetField, AssetField } from "./asset-field"
import {
  ChoiceCards,
  ChoiceChips,
  ChoiceSelect,
  Step,
  Stepper,
  TextBlock,
  ToggleRow,
} from "./controls"
import { GenerateBar } from "./generate-bar"
import { RunsOn, StudioFrame, Summary } from "./studio-frame"
import { useStudioRunner } from "./use-studio-runner"

const STUDIO = getStudio("shot-director")!
/** Lists longer than this render as a select. */
const CHIP_LIMIT = 8
/** References offered in the guided form (the model takes more). */
const MAX_REFERENCES = 8

type Control = { key: DirectionKey; label: string; options: Option[] }
const control = (key: DirectionKey): Control => ({
  key,
  label: settingLabel(SHOT_MODEL, key),
  options: enumOptions(SHOT_MODEL, key),
})
const CAMERA = CAMERA_KEYS.map(control)
const LOOK = LOOK_KEYS.map(control)
const SHOT_ASPECTS = enumOptions(SHOT_MODEL, "aspectRatio")
const SHOT_RESOLUTIONS = enumOptions(SHOT_MODEL, "resolution")
const SHOT_DURATION = rangeField(SHOT_MODEL, "duration")
const TIERS = enumOptions(SEQUENCE_MODEL, "tier")
const SEQUENCE_ASPECTS = enumOptions(SEQUENCE_MODEL, "aspectRatio")
const SHOTS_FIELD = shotsField(SEQUENCE_MODEL, "multiPrompt")

const ENGINES = [
  {
    value: "single" as const,
    label: "One directed shot",
    description: "A single take of up to 30 s with full camera control",
  },
  {
    value: "sequence" as const,
    label: "Shot sequence",
    description: "Up to six shots cut together in one clip",
  },
]

function labelOf(options: readonly Option[], value: string | undefined) {
  return options.find((option) => option.value === value)?.label ?? "Auto"
}

export function ShotDirectorStudio() {
  const runner = useStudioRunner(STUDIO.models, "video")
  const [engine, setEngine] = useState<"single" | "sequence">("single")
  const [shot, setShot] = useState(initialShotForm)
  const [sequence, setSequence] = useState(initialSequenceForm)
  const shotBuild = useMemo(() => buildShot(shot), [shot])
  const sequenceBuild = useMemo(() => buildSequence(sequence), [sequence])

  const setDirection = (key: DirectionKey, value: string) =>
    setShot((current) => {
      const direction = { ...current.direction }
      if (value) direction[key] = value
      else delete direction[key]
      return { ...current, direction }
    })
  const recipe = SHOT_RECIPES.find(
    (item) => JSON.stringify(item.direction) === JSON.stringify(shot.direction)
  )

  const directionControl = ({ key, label, options }: Control) => {
    const props = {
      label,
      options,
      value: shot.direction[key] ?? "",
      onChange: (value: string) => setDirection(key, value),
      auto: true,
    }
    return options.length > CHIP_LIMIT ? (
      <ChoiceSelect key={key} {...props} />
    ) : (
      <ChoiceChips key={key} {...props} />
    )
  }

  const single = engine === "single"
  const aside = single ? (
    <>
      <Summary
        title="Your shot"
        rows={[
          {
            label: "Camera",
            value: labelOf(CAMERA[0]!.options, shot.direction.cameraModel),
          },
          {
            label: "Movement",
            value: labelOf(CAMERA[3]!.options, shot.direction.cameraMovement),
          },
          {
            label: "Genre",
            value: labelOf(LOOK[2]!.options, shot.direction.genre),
          },
          { label: "Length", value: `${shot.duration} s` },
          {
            label: "Format",
            value: `${shot.aspectRatio} · ${shot.resolution}`,
          },
        ]}
      />
      <RunsOn
        model={SHOT_MODEL}
        detail={shot.references.length ? "with references" : undefined}
      />
      <GenerateBar runner={runner} build={shotBuild} label="Roll camera" />
    </>
  ) : (
    <>
      <Summary
        title="Your sequence"
        rows={[
          { label: "Shots", value: String(sequence.shots.length) },
          { label: "Total", value: `${shotsDuration(sequence.shots)} s` },
          { label: "Tier", value: labelOf(TIERS, sequence.tier) },
        ]}
      />
      <RunsOn model={SEQUENCE_MODEL} detail="Multi-shot" />
      <GenerateBar
        runner={runner}
        build={sequenceBuild}
        label="Roll sequence"
      />
    </>
  )

  return (
    <StudioFrame runner={runner} aside={aside}>
      <ChoiceCards
        label="What are you making?"
        options={ENGINES}
        value={engine}
        onChange={setEngine}
      />
      {single ? (
        <>
          <Step
            index={1}
            title="Write the scene"
            description="What happens, who is in it and where."
          >
            <TextBlock
              label="Scene"
              value={shot.scene}
              onChange={(scene) =>
                setShot((current) => ({ ...current, scene }))
              }
              placeholder="A detective lights a cigarette under a flickering streetlight as rain starts to fall"
              rows={4}
            />
            <AssetField
              label="Characters and places"
              hint="Images to keep consistent in the shot"
              kind="image"
              max={MAX_REFERENCES}
              value={shot.references}
              onChange={(references) =>
                setShot((current) => ({ ...current, references }))
              }
            />
          </Step>
          <Step
            index={2}
            title="Set up the camera"
            description="Start from a recipe or pick each control. Auto lets the director choose."
          >
            <div className="flex flex-wrap gap-2" aria-label="Recipes">
              {SHOT_RECIPES.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  aria-pressed={recipe?.id === item.id}
                  title={item.description}
                  onClick={() =>
                    setShot((current) => ({
                      ...current,
                      direction: { ...item.direction },
                    }))
                  }
                  className={cn(
                    "rounded-xl border px-3 py-2 text-left transition-colors focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none",
                    recipe?.id === item.id
                      ? "border-white/70 bg-white/10"
                      : "border-white/10 bg-white/[0.03] hover:bg-white/[0.06]"
                  )}
                >
                  <span className="block text-sm font-semibold">
                    {item.label}
                  </span>
                  <span className="block text-xs text-muted-foreground">
                    {item.description}
                  </span>
                </button>
              ))}
            </div>
            {CAMERA.map(directionControl)}
          </Step>
          <Step
            index={3}
            title="Light the look"
            description="Lighting, palette, genre, era and pacing."
          >
            {LOOK.map(directionControl)}
          </Step>
          <Step index={4} title="Format">
            <ChoiceChips
              label="Aspect ratio"
              options={SHOT_ASPECTS}
              value={shot.aspectRatio}
              onChange={(aspectRatio) =>
                setShot((current) => ({ ...current, aspectRatio }))
              }
            />
            <ChoiceChips
              label="Resolution"
              options={SHOT_RESOLUTIONS}
              value={shot.resolution}
              onChange={(resolution) =>
                setShot((current) => ({ ...current, resolution }))
              }
            />
            <Stepper
              label="Length"
              unit="s"
              value={shot.duration}
              min={SHOT_DURATION.min}
              max={SHOT_DURATION.max}
              onChange={(duration) =>
                setShot((current) => ({ ...current, duration }))
              }
            />
            <ToggleRow
              label="Sound"
              description="Generate dialogue, effects and ambience with the shot"
              checked={shot.audio}
              onChange={(audio) =>
                setShot((current) => ({ ...current, audio }))
              }
            />
          </Step>
        </>
      ) : (
        <>
          <Step
            index={1}
            title="Plan the shots"
            description="One line per shot and how long it lasts. They play in order."
          >
            <ShotEditor
              field={SHOTS_FIELD}
              value={encodeShots(sequence.shots)}
              onChange={(value) =>
                setSequence((current) => ({
                  ...current,
                  shots: shotsOf(value),
                }))
              }
            />
            <TextBlock
              label="The sequence in one line"
              optional
              value={sequence.summary}
              onChange={(summary) =>
                setSequence((current) => ({ ...current, summary }))
              }
              placeholder="A storm hits a lonely lighthouse at night"
              maxLength={2500}
              rows={2}
            />
          </Step>
          <Step index={2} title="Format">
            <SingleAssetField
              label="First frame"
              hint="The sequence opens on this image"
              kind="image"
              value={sequence.startFrame}
              onChange={(startFrame) =>
                setSequence((current) => ({ ...current, startFrame }))
              }
            />
            {sequence.startFrame ? null : (
              <ChoiceChips
                label="Aspect ratio"
                options={SEQUENCE_ASPECTS}
                value={sequence.aspectRatio}
                onChange={(aspectRatio) =>
                  setSequence((current) => ({ ...current, aspectRatio }))
                }
              />
            )}
            <ChoiceChips
              label="Tier"
              options={TIERS}
              value={sequence.tier}
              onChange={(tier) =>
                setSequence((current) => ({ ...current, tier }))
              }
            />
            <ToggleRow
              label="Sound"
              checked={sequence.sound}
              onChange={(sound) =>
                setSequence((current) => ({ ...current, sound }))
              }
            />
          </Step>
        </>
      )}
    </StudioFrame>
  )
}
