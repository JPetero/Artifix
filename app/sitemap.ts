import type { MetadataRoute } from "next"

import { MODELS } from "@/generation/catalog"
import { getEnv } from "@/lib/env"
import { visibleModels } from "@/lib/providers/config"

/** The public pages search engines should index (decision 13.75). */

export const dynamic = "force-dynamic"

const PAGES = ["/", "/pricing", "/models", "/developers", "/support"] as const

export default function sitemap(): MetadataRoute.Sitemap {
  const base = getEnv().APP_URL.replace(/\/$/, "")
  return [
    ...PAGES.map((path) => ({ url: `${base}${path}` })),
    ...visibleModels(MODELS).map((model) => ({
      url: `${base}/models/${model.id}`,
    })),
  ]
}
