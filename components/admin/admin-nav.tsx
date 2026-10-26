"use client"

import Link from "next/link"
import { usePathname } from "next/navigation"

import { FOCUS } from "@/components/billing/account-sections"
import { cn } from "@/lib/utils"

/** The /admin section links (brief §9); the current section is marked. */
const SECTIONS = [
  { href: "/admin", label: "Overview", support: false },
  { href: "/admin/users", label: "Users", support: true },
  { href: "/admin/generations", label: "Generations", support: true },
  { href: "/admin/models", label: "Models", support: false },
  { href: "/admin/presets", label: "Presets", support: false },
  { href: "/admin/moderation", label: "Moderation", support: true },
  { href: "/admin/link-pages", label: "Link pages", support: true },
  { href: "/admin/affiliates", label: "Affiliates", support: false },
  { href: "/admin/payouts", label: "Payouts", support: false },
  { href: "/admin/revenue", label: "Revenue", support: false },
  { href: "/admin/local-gpu", label: "Local GPU", support: false },
  { href: "/admin/clipper", label: "Clipper", support: false },
  { href: "/admin/movies", label: "Movies", support: false },
  { href: "/admin/security", label: "Security", support: true },
] as const

/** Support sees only its sections (decision 13.37); the pages check again. */
export function AdminNav({ role = "admin" }: { role?: "admin" | "support" }) {
  const pathname = usePathname()
  return (
    <nav aria-label="Admin sections" className="-mx-4 overflow-x-auto px-4">
      <ul className="flex w-max gap-1 rounded-xl bg-white/[0.03] p-1">
        {SECTIONS.filter((section) => role === "admin" || section.support).map(
          (section) => {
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
          }
        )}
      </ul>
    </nav>
  )
}
