import type { Metadata, Viewport } from "next"
import { IBM_Plex_Mono, Inter, Space_Grotesk } from "next/font/google"

import { AuthGateProvider } from "@/components/auth/auth-gate"
import { ConsentProvider } from "@/components/site/consent/consent-provider"
import { SiteMediaProvider } from "@/components/site/site-media"
import { BRAND_NAME, PRODUCT_NAME, PRODUCTION_URL } from "@/lib/brand"
import { getEnv } from "@/lib/env"
import { getSiteMedia } from "@/lib/site/media"
import { getViewer } from "@/lib/site/server"
import { headers } from "next/headers"
import { redirect } from "next/navigation"
import {
  PATH_HEADER,
  safeCallbackPath,
  TWO_FACTOR_PATH,
} from "@/lib/auth/constants"
import { isTwoFactorPending } from "@/lib/auth/current-user"
import { cn } from "@/lib/utils"

import "./globals.css"
import "@/components/site/site.css"

// The three Quanta families; globals.css maps them onto --hf-type-family-*-base.
const spaceGrotesk = Space_Grotesk({
  subsets: ["latin"],
  variable: "--font-space-grotesk",
  display: "swap",
})
const inter = Inter({
  subsets: ["latin"],
  variable: "--font-inter",
  display: "swap",
})
const plexMono = IBM_Plex_Mono({
  subsets: ["latin"],
  weight: ["400", "500"],
  variable: "--font-ibm-plex-mono",
  display: "swap",
})

// Absolute base for canonical and social URLs: the validated APP_URL (its
// environment's default when unset), else the production origin.
function metadataBase(): URL {
  try {
    return new URL(getEnv().APP_URL)
  } catch {
    return new URL(PRODUCTION_URL)
  }
}

export const metadata: Metadata = {
  title: { default: BRAND_NAME, template: `%s · ${BRAND_NAME}` },
  description:
    "An AI image and video studio. Describe what you want or start from your own references, pick a model, and generate.",
  applicationName: PRODUCT_NAME,
  metadataBase: metadataBase(),
}

// The chrome background (--page-bg), so browser chrome blends with the header.
export const viewport: Viewport = { themeColor: "#0F1113" }

/**
 * Root layout: fonts, tokens and the two app-wide providers. The auth gate
 * (sign-in modal, `useAuthGate`) is mounted here once, with the minimal
 * viewer (id, email, role; never credits), so Login, Sign up and gated
 * actions work on every page. Cookie consent is mounted here too, and the
 * showcase media map (decision 13.34), so client art (model cards, effect
 * covers, the sign-in story) can prefer generated media. The page
 * chrome lives in the route groups: app/(marketing)/layout.tsx and
 * app/(app)/layout.tsx (AGENTS.md "Routes").
 */
export default async function RootLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  // A session that still needs its authenticator code (decision 13.37)
  // sees only /login/2fa; everywhere else it is signed out.
  if (await isTwoFactorPending()) {
    const path = (await headers()).get(PATH_HEADER) ?? "/"
    if (!path.startsWith(TWO_FACTOR_PATH))
      redirect(
        `${TWO_FACTOR_PATH}?next=${encodeURIComponent(safeCallbackPath(path))}`
      )
  }
  const [viewer, media] = await Promise.all([getViewer(), getSiteMedia()])
  return (
    <html
      lang="en"
      data-theme="default-dark"
      className={cn(
        "dark font-sans antialiased",
        spaceGrotesk.variable,
        inter.variable,
        plexMono.variable
      )}
    >
      <body className="min-h-svh bg-background text-foreground">
        <ConsentProvider>
          <SiteMediaProvider media={media}>
            <AuthGateProvider viewer={viewer}>{children}</AuthGateProvider>
          </SiteMediaProvider>
        </ConsentProvider>
      </body>
    </html>
  )
}
