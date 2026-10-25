"use client"

import { useMemo, useState } from "react"
import { Clapperboard, UserRound } from "lucide-react"

import type { CardAction } from "@/components/studio/generation-card"
import { enumOptions } from "@/lib/studios/fields"
import {
  buildPersonaMotion,
  buildPersonaShots,
  buildSheet,
  initialPersonaMotionForm,
  initialPersonaShotsForm,
  initialSheetForm,
  MAX_PERSONA_SCENES,
  MOTION_MODEL,
  PERSONA_SCENE_IDEAS,
  SHEET_MODEL,
  SHOTS_MODEL,
} from "@/lib/studios/persona"
import type { StudioAsset } from "@/lib/studios/plane"
import { getStudio } from "@/lib/studios/registry"
import { runToLibraryItems } from "@/lib/studio/gallery-items"
import type { RunRecord } from "@/lib/studio/history"

import { SingleAssetField } from "./asset-field"
import {
  ChoiceChips,
  LookupChoice,
  SceneList,
  Step,
  TextBlock,
  ToggleRow,
} from "./controls"
import { GenerateBar } from "./generate-bar"
import { RunsOn, StudioFrame } from "./studio-frame"
import { useStudioRunner } from "./use-studio-runner"

const STUDIO = getStudio("persona-builder")!
const CHARACTER_TYPES = enumOptions(SHEET_MODEL, "characterType")
const ASPECTS = enumOptions(SHOTS_MODEL, "aspectRatio")
const BATCH = enumOptions(SHOTS_MODEL, "batchSize")
const TIERS = enumOptions(MOTION_MODEL, "tier")
const ORIENTATION = enumOptions(MOTION_MODEL, "characterOrientation")

function resultAsset(record: RunRecord, url: string): StudioAsset {
  const index = record.urls.indexOf(url)
  return { id: `${record.id}:${index}`, url, kind: "image" }
}

export function PersonaStudio() {
  const runner = useStudioRunner(STUDIO.models)
  const [sheet, setSheet] = useState(initialSheetForm)
  const [shots, setShots] = useState(initialPersonaShotsForm)
  const [motion, setMotion] = useState(initialPersonaMotionForm)
  const sheetBuild = useMemo(() => buildSheet(sheet), [sheet])
  const shotsBuild = useMemo(() => buildPersonaShots(shots), [shots])
  const motionBuild = useMemo(() => buildPersonaMotion(motion), [motion])

  // This page's finished images, offered in the character pickers.
  const images = useMemo(
    () =>
      runner.results
        .filter((record) => record.surface === "image")
        .flatMap(runToLibraryItems),
    [runner.results]
  )
  const sceneCount = shots.scenes.filter((scene) => scene.trim()).length

  const actions = (record: RunRecord, url: string): CardAction[] =>
    record.surface === "image"
      ? [
          {
            id: "use-shots",
            label: "Shoot this character",
            icon: UserRound,
            onSelect: () =>
              setShots((current) => ({
                ...current,
                character: resultAsset(record, url),
              })),
          },
          {
            id: "use-motion",
            label: "Make this one move",
            icon: Clapperboard,
            onSelect: () =>
              setMotion((current) => ({
                ...current,
                character: resultAsset(record, url),
              })),
          },
        ]
      : []

  return (
    <StudioFrame runner={runner} actions={actions}>
      <Step
        index={1}
        title="Design the character"
        description="Pick a type and give a direction, or start from your own photo. Every field is optional."
      >
        <ChoiceChips
          label="Character type"
          options={CHARACTER_TYPES}
          value={sheet.characterType}
          onChange={(characterType) =>
            setSheet((current) => ({ ...current, characterType }))
          }
        />
        <TextBlock
          label="Direction"
          optional
          value={sheet.brief}
          onChange={(brief) => setSheet((current) => ({ ...current, brief }))}
          placeholder="A sporty travel creator in her twenties, freckles, bright windbreaker"
          maxLength={4000}
          rows={3}
        />
        <SingleAssetField
          label="Start from a photo"
          hint="An identity photo the character is based on"
          kind="image"
          value={sheet.photo}
          onChange={(photo) => setSheet((current) => ({ ...current, photo }))}
        />
        <RunsOn model={SHEET_MODEL} detail="a character sheet" />
        <GenerateBar
          runner={runner}
          build={sheetBuild}
          label="Create character"
        />
      </Step>

      <Step
        index={2}
        title="Shoot it in new scenes"
        description="Each scene starts from the character image, so the look carries over. Faces can still drift a little between shots."
      >
        <SingleAssetField
          label="Character"
          required
          hint="Use “Shoot this character” on a result, or pick any image"
          kind="image"
          value={shots.character}
          onChange={(character) =>
            setShots((current) => ({ ...current, character }))
          }
          extra={images}
        />
        <SceneList
          label="Scenes"
          scenes={shots.scenes}
          onChange={(scenes) => setShots((current) => ({ ...current, scenes }))}
          max={MAX_PERSONA_SCENES}
          placeholder="Mirror selfie in a sunlit apartment"
          ideas={PERSONA_SCENE_IDEAS}
        />
        <ChoiceChips
          label="Aspect ratio"
          options={ASPECTS}
          value={shots.aspectRatio}
          onChange={(aspectRatio) =>
            setShots((current) => ({ ...current, aspectRatio }))
          }
        />
        <ChoiceChips
          label="Images per scene"
          options={BATCH}
          value={shots.batchSize}
          onChange={(batchSize) =>
            setShots((current) => ({ ...current, batchSize }))
          }
        />
        <LookupChoice
          label="Style"
          source="soul-styles-v2"
          value={shots.styleId}
          onChange={(styleId) =>
            setShots((current) => ({ ...current, styleId }))
          }
          signedIn={runner.signedIn}
          noneLabel="No style"
        />
        <RunsOn model={SHOTS_MODEL} detail="one generation per scene" />
        <GenerateBar
          runner={runner}
          build={shotsBuild}
          label={sceneCount > 1 ? `Shoot ${sceneCount} scenes` : "Shoot scene"}
        />
      </Step>

      <Step
        index={3}
        title="Make it move"
        description="The character copies the movement of a clip you upload: a dance, a walk, a gesture."
      >
        <SingleAssetField
          label="Character"
          required
          hint="A clear, full-body image works best"
          kind="image"
          value={motion.character}
          onChange={(character) =>
            setMotion((current) => ({ ...current, character }))
          }
          extra={images}
        />
        <SingleAssetField
          label="Motion clip"
          required
          kind="video"
          value={motion.motion}
          onChange={(clip) =>
            setMotion((current) => ({ ...current, motion: clip }))
          }
        />
        <ChoiceChips
          label="Tier"
          options={TIERS}
          value={motion.tier}
          onChange={(tier) => setMotion((current) => ({ ...current, tier }))}
        />
        <ChoiceChips
          label="Facing"
          options={ORIENTATION}
          value={motion.characterOrientation}
          onChange={(characterOrientation) =>
            setMotion((current) => ({ ...current, characterOrientation }))
          }
        />
        <ToggleRow
          label="Keep the clip's sound"
          checked={motion.keepOriginalSound}
          onChange={(keepOriginalSound) =>
            setMotion((current) => ({ ...current, keepOriginalSound }))
          }
        />
        <TextBlock
          label="Direction"
          optional
          value={motion.direction}
          onChange={(direction) =>
            setMotion((current) => ({ ...current, direction }))
          }
          placeholder="On a neon-lit rooftop at night"
          rows={2}
        />
        <RunsOn model={MOTION_MODEL} />
        <GenerateBar runner={runner} build={motionBuild} label="Make it move" />
      </Step>
    </StudioFrame>
  )
}
