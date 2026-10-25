import { PromoBar } from "@/components/site/promo-bar"
import { SiteHeader } from "@/components/site/site-header"

/**
 * App pages (AGENTS.md "Routes"): `/image`, `/video`, `/audio`, `/effects`,
 * `/effects/[slug]`, `/community`, `/g/[id]`, `/assets`, `/projects/[id]`,
 * `/account`, `/admin`. A viewport-high shell: the optional promo bar, the
 * compact header (36px at ≥768, 48px below), then `<main>`, which fills the
 * rest and is the scroll container. Full-height pages (generators) use
 * `flex-1 min-h-0` / `h-full` inside it; scrolling pages just render their
 * content. No footer. On mobile, `main` stops above the cookie card while it
 * shows, so it never covers a sticky Generate bar.
 */
export default function AppLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  return (
    <div className="flex h-dvh flex-col overflow-hidden bg-(--page-bg)">
      <PromoBar />
      <SiteHeader variant="app" />
      <main
        id="main"
        className="relative flex min-h-0 min-w-0 flex-1 flex-col overflow-y-auto"
      >
        {children}
      </main>
      <div aria-hidden className="h-(--consent-inset) flex-none md:hidden" />
    </div>
  )
}
