"use client"

import { useEffect, useRef, useState } from "react"
import Link from "next/link"
import { ArrowRight } from "lucide-react"

import {
  NavigationMenu,
  NavigationMenuContent,
  NavigationMenuItem,
  NavigationMenuLink,
  NavigationMenuList,
  NavigationMenuTrigger,
} from "@/components/ui/navigation-menu"
import { NAV_ITEMS, type HeaderVariant, type NavItemId } from "@/lib/site/nav"
import type { NavMenu, NavMenuRow, NavMenus } from "@/lib/site/nav-menus"
import { cn } from "@/lib/utils"

import { MenuIcon } from "./nav-icons"

/**
 * The desktop (≥768) nav strip (ui-inventory §3.3, decision 6.2): our eight
 * items in one horizontally scrolling list with a hidden scrollbar and edge
 * fades. Image and Video open a mega-menu on hover or ArrowDown; clicking
 * them still navigates, as on the live site.
 */

type Fade = "none" | "start" | "end" | "both"

function fadeOf(node: HTMLElement): Fade {
  const max = node.scrollWidth - node.clientWidth
  if (max <= 1) return "none"
  const atStart = node.scrollLeft <= 1
  const atEnd = node.scrollLeft >= max - 1
  return atStart ? "end" : atEnd ? "start" : "both"
}

function useScrollFade() {
  const ref = useRef<HTMLDivElement>(null)
  const [fade, setFade] = useState<Fade>("none")
  useEffect(() => {
    const node = ref.current
    if (!node) return
    const update = () => setFade(fadeOf(node))
    // The observer reports once on observe, then on every resize.
    const observer = new ResizeObserver(update)
    observer.observe(node)
    node.addEventListener("scroll", update, { passive: true })
    return () => {
      observer.disconnect()
      node.removeEventListener("scroll", update)
    }
  }, [])
  return { ref, fade }
}

export const NAV_ITEM_CLASS =
  "inline-flex h-7 shrink-0 items-center gap-1 rounded-lg px-2 text-sm leading-5 font-medium tracking-[0.1px] whitespace-nowrap text-[#A8A8A8] outline-none transition-colors hover:bg-white/5 hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset data-popup-open:bg-white/5 data-popup-open:text-foreground aria-[current=page]:text-primary"

export function DesktopNav({
  variant,
  active,
  menus,
  className,
}: {
  variant: HeaderVariant
  active: NavItemId | null
  menus: NavMenus
  className?: string
}) {
  const { ref, fade } = useScrollFade()
  return (
    <NavigationMenu
      aria-label="Main"
      className={cn("max-w-none min-w-0 flex-1 justify-start", className)}
      delay={80}
      closeDelay={120}
      positionerProps={{
        sideOffset: variant === "marketing" ? 12 : 8,
        collisionPadding: 16,
        className: "z-[22]",
      }}
      popupClassName="rounded-3xl border border-(--hairline) bg-(--surface-bg) shadow-[0_20px_25px_-5px_rgba(0,0,0,0.3),0_8px_10px_-6px_rgba(0,0,0,0.3)] ring-0"
    >
      <div
        ref={ref}
        data-fade={fade}
        className="site-nav-scroll min-w-0 overflow-x-auto"
      >
        <NavigationMenuList className="flex-none justify-start gap-0.5 py-1">
          {NAV_ITEMS.map((item) => {
            const current = active === item.id ? "page" : undefined
            const menu = item.menu ? menus[item.menu] : undefined
            return (
              <NavigationMenuItem key={item.id} value={item.id}>
                {menu ? (
                  <>
                    <NavigationMenuTrigger
                      hideIcon
                      nativeButton={false}
                      render={<Link href={item.href} />}
                      // A link that also opens its menu (aria-expanded is
                      // valid on links); Base UI would otherwise say button.
                      role="link"
                      aria-current={current}
                      className={cn(
                        NAV_ITEM_CLASS,
                        "h-7 w-auto justify-start bg-transparent px-2 py-0 hover:bg-white/5 focus:bg-transparent focus-visible:ring-2 data-popup-open:bg-white/5"
                      )}
                    >
                      {item.label}
                    </NavigationMenuTrigger>
                    <NavigationMenuContent className="p-0">
                      <MegaMenu menu={menu} label={item.label} />
                    </NavigationMenuContent>
                  </>
                ) : (
                  <NavigationMenuLink
                    render={<Link href={item.href} />}
                    active={current === "page"}
                    aria-current={current}
                    className={cn(
                      NAV_ITEM_CLASS,
                      "p-0 px-2 hover:bg-white/5 focus:bg-transparent data-active:bg-transparent data-active:hover:bg-white/5"
                    )}
                  >
                    {item.label}
                  </NavigationMenuLink>
                )}
              </NavigationMenuItem>
            )
          })}
        </NavigationMenuList>
      </div>
    </NavigationMenu>
  )
}

function MegaMenu({ menu, label }: { menu: NavMenu; label: string }) {
  return (
    <div className="flex w-[min(920px,calc(100vw-32px))] gap-3 p-3">
      <section aria-label={`${label} features`} className="w-[300px] shrink-0">
        <p className="px-2 pb-1 text-sm leading-5 font-normal text-muted-foreground">
          Features
        </p>
        <ul className="flex flex-col">
          {menu.features.map((row) => (
            <li key={row.id}>
              <MenuRow row={row} />
            </li>
          ))}
        </ul>
      </section>
      <section aria-label={`${label} models`} className="min-w-0 flex-1">
        <div className="flex items-center justify-between px-2 pb-1">
          <p className="text-sm leading-5 font-normal text-muted-foreground">
            Models
          </p>
          <NavigationMenuLink
            closeOnClick
            render={<Link href={menu.allModelsHref} />}
            className="h-7 gap-1 rounded-lg px-2 py-0 text-xs leading-4 font-medium text-q-text-secondary hover:bg-white/5 hover:text-foreground focus:bg-transparent focus-visible:ring-2 focus-visible:ring-ring"
          >
            All {menu.modelCount} models
            <ArrowRight aria-hidden className="size-3.5" />
          </NavigationMenuLink>
        </div>
        <ul className="grid grid-cols-2 gap-x-1">
          {menu.models.map((row) => (
            <li key={row.id} className="min-w-0">
              <MenuRow row={row} compact />
            </li>
          ))}
        </ul>
      </section>
    </div>
  )
}

function MenuRow({
  row,
  compact = false,
}: {
  row: NavMenuRow
  compact?: boolean
}) {
  return (
    <NavigationMenuLink
      closeOnClick
      render={<Link href={row.href} />}
      className={cn(
        "grid w-full grid-cols-[40px_minmax(0,1fr)] items-center gap-3 rounded-2xl p-2 transition-[background-color,filter] duration-200 hover:bg-(--panel-bg) focus:bg-(--panel-bg) focus-visible:ring-2 focus-visible:ring-ring active:brightness-[.6]",
        compact ? "min-h-14" : "min-h-16"
      )}
    >
      <span
        className={cn(
          "relative flex size-10 items-center justify-center rounded-xl border bg-(--surface-strong) text-foreground",
          row.badge === "TOP"
            ? "border-[#FF005B]/60"
            : row.badge === "NEW"
              ? "border-primary/60"
              : "border-transparent"
        )}
      >
        <MenuIcon icon={row.icon} className="size-5" />
        {row.badge ? (
          <span
            className={cn(
              "absolute -top-1.5 -left-1 -skew-x-12 rounded px-1 font-heading text-[9px] leading-[13px] font-bold uppercase",
              row.badge === "TOP"
                ? "bg-[#E0004E] text-white"
                : "bg-primary text-primary-foreground"
            )}
          >
            {row.badge}
          </span>
        ) : null}
      </span>
      <span className="flex min-w-0 flex-col">
        <span className="truncate font-heading text-[14px] leading-5 font-medium text-[#F7F7F8]">
          {row.title}
        </span>
        <span className="truncate text-[13px] leading-[18px] text-muted-foreground">
          {row.description}
        </span>
      </span>
    </NavigationMenuLink>
  )
}
