"use client"

import { usePathname } from "next/navigation"

import type { HeaderAccount } from "@/lib/site/account"
import { activeNavItem, type HeaderVariant } from "@/lib/site/nav"
import type { NavMenus } from "@/lib/site/nav-menus"
import { cn } from "@/lib/utils"

import { DesktopNav } from "./desktop-nav"
import {
  AccountMenu,
  AuthButtons,
  AdminPill,
  CreditPill,
  UpgradeButton,
} from "./header-actions"
import { MobileNav } from "./mobile-nav"
import { SiteLogo } from "./site-logo"

/**
 * The global top nav (brief §9, ui-inventory §3.3–3.4, decisions 6.1, 6.8,
 * 13.8). `marketing`: 52px and sticky over the page scroll. `app`: 36px at
 * ≥768 (48px below) above a full-height workspace. Below 768px the links
 * move into the menu sheet; the credit pill (or Sign up) stays in the bar.
 */
export function SiteHeaderBar({
  variant,
  account,
  menus,
}: {
  variant: HeaderVariant
  account: HeaderAccount | null
  menus: NavMenus
}) {
  const pathname = usePathname()
  const active = activeNavItem(pathname)
  return (
    <header
      data-site-header={variant}
      className={cn(
        "z-20 flex-none bg-(--page-bg)",
        variant === "marketing" && "sticky top-0"
      )}
    >
      <div
        className={cn(
          "flex items-center gap-3 px-4",
          variant === "marketing" ? "h-13" : "h-12 md:h-9"
        )}
      >
        <SiteLogo
          size={variant === "marketing" ? "md" : "sm"}
          wordmark={variant === "marketing" ? "always" : "wide"}
        />
        <DesktopNav
          key={pathname}
          variant={variant}
          active={active}
          menus={menus}
          className="max-md:hidden"
        />
        <div className="ml-auto flex shrink-0 items-center gap-2 md:gap-3">
          {account ? (
            <>
              {account.role === "admin" ? (
                <AdminPill variant={variant} />
              ) : (
                <>
                  {account.credits !== null ? (
                    <CreditPill credits={account.credits} variant={variant} />
                  ) : null}
                  <UpgradeButton variant={variant} className="max-md:hidden" />
                </>
              )}
              <AccountMenu
                account={account}
                variant={variant}
                className="max-md:hidden"
              />
            </>
          ) : (
            <AuthButtons variant={variant} />
          )}
          <MobileNav active={active} account={account} className="md:hidden" />
        </div>
      </div>
    </header>
  )
}
