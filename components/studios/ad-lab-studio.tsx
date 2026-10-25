"use client"

import { useMemo, useState } from "react"

import { MARKETING_PRESETS } from "@/generation/catalog/models/marketing-studio-image"
import {
  buildConcepts,
  buildShoot,
  CONCEPTS_MODEL,
  initialConceptsForm,
  initialShootForm,
  SHOOT_MODEL,
  SHOOT_STYLES,
  shootPrompt,
} from "@/lib/studios/ad-lab"
import { enumOptions, rangeField } from "@/lib/studios/fields"
import { getStudio } from "@/lib/studios/registry"

import { AssetField, SingleAssetField } from "./asset-field"
import {
  ChoiceCards,
  ChoiceChips,
  ChoiceSelect,
  LookupChoice,
  Step,
  Stepper,
  TextBlock,
  TextLine,
} from "./controls"
import { GenerateBar } from "./generate-bar"
import { RunsOn, StudioFrame, Summary } from "./studio-frame"
import { useStudioRunner } from "./use-studio-runner"

const STUDIO = getStudio("ad-lab")!
const CONCEPT_ASPECTS = enumOptions(CONCEPTS_MODEL, "aspectRatio")
const CONCEPT_COUNT = rangeField(CONCEPTS_MODEL, "batchSize")
const VERSIONS = enumOptions(SHOOT_MODEL, "version")
const RESOLUTIONS = enumOptions(SHOOT_MODEL, "resolution")
const SHOOT_ASPECTS = enumOptions(SHOOT_MODEL, "aspectRatio")
/** Product photos (references take 16, one is kept for the person). */
const MAX_PRODUCTS = 15
/** Ads Studio takes up to 10 product photos. */
const MAX_BRIEF_PHOTOS = 10

const MODES = [
  {
    value: "concepts" as const,
    label: "Ad concepts",
    description: "A brief in, up to eight different ads out",
  },
  {
    value: "shoot" as const,
    label: "Product shoot",
    description: "Your product photos, staged and lit, on a model if you like",
  },
]

export function AdLabStudio() {
  const runner = useStudioRunner(STUDIO.models, "image")
  const [mode, setMode] = useState<"concepts" | "shoot">("concepts")
  const [concepts, setConcepts] = useState(initialConceptsForm)
  const [shoot, setShoot] = useState(initialShootForm)
  const conceptsBuild = useMemo(() => buildConcepts(concepts), [concepts])
  const shootBuild = useMemo(() => buildShoot(shoot), [shoot])

  const aside =
    mode === "concepts" ? (
      <>
        <Summary
          title="Your campaign"
          rows={[
            { label: "Concepts", value: String(concepts.count) },
            { label: "Format", value: concepts.aspectRatio },
            {
              label: "Product photos",
              value: String(concepts.products.length),
            },
          ]}
        />
        <RunsOn model={CONCEPTS_MODEL} />
        <GenerateBar
          runner={runner}
          build={conceptsBuild}
          label="Make concepts"
          note="Each concept is a different angle on your brief."
        />
      </>
    ) : (
      <>
        <Summary
          title="Your shoot"
          rows={[
            {
              label: "Style",
              value: shoot.presetId
                ? "Platform preset"
                : (SHOOT_STYLES.find((style) => style.id === shoot.style)
                    ?.label ?? ""),
            },
            { label: "Person", value: shoot.person ? "Yes" : "No" },
            {
              label: "Format",
              value: `${shoot.aspectRatio} · ${shoot.resolution}`,
            },
          ]}
        />
        <p className="rounded-xl bg-white/[0.03] p-3 text-xs leading-5 text-muted-foreground">
          {shootPrompt(shoot)}
        </p>
        <RunsOn
          model={SHOOT_MODEL}
          detail={shoot.presetId ? "Preset mode" : undefined}
        />
        <GenerateBar runner={runner} build={shootBuild} label="Shoot" />
      </>
    )

  return (
    <StudioFrame runner={runner} aside={aside}>
      <ChoiceCards
        label="What do you need?"
        options={MODES}
        value={mode}
        onChange={setMode}
      />
      {mode === "concepts" ? (
        <>
          <Step
            index={1}
            title="Write the brief"
            description="What you sell, what makes it good and what the ads should say."
          >
            <TextBlock
              label="Brief"
              value={concepts.brief}
              onChange={(brief) =>
                setConcepts((current) => ({ ...current, brief }))
              }
              placeholder="Cold brew coffee in a slim can: smooth, strong, no sugar. Launching this summer for busy commuters."
              maxLength={8000}
              rows={5}
            />
            <AssetField
              label="Product photos"
              hint="The ads show your real product"
              kind="image"
              max={MAX_BRIEF_PHOTOS}
              value={concepts.products}
              onChange={(products) =>
                setConcepts((current) => ({ ...current, products }))
              }
            />
          </Step>
          <Step
            index={2}
            title="Aim it"
            description="All optional; they sharpen the concepts."
          >
            <TextLine
              label="Niche"
              optional
              value={concepts.niche}
              onChange={(niche) =>
                setConcepts((current) => ({ ...current, niche }))
              }
              placeholder="Ready-to-drink coffee"
              maxLength={1000}
            />
            <TextLine
              label="Audience"
              optional
              value={concepts.audience}
              onChange={(audience) =>
                setConcepts((current) => ({ ...current, audience }))
              }
              placeholder="Commuters aged 20 to 35"
              maxLength={2000}
            />
            <TextLine
              label="Copy language"
              optional
              value={concepts.language}
              onChange={(language) =>
                setConcepts((current) => ({ ...current, language }))
              }
              placeholder="English"
              maxLength={80}
            />
          </Step>
          <Step index={3} title="Output">
            <Stepper
              label="Concepts"
              value={concepts.count}
              min={CONCEPT_COUNT.min}
              max={CONCEPT_COUNT.max}
              onChange={(count) =>
                setConcepts((current) => ({ ...current, count }))
              }
            />
            <ChoiceSelect
              label="Aspect ratio"
              options={CONCEPT_ASPECTS}
              value={concepts.aspectRatio}
              onChange={(aspectRatio) =>
                setConcepts((current) => ({ ...current, aspectRatio }))
              }
            />
          </Step>
        </>
      ) : (
        <>
          <Step
            index={1}
            title="Your product"
            description="Clear photos on any background."
          >
            <AssetField
              label="Product photos"
              kind="image"
              required
              max={MAX_PRODUCTS}
              value={shoot.products}
              onChange={(products) =>
                setShoot((current) => ({ ...current, products }))
              }
              hint={
                shoot.presetId
                  ? "Presets use the first photo only"
                  : "More angles help"
              }
            />
            <TextLine
              label="What is it?"
              optional
              value={shoot.product}
              onChange={(product) =>
                setShoot((current) => ({ ...current, product }))
              }
              placeholder="A matte black ceramic mug"
              maxLength={200}
            />
          </Step>
          <Step
            index={2}
            title="Add a person"
            description="A model or your own character to wear or hold the product."
          >
            <SingleAssetField
              label="Person"
              kind="image"
              value={shoot.person}
              onChange={(person) =>
                setShoot((current) => ({ ...current, person }))
              }
            />
          </Step>
          <Step index={3} title="Pick the shot">
            {shoot.presetId ? null : (
              <ChoiceCards
                label="Shot style"
                options={SHOOT_STYLES.map((style) => ({
                  value: style.id,
                  label: style.label,
                  description: style.description,
                }))}
                value={shoot.style}
                onChange={(style) =>
                  setShoot((current) => ({ ...current, style }))
                }
              />
            )}
            <LookupChoice
              label="Or a platform preset"
              source={MARKETING_PRESETS}
              value={shoot.presetId}
              onChange={(presetId) =>
                setShoot((current) => ({ ...current, presetId }))
              }
              signedIn={runner.signedIn}
              noneLabel="Use the shot style"
            />
            <TextBlock
              label="Extra direction"
              optional
              value={shoot.extra}
              onChange={(extra) =>
                setShoot((current) => ({ ...current, extra }))
              }
              placeholder="Morning light, a sprig of rosemary beside it"
              rows={2}
            />
          </Step>
          <Step index={4} title="Output">
            <ChoiceChips
              label="Model version"
              options={VERSIONS}
              value={shoot.version}
              onChange={(version) =>
                setShoot((current) => ({ ...current, version }))
              }
            />
            <ChoiceChips
              label="Resolution"
              options={RESOLUTIONS}
              value={shoot.resolution}
              onChange={(resolution) =>
                setShoot((current) => ({ ...current, resolution }))
              }
            />
            <ChoiceSelect
              label="Aspect ratio"
              options={SHOOT_ASPECTS}
              value={shoot.aspectRatio}
              onChange={(aspectRatio) =>
                setShoot((current) => ({ ...current, aspectRatio }))
              }
            />
          </Step>
        </>
      )}
    </StudioFrame>
  )
}
