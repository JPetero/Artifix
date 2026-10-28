import type { MetadataRoute } from "next"

import { getEnv } from "@/lib/env"

/** Crawlers index the public pages, never the signed-in app or the API. */

export const dynamic = "force-dynamic"

export default function robots(): MetadataRoute.Robots {
  const base = getEnv().APP_URL.replace(/\/$/, "")
  return {
    rules: {
      userAgent: "*",
      allow: "/",
      disallow: ["/api/", "/account", "/admin", "/assets", "/projects"],
    },
    sitemap: `${base}/sitemap.xml`,
  }
}
