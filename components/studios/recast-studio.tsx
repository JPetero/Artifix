"use client"

import { useMemo, useState } from "react"

import { RESTYLE_PRESETS } from "@/generation/catalog/models/genjutsu"
import { enumOptions } from "@/lib/studios/fields"
import {
  buildRecast,
  castLimit,
  initialRecastForm,
  MOVE_MODEL,
  RECAST_MODEL,
  RECAST_MODES,
  recastModel,
  type RecastMode,
} from "@/lib/studios/recast"
import { getStudio } from "@/lib/studios/registry"

import { AssetField, SingleAssetField } from "./asset-field"
import {
  ChoiceCards,
  ChoiceChips,
  LookupChoice,
  Step,
  TextBlock,
  ToggleRow,
} from "./controls"
import { GenerateBar } from "./generate-bar"
import { RunsOn, StudioFrame, Summary } from "./studio-frame"
import { useStudioRunner } from "./use-studio-runner"

const STUDIO = getStudio("recast")!
const RESOLUTIONS = enumOptions(RECAST_MODEL, "resolution")
const TIERS = enumOptions(MOVE_MODEL, "tier")
const ORIENTATION = enumOptions(MOVE_MODEL, "characterOrientation")
const MODE_CARDS = RECAST_MODES.map((mode) => ({
  value: mode.id,
  label: mode.label,
  description: mode.description,
}))

export function RecastStudio() {
  const runner = useStudioRunner(STUDIO.models, "video")
  const [form, setForm] = useState(initialRecastForm)
  const build = useMemo(() => buildRecast(form), [form])
  const info = RECAST_MODES.find((mode) => mode.id === form.mode)!
  const limit = castLimit(form.mode)
  const move = form.mode === "move"

  const setMode = (mode: RecastMode) =>
    setForm((current) => ({
      ...current,
      mode,
      cast: current.cast.slice(0, castLimit(mode)),
    }))

  const aside = (
    <>
      <Summary
        title="Your remake"
        rows={[
          { label: "Mode", value: info.label },
          { label: "Reference", value: form.source ? "Added" : "Missing" },
          { label: info.castLabel, value: String(form.cast.length) },
        ]}
      />
      <RunsOn model={recastModel(form.mode)} />
      <GenerateBar
        runner={runner}
        build={build}
        label="Recast"
        note={
          move
            ? "The result follows the length of the motion clip."
            : "The result follows the reference clip: at least 4 s, anything past 30 s is trimmed."
        }
      />
    </>
  )

  return (
    <StudioFrame runner={runner} aside={aside}>
      <Step index={1} title="Choose the remake">
        <ChoiceCards
          label="Remake mode"
          options={MODE_CARDS}
          value={form.mode}
          onChange={setMode}
        />
      </Step>
      <Step index={2} title={info.sourceLabel}>
        <SingleAssetField
          label="Reference video"
          required
          hint="MP4, at least 4 seconds"
          kind="video"
          value={form.source}
          onChange={(source) => setForm((current) => ({ ...current, source }))}
        />
      </Step>
      <Step index={3} title={info.castLabel} description={info.castHint}>
        <AssetField
          label={info.castLabel}
          required={form.mode !== "restyle"}
          kind="image"
          max={limit}
          value={form.cast}
          onChange={(cast) => setForm((current) => ({ ...current, cast }))}
        />
        {form.mode === "restyle" ? (
          <LookupChoice
            label="Style preset"
            source={RESTYLE_PRESETS}
            value={form.presetId}
            onChange={(presetId) =>
              setForm((current) => ({ ...current, presetId }))
            }
            signedIn={runner.signedIn}
          />
        ) : null}
      </Step>
      <Step index={4} title="Fine-tune">
        <TextBlock
          label="Instructions"
          optional
          value={form.instructions}
          onChange={(instructions) =>
            setForm((current) => ({ ...current, instructions }))
          }
          placeholder={info.instructionsHint}
          maxLength={move ? undefined : 10_000}
          rows={3}
        />
        {move ? (
          <>
            <ChoiceChips
              label="Tier"
              options={TIERS}
              value={form.tier}
              onChange={(tier) => setForm((current) => ({ ...current, tier }))}
            />
            <ChoiceChips
              label="Facing"
              options={ORIENTATION}
              value={form.characterOrientation}
              onChange={(characterOrientation) =>
                setForm((current) => ({ ...current, characterOrientation }))
              }
            />
            <ToggleRow
              label="Keep the clip's sound"
              checked={form.keepOriginalSound}
              onChange={(keepOriginalSound) =>
                setForm((current) => ({ ...current, keepOriginalSound }))
              }
            />
          </>
        ) : (
          <ChoiceChips
            label="Resolution"
            options={RESOLUTIONS}
            value={form.resolution}
            onChange={(resolution) =>
              setForm((current) => ({ ...current, resolution }))
            }
          />
        )}
      </Step>
    </StudioFrame>
  )
}
