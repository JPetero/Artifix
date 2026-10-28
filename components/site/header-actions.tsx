"use client"

import { useTransition } from "react"
import Link from "next/link"
import {
  CreditCard,
  FolderOpen,
  KeyRound,
  Link2,
  LogOut,
  ShieldCheck,
  Sparkle,
  UserRound,
} from "lucide-react"

import { useAuthGate } from "@/components/auth/auth-gate"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuLinkItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip"
import {
  accountInitial,
  creditsLabel,
  formatCredits,
  type HeaderAccount,
} from "@/lib/site/account"
import {
  ACCOUNT_LINKS,
  CREDITS_HREF,
  UPGRADE_HREF,
  type AccountLinkId,
  type HeaderVariant,
} from "@/lib/site/nav"
import { cn } from "@/lib/utils"

/** Sign-up modal copy (the same magic link signs in and signs up). */
export const SIGN_UP_REASON =
  "Create your free account: enter your email and we'll send a magic link."

/** Control height per density: 36px r10 (marketing), 24px r8 (compact ≥768). */
export function controlSize(variant: HeaderVariant): string {
  return variant === "marketing"
    ? "h-9 rounded-[10px] px-3"
    : "h-9 rounded-[10px] px-3 md:h-6 md:rounded-lg md:px-2"
}

const FOCUS =
  "outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-(--page-bg)"

export const ACCOUNT_LINK_ICONS: Record<AccountLinkId, typeof FolderOpen> = {
  assets: FolderOpen,
  "link-pages": Link2,
  account: UserRound,
  billing: CreditCard,
  "api-keys": KeyRound,
}

/** The credit balance pill with ✦ (decision 6.8), linking to /account. */
export function CreditPill({
  credits,
  variant,
  className,
  onNavigate,
}: {
  credits: number
  variant: HeaderVariant
  className?: string
  onNavigate?: () => void
}) {
  const label = `${creditsLabel(credits)}. Open account`
  return (
    <Tooltip>
      <TooltipTrigger
        render={
          <Link
            href={CREDITS_HREF}
            aria-label={label}
            onClick={onNavigate}
            className={cn(
              "inline-flex shrink-0 items-center gap-1.5 bg-white/5 text-sm leading-5 font-medium text-foreground tabular-nums shadow-[inset_0_1.5px_3px_rgba(255,255,255,0.05)] transition-colors hover:bg-white/10",
              controlSize(variant),
              FOCUS,
              className
            )}
          />
        }
      >
        <Sparkle aria-hidden className="size-4 fill-current text-primary" />
        {formatCredits(credits)}
      </TooltipTrigger>
      <TooltipContent side="bottom">{label}</TooltipContent>
    </Tooltip>
  )
}

/**
 * Admins generate without credits (decision 13.28), so the header shows
 * this pill instead of the credit balance and Upgrade: "Admin · Free
 * generations" → /admin.
 */
export function AdminPill({
  variant,
  className,
  onNavigate,
}: {
  variant: HeaderVariant
  className?: string
  onNavigate?: () => void
}) {
  return (
    <Link
      href="/admin"
      onClick={onNavigate}
      aria-label="Admin: free generations. Open admin"
      className={cn(
        "inline-flex shrink-0 items-center gap-1.5 bg-white/5 text-sm leading-5 font-medium whitespace-nowrap text-foreground shadow-[inset_0_1.5px_3px_rgba(255,255,255,0.05)] transition-colors hover:bg-white/10",
        controlSize(variant),
        FOCUS,
        className
      )}
    >
      <ShieldCheck aria-hidden className="size-4 text-primary" />
      Admin · Free generations
    </Link>
  )
}

/** The cerulean Upgrade CTA → /pricing. */
export function UpgradeButton({
  variant,
  className,
  onNavigate,
}: {
  variant: HeaderVariant
  className?: string
  onNavigate?: () => void
}) {
  return (
    <Link
      href={UPGRADE_HREF}
      onClick={onNavigate}
      className={cn(
        "inline-flex shrink-0 items-center justify-center bg-primary text-sm leading-5 font-semibold text-primary-foreground transition-colors hover:bg-primary/85",
        controlSize(variant),
        FOCUS,
        className
      )}
    >
      Upgrade
    </Link>
  )
}

/** Login (ghost) and Sign up (cerulean) both open the auth modal (ui-inventory §3.7). */
export function AuthButtons({
  variant,
  showLogin = true,
  className,
}: {
  variant: HeaderVariant
  showLogin?: boolean
  className?: string
}) {
  const gate = useAuthGate()
  return (
    <div className={cn("flex items-center gap-2", className)}>
      {showLogin ? (
        <button
          type="button"
          onClick={() => gate.openSignIn()}
          className={cn(
            "inline-flex shrink-0 items-center justify-center text-sm leading-5 font-semibold text-foreground transition-colors hover:bg-white/5 max-md:hidden",
            controlSize(variant),
            FOCUS
          )}
        >
          Login
        </button>
      ) : null}
      <button
        type="button"
        onClick={() => gate.openSignIn(SIGN_UP_REASON)}
        className={cn(
          "inline-flex shrink-0 items-center justify-center bg-primary text-sm leading-5 font-semibold text-primary-foreground transition-colors hover:bg-primary/85",
          controlSize(variant),
          FOCUS
        )}
      >
        Sign up
      </button>
    </div>
  )
}

/** Avatar menu: Assets, Account, Billing, Admin (admins only), Sign out (brief §9, decision 6.8). */
export function AccountMenu({
  account,
  variant,
  className,
}: {
  account: HeaderAccount
  variant: HeaderVariant
  className?: string
}) {
  const gate = useAuthGate()
  const [signingOut, startSignOut] = useTransition()
  return (
    <DropdownMenu>
      <Tooltip>
        <TooltipTrigger
          render={
            <DropdownMenuTrigger
              aria-label="Account menu"
              className={cn(
                "inline-flex shrink-0 items-center justify-center rounded-full bg-[#383E46] font-mono text-[12px] leading-none font-semibold text-foreground transition-[filter] hover:brightness-125 data-popup-open:ring-2 data-popup-open:ring-white/20",
                variant === "marketing"
                  ? "size-9"
                  : "size-9 md:size-6 md:text-[10px]",
                FOCUS,
                className
              )}
            />
          }
        >
          {accountInitial(account.email)}
        </TooltipTrigger>
        <TooltipContent side="bottom">Account menu</TooltipContent>
      </Tooltip>
      <DropdownMenuContent align="end" sideOffset={8} className="w-60">
        <DropdownMenuGroup>
          <DropdownMenuLabel className="flex flex-col gap-0.5">
            <span className="truncate text-sm leading-5 font-medium text-foreground">
              {account.email}
            </span>
            {account.credits !== null ? (
              <span className="text-xs leading-4 font-normal text-q-text-secondary">
                {creditsLabel(account.credits)}
              </span>
            ) : null}
          </DropdownMenuLabel>
        </DropdownMenuGroup>
        <DropdownMenuSeparator />
        <DropdownMenuGroup>
          {ACCOUNT_LINKS.map((link) => {
            const Icon = ACCOUNT_LINK_ICONS[link.id]
            return (
              <DropdownMenuLinkItem
                key={link.id}
                render={<Link href={link.href} />}
              >
                <Icon aria-hidden />
                {link.label}
              </DropdownMenuLinkItem>
            )
          })}
          {account.role === "admin" ? (
            <DropdownMenuLinkItem render={<Link href="/admin" />}>
              <ShieldCheck aria-hidden />
              Admin
            </DropdownMenuLinkItem>
          ) : null}
        </DropdownMenuGroup>
        <DropdownMenuSeparator />
        <DropdownMenuItem
          disabled={signingOut}
          onClick={() => startSignOut(() => gate.signOut())}
        >
          <LogOut aria-hidden />
          {signingOut ? "Signing out…" : "Sign out"}
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
