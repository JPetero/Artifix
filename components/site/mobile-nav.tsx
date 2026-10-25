"use client"

import { useState, useTransition } from "react"
import Link from "next/link"
import { LogOut, Menu, X } from "lucide-react"

import { useAuthGate } from "@/components/auth/auth-gate"
import {
  Sheet,
  SheetClose,
  SheetContent,
  SheetDescription,
  SheetTitle,
  SheetTrigger,
} from "@/components/ui/sheet"
import type { HeaderAccount } from "@/lib/site/account"
import {
  ACCOUNT_LINKS,
  LEGAL_LINKS,
  NAV_ITEMS,
  type NavItemId,
} from "@/lib/site/nav"
import { cn } from "@/lib/utils"

import { CookieSettingsButton } from "./consent/cookie-settings-button"
import {
  ACCOUNT_LINK_ICONS,
  AdminPill,
  CreditPill,
  SIGN_UP_REASON,
  UpgradeButton,
} from "./header-actions"
import { NAV_ITEM_ICONS } from "./nav-icons"
import { SiteLogo } from "./site-logo"

const ROW =
  "flex min-h-11 items-center gap-3 rounded-xl px-3 text-base leading-6 font-medium text-foreground outline-none transition-colors hover:bg-white/5 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"

/**
 * Below 768px the nav collapses into a sheet (brief §9, decision 13.8): every
 * nav item, the credit pill, Upgrade and the account actions (or Login and
 * Sign up). There is no bottom tab bar.
 */
export function MobileNav({
  active,
  account,
  className,
}: {
  active: NavItemId | null
  account: HeaderAccount | null
  className?: string
}) {
  const [open, setOpen] = useState(false)
  const gate = useAuthGate()
  const [signingOut, startSignOut] = useTransition()
  const close = () => setOpen(false)

  return (
    <Sheet open={open} onOpenChange={setOpen}>
      <SheetTrigger
        aria-label="Open menu"
        title="Open menu"
        className={cn(
          "inline-flex size-9 shrink-0 items-center justify-center rounded-[10px] bg-white/5 text-foreground outline-none hover:bg-white/10 focus-visible:ring-2 focus-visible:ring-ring",
          className
        )}
      >
        <Menu aria-hidden className="size-5" />
      </SheetTrigger>
      <SheetContent
        side="right"
        showCloseButton={false}
        className="w-[min(360px,88vw)] gap-0 border-l border-(--hairline) bg-(--panel-bg) p-0 data-[side=right]:w-[min(360px,88vw)]"
      >
        <div className="flex h-14 flex-none items-center justify-between px-4">
          <SiteLogo size="md" />
          <SheetClose
            aria-label="Close menu"
            title="Close menu"
            className="inline-flex size-9 items-center justify-center rounded-[10px] bg-white/5 text-foreground outline-none hover:bg-white/10 focus-visible:ring-2 focus-visible:ring-ring"
          >
            <X aria-hidden className="size-5" strokeWidth={1.5} />
          </SheetClose>
        </div>
        <SheetTitle className="sr-only">Menu</SheetTitle>
        <SheetDescription className="sr-only">
          Site navigation and your account
        </SheetDescription>

        <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto px-3 pb-4">
          {account ? (
            <div className="flex flex-col gap-3 rounded-2xl border border-(--hairline) bg-white/[0.03] p-3">
              <p className="truncate px-1 text-sm leading-5 font-medium text-q-text-secondary">
                {account.email}
              </p>
              <div className="flex items-center gap-2">
                {account.role === "admin" ? (
                  <AdminPill
                    variant="marketing"
                    onNavigate={close}
                    className="flex-1 justify-center"
                  />
                ) : (
                  <>
                    {account.credits !== null ? (
                      <CreditPill
                        credits={account.credits}
                        variant="marketing"
                        onNavigate={close}
                      />
                    ) : null}
                    <UpgradeButton
                      variant="marketing"
                      onNavigate={close}
                      className="flex-1"
                    />
                  </>
                )}
              </div>
            </div>
          ) : null}

          <nav aria-label="Main">
            <ul className="flex flex-col gap-0.5">
              {NAV_ITEMS.map((item) => {
                const Icon = NAV_ITEM_ICONS[item.id]
                const current = active === item.id
                return (
                  <li key={item.id}>
                    <Link
                      href={item.href}
                      onClick={close}
                      aria-current={current ? "page" : undefined}
                      className={cn(ROW, current && "bg-white/5 text-primary")}
                    >
                      <Icon aria-hidden className="size-5 shrink-0" />
                      <span className="flex min-w-0 flex-col">
                        <span>{item.label}</span>
                        <span className="truncate text-xs leading-4 font-normal text-q-text-secondary">
                          {item.description}
                        </span>
                      </span>
                    </Link>
                  </li>
                )
              })}
            </ul>
          </nav>

          {account ? (
            <nav aria-label="Account" className="border-t border-white/10 pt-3">
              <ul className="flex flex-col gap-0.5">
                {ACCOUNT_LINKS.map((link) => {
                  const Icon = ACCOUNT_LINK_ICONS[link.id]
                  return (
                    <li key={link.id}>
                      <Link href={link.href} onClick={close} className={ROW}>
                        <Icon aria-hidden className="size-5 shrink-0" />
                        {link.label}
                      </Link>
                    </li>
                  )
                })}
                <li>
                  <button
                    type="button"
                    disabled={signingOut}
                    onClick={() => startSignOut(() => gate.signOut())}
                    className={cn(ROW, "w-full text-left")}
                  >
                    <LogOut aria-hidden className="size-5 shrink-0" />
                    {signingOut ? "Signing out…" : "Sign out"}
                  </button>
                </li>
              </ul>
            </nav>
          ) : (
            <div className="grid grid-cols-2 gap-2 border-t border-white/10 pt-4">
              <button
                type="button"
                onClick={() => {
                  close()
                  gate.openSignIn()
                }}
                className="inline-flex h-11 items-center justify-center rounded-[10px] bg-white/5 text-sm leading-5 font-semibold text-foreground outline-none hover:bg-white/10 focus-visible:ring-2 focus-visible:ring-ring"
              >
                Login
              </button>
              <button
                type="button"
                onClick={() => {
                  close()
                  gate.openSignIn(SIGN_UP_REASON)
                }}
                className="inline-flex h-11 items-center justify-center rounded-[10px] bg-primary text-sm leading-5 font-semibold text-primary-foreground outline-none hover:bg-primary/85 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-(--panel-bg)"
              >
                Sign up
              </button>
            </div>
          )}

          <div className="mt-auto flex flex-wrap gap-x-4 gap-y-2 px-3 pt-2 text-xs leading-4 font-normal text-q-text-secondary">
            {LEGAL_LINKS.slice(0, 2).map((doc) => (
              <Link
                key={doc.href}
                href={doc.href}
                onClick={close}
                className="rounded hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
              >
                {doc.short}
              </Link>
            ))}
            <CookieSettingsButton
              onClick={close}
              className="rounded hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
            />
          </div>
        </div>
      </SheetContent>
    </Sheet>
  )
}
