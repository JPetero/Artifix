import Link from "next/link"

import { FOCUS } from "@/components/admin/admin-ui"

const TABS = [
  { id: "cast", label: "Cast", href: "/cast" },
  { id: "films", label: "Video Studio", href: "/films" },
] as const

/** Switches between the Cast library and the Video Studio (decisions 13.75, 13.76). */
export function CastTabs({ active }: { active: (typeof TABS)[number]["id"] }) {
  return (
    <nav aria-label="Cast and films" className="flex gap-2">
      {TABS.map((tab) => (
        <Link
          key={tab.id}
          href={tab.href}
          aria-current={tab.id === active ? "page" : undefined}
          className={`inline-flex h-8 items-center rounded-full border px-3 text-sm font-medium ${FOCUS} ${
            tab.id === active
              ? "border-white bg-white text-[rgb(11,11,11)]"
              : "border-white/12 bg-white/[0.03] hover:bg-white/10"
          }`}
        >
          {tab.label}
        </Link>
      ))}
    </nav>
  )
}
