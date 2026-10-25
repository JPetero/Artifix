"use client"

import Link from "next/link"
import { usePathname } from "next/navigation"

import { FOCUS } from "@/components/billing/account-sections"
import { cn } from "@/lib/utils"

/** The /admin section links (brief §9); the current section is marked. */
const SECTIONS = [
  { href: "/admin", label: "Overview" },
  { href: "/admin/users", label: "Users" },
  { href: "/admin/generations", label: "Generations" },
  { href: "/admin/models", label: "Models" },
  { href: "/admin/presets", label: "Presets" },
  { href: "/admin/moderation", label: "Moderation" },
  { href: "/admin/affiliates", label: "Affiliates" },
  { href: "/admin/payouts", label: "Payouts" },
  { href: "/admin/revenue", label: "Revenue" },
] as const

export function AdminNav() {
  const pathname = usePathname()
  return (
    <nav aria-label="Admin sections" className="-mx-4 overflow-x-auto px-4">
      <ul className="flex w-max gap-1 rounded-xl bg-white/[0.03] p-1">
        {SECTIONS.map((section) => {
          const active =
            section.href === "/admin"
              ? pathname === "/admin"
              : pathname === section.href ||
                pathname.startsWith(`${section.href}/`)
          return (
            <li key={section.href}>
              <Link
                href={section.href}
                aria-current={active ? "page" : undefined}
                className={cn(
                  "inline-flex h-8 items-center rounded-lg px-3 text-sm leading-5 font-medium whitespace-nowrap text-muted-foreground hover:text-foreground aria-[current=page]:bg-white/10 aria-[current=page]:text-foreground",
                  FOCUS
                )}
              >
                {section.label}
              </Link>
            </li>
          )
        })}
      </ul>
    </nav>
  )
}
