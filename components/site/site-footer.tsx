import Link from "next/link"

import { BRAND_NAME } from "@/lib/brand"
import { supportEmail } from "@/lib/support"
import { footerColumns, LEGAL_LINKS, type FooterLink } from "@/lib/site/nav"

import { CookieSettingsButton } from "./consent/cookie-settings-button"
import { BrandMark } from "./site-logo"

const LINK =
  "rounded-sm text-base leading-6 font-medium tracking-[-0.01em] text-foreground/90 outline-none transition-opacity hover:opacity-60 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-(--panel-bg)"
const LEGAL =
  "rounded-sm text-sm leading-5 font-medium text-foreground outline-none hover:opacity-60 focus-visible:ring-2 focus-visible:ring-ring"

function FooterItem({ link }: { link: FooterLink }) {
  if (link.kind === "mail")
    return (
      <a href={`mailto:${link.address}`} className={LINK}>
        {link.label}
        <span className="mt-0.5 block text-sm leading-5 font-normal text-q-text-secondary">
          {link.address}
        </span>
      </a>
    )
  if (link.kind === "cookie-settings")
    return (
      <CookieSettingsButton className={LINK}>{link.label}</CookieSettingsButton>
    )
  return (
    <Link href={link.href} className={LINK}>
      {link.label}
    </Link>
  )
}

/**
 * The marketing footer (ui-inventory §3.6): a panel with our headline and
 * link columns (Product, Company, Legal), then the legal bar with
 * "Cookie settings" reopening the preferences dialog (decision 6.13). It is
 * a dark panel, not the live site's accent-filled one, because the accent
 * stays reserved for primary CTAs and active states (decision 13.20).
 */
export function SiteFooter() {
  const year = new Date().getFullYear()
  const SUPPORT_EMAIL = supportEmail()
  const columns = footerColumns(SUPPORT_EMAIL)
  return (
    <footer className="flex-none">
      <div className="bg-(--panel-bg)">
        <div className="mx-auto flex w-full max-w-[1440px] flex-col gap-12 px-4 py-12 md:py-16 lg:flex-row lg:gap-[72px]">
          <div className="flex max-w-96 flex-col gap-5">
            <BrandMark className="size-10" />
            <p className="font-heading text-[24px] leading-[30px] font-medium tracking-[-0.02em] uppercase md:text-[40px] md:leading-12">
              Make it. Move it. Keep it.
            </p>
          </div>
          <nav
            aria-label="Footer"
            className="grid flex-1 grid-cols-2 gap-x-6 gap-y-10 md:grid-cols-3 lg:justify-items-end"
          >
            {columns.map((column) => (
              <div key={column.title} className="flex min-w-36 flex-col gap-3">
                <h2 className="text-sm leading-5 font-medium text-foreground/50 md:text-base md:leading-6">
                  {column.title}
                </h2>
                <ul className="flex flex-col gap-3">
                  {column.links.map((link) => (
                    <li key={`${column.title}-${link.label}`}>
                      <FooterItem link={link} />
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </nav>
        </div>
      </div>
      <div className="bg-(--page-bg)">
        <div className="mx-auto flex w-full max-w-[1440px] flex-col-reverse items-center gap-3 p-6 text-center text-sm leading-5 font-normal text-white/60 md:flex-row md:justify-between md:text-left">
          <p>
            © {year} {BRAND_NAME}. All rights reserved.
          </p>
          <div className="flex flex-wrap items-center justify-center gap-x-6 gap-y-2">
            <a href={`mailto:${SUPPORT_EMAIL}`} className={LEGAL}>
              Support
            </a>
            <CookieSettingsButton className={LEGAL} />
            {LEGAL_LINKS.slice(0, 2).map((doc) => (
              <Link key={doc.href} href={doc.href} className={LEGAL}>
                {doc.short}
              </Link>
            ))}
          </div>
        </div>
      </div>
    </footer>
  )
}
