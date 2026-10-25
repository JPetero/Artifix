import { PromoBar } from "@/components/site/promo-bar"
import { SiteFooter } from "@/components/site/site-footer"
import { SiteHeader } from "@/components/site/site-header"

/**
 * Marketing pages (AGENTS.md "Routes"): `/` (Explore), `/pricing`,
 * `/legal/*`. The 52px sticky header over a normal document scroll, then the
 * footer. Pages render their own <main>-level content; this layout adds the
 * <main> landmark.
 */
export default function MarketingLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  return (
    <div className="flex min-h-svh flex-col bg-(--page-bg)">
      <PromoBar />
      <SiteHeader variant="marketing" />
      <main id="main" className="flex min-w-0 flex-1 flex-col">
        {children}
      </main>
      <SiteFooter />
      {/* Room for the cookie card on mobile, so it never hides the footer. */}
      <div aria-hidden className="h-(--consent-inset) flex-none md:hidden" />
    </div>
  )
}
