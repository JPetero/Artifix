import "server-only"

import { MODELS } from "@/generation/catalog"
import { isModelPriced, type PricingRules } from "@/lib/billing/price"
import { localGpuAvailability } from "@/lib/local-gpu/config"
import { openAiJsonResponse } from "@/lib/providers/openai"
import { isModelHidden } from "@/lib/providers/config"

import type { MovieConfig } from "./config"
import { createMovieStore, type MovieStore } from "./jobs"
import { LOCAL_WAN22, shotModelInfo, type ShotModel } from "./models"
import {
  heuristicPlan,
  planInput,
  planInstructions,
  PLAN_JSON_SCHEMA,
  validatePlan,
  type PlanRequest,
  type Scene,
} from "./plan"
import { createMovieWorker, type MovieWorker } from "./worker"

export { decideMovieAccess, movieAccess, type MovieAccess } from "./access"

/**
 * Enabled, priced, visible cloud video models, plus Local GPU when set.
 * Local-only (13.44): Local GPU alone, so no shot can reach a paid API.
 */
export function availableShotModels(
  rules: PricingRules,
  localOnly = false
): ShotModel[] {
  // Wan 2.2 (720p) first: the better result; Wan 2.1 stays for speed.
  // Wan 2.2 only (decision 13.50): the 480p Wan 2.1 shot is not offered.
  const local = localGpuAvailability().ok ? [LOCAL_WAN22] : []
  if (localOnly) return local
  const cloud = MODELS.filter(
    (entry) => isModelPriced(entry.id, rules) && !isModelHidden(entry)
  )
    .map(shotModelInfo)
    .filter((m): m is ShotModel => m !== null)
  return [...cloud, ...local]
}

export async function planScenes(
  config: MovieConfig,
  request: PlanRequest
): Promise<{ planner: "openai" | "heuristic"; scenes: Scene[] }> {
  if (config.openai)
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        const raw = await openAiJsonResponse({
          ...config.openai,
          instructions: planInstructions(request),
          input: planInput(request),
          schemaName: "movie_plan",
          schema: PLAN_JSON_SCHEMA,
        })
        const scenes = validatePlan(raw, request.range, request.narration)
        if (scenes) return { planner: "openai", scenes }
      } catch (error) {
        console.warn("[movies] OpenAI plan failed", (error as Error).message)
      }
    }
  return { planner: "heuristic", scenes: heuristicPlan(request) }
}

type Runtime = { key: string; store: MovieStore; worker: MovieWorker }

const state = globalThis as typeof globalThis & { __artifixMovies?: Runtime }

export function movieRuntime(config: MovieConfig): Runtime {
  const key = config.dataDir
  if (state.__artifixMovies?.key === key) return state.__artifixMovies
  const store = createMovieStore(config.dataDir)
  state.__artifixMovies = { key, store, worker: createMovieWorker(store) }
  return state.__artifixMovies
}
