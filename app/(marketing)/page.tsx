import type { Metadata } from "next"

import {
  CommunityTeaser,
  EffectsStrip,
  ExploreHero,
  ExploreStack,
  FeaturedModels,
  ModelChips,
  toolCards,
  ToolsRow,
} from "@/components/site/explore/sections"
import { MODELS } from "@/generation/catalog"
import { BRAND_NAME } from "@/lib/brand"
import { visibleModels } from "@/lib/providers/config"
import { featuredModels, modelChips } from "@/lib/site/explore"
import { buildNavMenus } from "@/lib/site/nav-menus"
import {
  getCommunityTeaser,
  getEffectsStrip,
  getViewer,
} from "@/lib/site/server"

export const metadata: Metadata = {
  title: { absolute: `${BRAND_NAME}: AI image and video studio` },
  description:
    "Make images and videos with the leading AI models in one studio: describe the shot or start from your own photo, pick a model or a one-click effect, and generate.",
}

/**
 * Explore (brief §9 routes row, ui-inventory §4.1): hero → top models →
 * sign-up block + tools → Effects strip → Community teaser → every model.
 * The strips read MongoDB and disappear when empty or unreachable.
 */
export default async function ExplorePage() {
  const [viewer, effects, community] = await Promise.all([
    getViewer(),
    getEffectsStrip(),
    getCommunityTeaser(),
  ])
  // Direct-provider models without their API key stay out (decision 13.33).
  const models = visibleModels(MODELS)
  const chips = modelChips(models)
  return (
    <>
      <ExploreHero
        modelCount={models.length}
        modelNames={chips.map((chip) => chip.label)}
      />
      <ExploreStack>
        <FeaturedModels models={featuredModels(undefined, models)} />
        <ToolsRow
          tools={toolCards(buildNavMenus(models))}
          signedIn={viewer !== null}
          modelCount={models.length}
        />
        <EffectsStrip items={effects} />
        <CommunityTeaser items={community} />
      </ExploreStack>
      <ModelChips chips={chips} />
    </>
  )
}
